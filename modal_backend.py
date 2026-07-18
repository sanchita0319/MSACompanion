import modal
import json
import os
import base64
from pathlib import Path

app = modal.App("msa-companion")

volume = modal.Volume.from_name("msa-data", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg")
    .pip_install([
        "fastapi",
        "pydub",
        "numpy",
        "torch",
        "torchaudio",
        "transformers>=4.40.0",
        "datasets",
        "accelerate",
        "jiwer",
    ])
)

DATA_DIR = Path("/data")
PAIRS_DIR = DATA_DIR / "pairs"
CHUNKS_DIR = DATA_DIR / "chunks"
META_FILE = DATA_DIR / "metadata.jsonl"
MODEL_DIR = DATA_DIR / "model" / "final"
MIN_PAIRS = 50


def _pair_count() -> int:
    if not META_FILE.exists():
        return 0
    with open(META_FILE) as f:
        return sum(1 for line in f if line.strip())


def _pair_exists(pair_id: str) -> bool:
    if not META_FILE.exists():
        return False
    with open(META_FILE) as f:
        for line in f:
            if line.strip():
                try:
                    if json.loads(line).get("id") == pair_id:
                        return True
                except json.JSONDecodeError:
                    pass
    return False


def _check_key(provided: str) -> bool:
    return provided == os.environ.get("MSA_API_KEY", "")


# ── API (upload + status) ───────────────────────────────────────────────────────

@app.function(
    image=image,
    volumes={"/data": volume},
    secrets=[modal.Secret.from_name("msa-secret")],
)
@modal.asgi_app()
def api():
    from fastapi import FastAPI, Request
    from fastapi.responses import JSONResponse
    from pydub import AudioSegment

    web_app = FastAPI()

    @web_app.post("/upload_pair")
    async def upload_pair(request: Request):
        body = await request.json()

        if not _check_key(body.get("key", "")):
            return JSONResponse({"error": "unauthorized"}, status_code=401)

        pair_id  = body["pair_id"]
        chunk_id = body["chunk_id"]
        start_ms = int(body["start_ms"])
        end_ms   = int(body["end_ms"])
        text     = body["text"].strip()
        confident = body.get("confident", True)

        if _pair_exists(pair_id):
            return {"status": "duplicate", "total_pairs": _pair_count()}

        PAIRS_DIR.mkdir(parents=True, exist_ok=True)
        CHUNKS_DIR.mkdir(parents=True, exist_ok=True)

        chunk_path = CHUNKS_DIR / f"{chunk_id}.m4a"

        if "audio" in body and not chunk_path.exists():
            chunk_path.write_bytes(base64.b64decode(body["audio"]))

        if not chunk_path.exists():
            return JSONResponse({"error": "chunk not found"}, status_code=400)

        chunk = AudioSegment.from_file(str(chunk_path))
        segment = chunk[start_ms:end_ms].set_channels(1).set_frame_rate(16000)
        seg_path = PAIRS_DIR / f"{pair_id}.wav"
        segment.export(str(seg_path), format="wav")

        with open(META_FILE, "a") as f:
            f.write(json.dumps({
                "id": pair_id,
                "audio": str(seg_path),
                "text": text,
                "confident": confident,
            }) + "\n")

        count = _pair_count()
        volume.commit()

        if count >= MIN_PAIRS and count % MIN_PAIRS == 0:
            fine_tune.spawn()

        return {
            "status": "ok",
            "total_pairs": count,
            "next_training_at": MIN_PAIRS * ((count // MIN_PAIRS) + 1),
        }

    @web_app.get("/status")
    async def status(key: str = ""):
        if not _check_key(key):
            return JSONResponse({"error": "unauthorized"}, status_code=401)

        count = _pair_count()
        model_ready = (DATA_DIR / "model_ready").exists()
        next_training = MIN_PAIRS * ((count // MIN_PAIRS) + 1)

        return {
            "pair_count": count,
            "model_ready": model_ready,
            "next_training_at": next_training,
            "pairs_to_go": next_training - count,
        }

    return web_app


# ── Transcribe (uses fine-tuned model once ready) ───────────────────────────────

@app.function(
    image=image,
    volumes={"/data": volume},
    gpu="T4",
    secrets=[modal.Secret.from_name("msa-secret")],
)
@modal.fastapi_endpoint(method="POST")
def transcribe(body: dict):
    """
    Transcribe an utterance using the fine-tuned model if available,
    falling back to base whisper-small while training data accumulates.
    Body: { key, audio (base64 m4a of full chunk), start_ms, end_ms }
    """
    import torch
    import numpy as np
    from pydub import AudioSegment
    from transformers import WhisperProcessor, WhisperForConditionalGeneration
    from fastapi.responses import JSONResponse

    if not _check_key(body.get("key", "")):
        return JSONResponse({"error": "unauthorized"}, status_code=401)

    using_custom = MODEL_DIR.exists() and (DATA_DIR / "model_ready").exists()
    model_path = str(MODEL_DIR) if using_custom else "openai/whisper-small"

    processor = WhisperProcessor.from_pretrained(model_path)
    model = WhisperForConditionalGeneration.from_pretrained(model_path)
    model.eval()

    tmp_path = Path("/tmp/infer_input.m4a")
    tmp_path.write_bytes(base64.b64decode(body["audio"]))

    audio = AudioSegment.from_file(str(tmp_path)).set_channels(1).set_frame_rate(16000)

    start_ms = body.get("start_ms")
    end_ms   = body.get("end_ms")
    if start_ms is not None and end_ms is not None:
        audio = audio[int(start_ms):int(end_ms)]

    samples = np.array(audio.get_array_of_samples(), dtype=np.float32) / 32768.0

    inputs = processor(samples, sampling_rate=16000, return_tensors="pt")
    with torch.no_grad():
        predicted_ids = model.generate(inputs.input_features)

    transcript = processor.batch_decode(predicted_ids, skip_special_tokens=True)[0]

    return {"transcript": transcript, "using_custom_model": using_custom}


# ── Fine-tuning ─────────────────────────────────────────────────────────────────

@app.function(
    image=image,
    volumes={"/data": volume},
    gpu="T4",
    timeout=7200,
)
def fine_tune():
    """Fine-tune whisper-small on collected pairs. Auto-triggered every 50 pairs."""
    import torch
    import numpy as np
    from pydub import AudioSegment
    from dataclasses import dataclass
    from typing import Any, Dict, List, Union
    from transformers import (
        WhisperProcessor,
        WhisperForConditionalGeneration,
        Seq2SeqTrainingArguments,
        Seq2SeqTrainer,
    )
    from datasets import Dataset
    import evaluate

    print(f"Starting fine-tune on {_pair_count()} pairs...")

    pairs = []
    with open(META_FILE) as f:
        for line in f:
            if line.strip():
                pairs.append(json.loads(line))

    BASE_MODEL = "openai/whisper-small"
    processor = WhisperProcessor.from_pretrained(BASE_MODEL)
    model = WhisperForConditionalGeneration.from_pretrained(BASE_MODEL)
    model.config.forced_decoder_ids = None
    model.config.suppress_tokens = []

    def load_samples(path: str) -> np.ndarray:
        audio = AudioSegment.from_file(path).set_channels(1).set_frame_rate(16000)
        return np.array(audio.get_array_of_samples(), dtype=np.float32) / 32768.0

    def preprocess(pair: dict) -> dict:
        samples = load_samples(pair["audio"])
        features = processor(samples, sampling_rate=16000, return_tensors="pt").input_features[0]
        labels   = processor.tokenizer(pair["text"], return_tensors="pt").input_ids[0].tolist()
        return {"input_features": features.numpy(), "labels": labels}

    prepared = [preprocess(p) for p in pairs]
    dataset  = Dataset.from_list(prepared)
    split    = dataset.train_test_split(test_size=min(0.15, 10 / len(pairs)))

    @dataclass
    class DataCollator:
        processor: Any
        def __call__(self, features: List[Dict[str, Union[List, torch.Tensor]]]) -> Dict[str, torch.Tensor]:
            import torch
            input_features = [{"input_features": torch.tensor(f["input_features"])} for f in features]
            batch = self.processor.feature_extractor.pad(input_features, return_tensors="pt")
            label_features = [{"input_ids": f["labels"]} for f in features]
            labels_batch = self.processor.tokenizer.pad(label_features, return_tensors="pt")
            labels = labels_batch["input_ids"].masked_fill(labels_batch.attention_mask.ne(1), -100)
            batch["labels"] = labels
            return batch

    wer_metric = evaluate.load("wer")

    def compute_metrics(pred):
        pred_ids  = pred.predictions
        label_ids = pred.label_ids
        label_ids[label_ids == -100] = processor.tokenizer.pad_token_id
        pred_str  = processor.tokenizer.batch_decode(pred_ids,  skip_special_tokens=True)
        label_str = processor.tokenizer.batch_decode(label_ids, skip_special_tokens=True)
        return {"wer": wer_metric.compute(predictions=pred_str, references=label_str)}

    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    trainer = Seq2SeqTrainer(
        model=model,
        args=Seq2SeqTrainingArguments(
            output_dir=str(MODEL_DIR),
            num_train_epochs=10,
            per_device_train_batch_size=8,
            gradient_accumulation_steps=2,
            learning_rate=1e-5,
            warmup_steps=50,
            predict_with_generate=True,
            fp16=True,
            save_total_limit=1,
            logging_steps=10,
            eval_steps=50,
            save_steps=50,
            report_to=[],
        ),
        train_dataset=split["train"],
        eval_dataset=split["test"],
        data_collator=DataCollator(processor),
        compute_metrics=compute_metrics,
        tokenizer=processor.feature_extractor,
    )

    trainer.train()
    model.save_pretrained(str(MODEL_DIR))
    processor.save_pretrained(str(MODEL_DIR))
    (DATA_DIR / "model_ready").write_text("true")
    volume.commit()
    print("Fine-tuning complete — model is ready.")

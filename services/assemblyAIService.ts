import * as FileSystem from 'expo-file-system';
import { Utterance } from '../types';
import { getAssemblyAIKey } from './settingsService';

const BASE_URL = 'https://api.assemblyai.com/v2';
const POLL_INTERVAL_MS = 5000;
const MAX_RETRIES = 3;

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

async function uploadAudio(filePath: string, apiKey: string): Promise<string> {
  const response = await FileSystem.uploadAsync(`${BASE_URL}/upload`, filePath, {
    httpMethod: 'POST',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: {
      Authorization: apiKey,
      'Content-Type': 'audio/m4a',
    },
  });
  const { upload_url } = JSON.parse(response.body);
  return upload_url;
}

async function submitJob(audioUrl: string, apiKey: string): Promise<string> {
  const response = await fetch(`${BASE_URL}/transcript`, {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      audio_url: audioUrl,
      speaker_labels: true,
    }),
  });
  const { id } = await response.json();
  return id;
}

async function pollForCompletion(jobId: string, apiKey: string): Promise<any> {
  while (true) {
    const response = await fetch(`${BASE_URL}/transcript/${jobId}`, {
      headers: { Authorization: apiKey },
    });
    const data = await response.json();

    if (data.status === 'completed') return data;
    if (data.status === 'error') throw new Error(`AssemblyAI error: ${data.error}`);

    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

function parseUtterances(
  data: any,
  sessionId: string,
  chunkFilePath: string
): Utterance[] {
  if (!data.utterances || data.utterances.length === 0) return [];

  return data.utterances.map((u: any) => ({
    id: generateId(),
    sessionId,
    chunkFilePath,
    startMs: u.start,
    endMs: u.end,
    speaker: u.speaker,
    isMom: false,
    rawTranscript: u.text,
    correctedTranscript: null,
    createdAt: Date.now(),
  }));
}

export async function transcribeChunk(
  filePath: string,
  sessionId: string,
  onComplete: (utterances: Utterance[]) => Promise<void>,
  onJobCreated: (jobId: string) => Promise<void>
): Promise<void> {
  const apiKey = await getAssemblyAIKey();

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const uploadUrl = await uploadAudio(filePath, apiKey);
      const jobId = await submitJob(uploadUrl, apiKey);
      await onJobCreated(jobId);

      const result = await pollForCompletion(jobId, apiKey);
      const utterances = parseUtterances(result, sessionId, filePath);
      await onComplete(utterances);
      return;
    } catch (error) {
      if (attempt === MAX_RETRIES) {
        console.error(`transcribeChunk failed after ${MAX_RETRIES} attempts:`, error);
        return;
      }
      await new Promise(r => setTimeout(r, attempt * 10_000));
    }
  }
}

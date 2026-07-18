import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { Utterance } from '../types';
import { getModalApiUrl, getModalKey, getModalTranscribeUrl } from './settingsService';

const QUEUE_KEY = '@modal/offline_queue';

// Tracks which chunk files have already been sent this session so we don't re-upload 3-min audio blobs
const uploadedChunks = new Set<string>();

function chunkIdFromPath(filePath: string): string {
  return (filePath.split('/').pop() ?? filePath).replace(/\.[^.]+$/, '');
}

type QueueEntry = {
  pairId: string;
  chunkId: string;
  chunkFilePath: string;
  startMs: number;
  endMs: number;
  text: string;
  confident: boolean;
};

async function enqueueOffline(entry: QueueEntry): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const queue: QueueEntry[] = raw ? JSON.parse(raw) : [];
    queue.push(entry);
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // storage failure, drop silently
  }
}

export async function flushOfflineQueue(): Promise<void> {
  const [apiUrl, modalKey] = await Promise.all([getModalApiUrl(), getModalKey()]);
  if (!apiUrl || !modalKey) return;

  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return;
  const queue: QueueEntry[] = JSON.parse(raw);
  if (queue.length === 0) return;

  const remaining: QueueEntry[] = [];
  for (const entry of queue) {
    try {
      const body: Record<string, unknown> = {
        key: modalKey,
        pair_id: entry.pairId,
        chunk_id: entry.chunkId,
        start_ms: entry.startMs,
        end_ms: entry.endMs,
        text: entry.text,
        confident: entry.confident,
      };
      if (!uploadedChunks.has(entry.chunkId)) {
        try {
          body.audio = await FileSystem.readAsStringAsync(entry.chunkFilePath, {
            encoding: FileSystem.EncodingType.Base64,
          });
        } catch { /* chunk file gone */ }
      }
      const res = await fetch(`${apiUrl}/upload_pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        uploadedChunks.add(entry.chunkId);
      } else {
        remaining.push(entry);
      }
    } catch {
      remaining.push(entry);
    }
  }
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
}

export async function uploadPair(
  utterance: Utterance,
  text: string,
  confident: boolean,
): Promise<void> {
  const [apiUrl, modalKey] = await Promise.all([getModalApiUrl(), getModalKey()]);
  if (!apiUrl || !modalKey) return;

  const chunkId = chunkIdFromPath(utterance.chunkFilePath);
  const pairId = `${utterance.id}_${confident ? 'typed' : 'verbal'}`;

  const body: Record<string, unknown> = {
    key: modalKey,
    pair_id: pairId,
    chunk_id: chunkId,
    start_ms: utterance.startMs,
    end_ms: utterance.endMs,
    text,
    confident,
  };

  if (!uploadedChunks.has(chunkId)) {
    try {
      body.audio = await FileSystem.readAsStringAsync(utterance.chunkFilePath, {
        encoding: FileSystem.EncodingType.Base64,
      });
    } catch {
      return; // chunk file gone, skip
    }
  }

  try {
    const res = await fetch(`${apiUrl}/upload_pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Modal upload failed: ${res.status}`);
    uploadedChunks.add(chunkId);
  } catch {
    await enqueueOffline({
      pairId, chunkId,
      chunkFilePath: utterance.chunkFilePath,
      startMs: utterance.startMs,
      endMs: utterance.endMs,
      text,
      confident,
    });
  }
}

/**
 * For each Mom utterance, look for a caregiver response within 30 s in the same chunk.
 * The caregiver's words become the training label for what Mom actually said.
 */
export async function buildAndUploadVerbalPairs(utterances: Utterance[]): Promise<void> {
  const [apiUrl, modalKey] = await Promise.all([getModalApiUrl(), getModalKey()]);
  if (!apiUrl || !modalKey) return;

  const momUtterances = utterances.filter(
    u => u.isMom && u.endMs - u.startMs >= 1000,
  );

  for (const mom of momUtterances) {
    const followUp = utterances.find(
      u =>
        !u.isMom &&
        u.chunkFilePath === mom.chunkFilePath &&
        u.startMs > mom.endMs &&
        u.startMs - mom.endMs < 30_000,
    );
    if (followUp) {
      await uploadPair(mom, followUp.rawTranscript, false).catch(console.error);
    }
  }
}

export async function getStatus(): Promise<{
  pair_count: number;
  model_ready: boolean;
  next_training_at: number;
  pairs_to_go: number;
} | null> {
  const [apiUrl, modalKey] = await Promise.all([getModalApiUrl(), getModalKey()]);
  if (!apiUrl || !modalKey) return null;
  try {
    const res = await fetch(`${apiUrl}/status?key=${encodeURIComponent(modalKey)}`);
    return res.json();
  } catch {
    return null;
  }
}

export async function transcribeUtterance(utterance: Utterance): Promise<string | null> {
  const [transcribeUrl, modalKey] = await Promise.all([getModalTranscribeUrl(), getModalKey()]);
  if (!transcribeUrl || !modalKey) return null;
  try {
    const audio = await FileSystem.readAsStringAsync(utterance.chunkFilePath, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const res = await fetch(transcribeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: modalKey,
        audio,
        start_ms: utterance.startMs,
        end_ms: utterance.endMs,
      }),
    });
    if (!res.ok) return null;
    const { transcript } = await res.json();
    return transcript ?? null;
  } catch {
    return null;
  }
}

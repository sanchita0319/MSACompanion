import { Audio, InterruptionModeIOS, InterruptionModeAndroid } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { ChunkJob } from '../types';
import * as storageService from './storageService';
import { transcribeChunk } from './assemblyAIService';

const CHUNK_DURATION_MS = 3 * 60 * 1000; // 3 minutes per chunk

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

let currentRecording: Audio.Recording | null = null;
let chunkTimer: ReturnType<typeof setTimeout> | null = null;
let activeSessionId: string | null = null;
let _isRecording = false;
let onNewUtterances: (() => void) | null = null;

export function setNewUtterancesCallback(cb: () => void) {
  onNewUtterances = cb;
}

export function isRecording(): boolean {
  return _isRecording;
}

export function getActiveSessionId(): string | null {
  return activeSessionId;
}

async function ensureSessionDir(sessionId: string): Promise<string> {
  const dir = `${FileSystem.documentDirectory}sessions/${sessionId}/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  return dir;
}

async function saveAndTranscribeChunk(tmpUri: string, sessionId: string): Promise<void> {
  const dir = await ensureSessionDir(sessionId);
  const destPath = `${dir}chunk_${Date.now()}.m4a`;
  await FileSystem.moveAsync({ from: tmpUri, to: destPath });

  const job: ChunkJob = {
    id: generateId(),
    sessionId,
    filePath: destPath,
    assemblyJobId: null,
    status: 'uploading',
    createdAt: Date.now(),
  };
  await storageService.saveChunkJob(job);

  // Fire and forget — transcription runs async while recording continues
  transcribeChunk(
    destPath,
    sessionId,
    async (utterances) => {
      for (const u of utterances) {
        await storageService.saveUtterance(u);
      }
      await storageService.updateChunkJob(job.id, { status: 'completed' });
      onNewUtterances?.();
    },
    async (assemblyJobId) => {
      await storageService.updateChunkJob(job.id, { assemblyJobId, status: 'processing' });
    }
  );
}

async function startChunk(): Promise<void> {
  if (!_isRecording || !activeSessionId) return;

  const recording = new Audio.Recording();
  await recording.prepareToRecordAsync({
    ...Audio.RecordingOptionsPresets.HIGH_QUALITY,
    ios: { ...Audio.RecordingOptionsPresets.HIGH_QUALITY.ios, extension: '.m4a' },
    android: { ...Audio.RecordingOptionsPresets.HIGH_QUALITY.android, extension: '.m4a' },
  });
  await recording.startAsync();
  currentRecording = recording;

  chunkTimer = setTimeout(() => rollChunk(), CHUNK_DURATION_MS);
}

async function rollChunk(): Promise<void> {
  if (!currentRecording || !activeSessionId) return;

  const sessionId = activeSessionId;
  const rec = currentRecording;
  currentRecording = null;

  try {
    await rec.stopAndUnloadAsync();
    const tmpUri = rec.getURI();
    if (tmpUri) {
      await saveAndTranscribeChunk(tmpUri, sessionId);
    }
  } catch (error) {
    console.error('Error rolling chunk:', error);
  }

  if (_isRecording) {
    await startChunk();
  }
}

export async function startSession(): Promise<string> {
  const { status } = await Audio.requestPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Microphone permission denied');
  }

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: true,
    playsInSilentModeIOS: true,
    staysActiveInBackground: true,
    interruptionModeIOS: InterruptionModeIOS.DuckOthers,
    interruptionModeAndroid: InterruptionModeAndroid.DuckOthers,
  });

  const sessionId = generateId();
  const today = new Date().toISOString().split('T')[0];

  await storageService.saveSession({
    id: sessionId,
    startTime: Date.now(),
    endTime: null,
    date: today,
  });

  activeSessionId = sessionId;
  _isRecording = true;

  await startChunk();
  return sessionId;
}

export async function stopSession(): Promise<void> {
  _isRecording = false;

  if (chunkTimer) {
    clearTimeout(chunkTimer);
    chunkTimer = null;
  }

  const sessionId = activeSessionId;

  if (currentRecording && sessionId) {
    const rec = currentRecording;
    currentRecording = null;
    try {
      await rec.stopAndUnloadAsync();
      const tmpUri = rec.getURI();
      if (tmpUri) {
        await saveAndTranscribeChunk(tmpUri, sessionId);
      }
    } catch (error) {
      console.error('Error stopping final chunk:', error);
    }
  }

  if (sessionId) {
    await storageService.updateSessionEndTime(sessionId, Date.now());
    activeSessionId = null;
  }

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: false,
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
    interruptionModeIOS: InterruptionModeIOS.DuckOthers,
    interruptionModeAndroid: InterruptionModeAndroid.DuckOthers,
  });
}

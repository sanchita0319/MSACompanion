import { useRef, useState } from 'react';
import {
  useAudioRecorder,
  setAudioModeAsync,
  requestRecordingPermissionsAsync,
  RecordingPresets,
} from 'expo-audio';
import * as FileSystem from 'expo-file-system';
import { ChunkJob } from '../types';
import * as storageService from '../services/storageService';
import { transcribeChunk } from '../services/assemblyAIService';

const CHUNK_DURATION_MS = 3 * 60 * 1000;

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

export function useAudioSession(onNewUtterances: () => void) {
  const [isRecording, setIsRecording] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const isRecordingRef = useRef(false);
  const sessionIdRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onNewRef = useRef(onNewUtterances);
  onNewRef.current = onNewUtterances;

  async function saveAndTranscribe(uri: string, sessionId: string): Promise<void> {
    const dir = `${FileSystem.documentDirectory}sessions/${sessionId}/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const dest = `${dir}chunk_${Date.now()}.m4a`;
    await FileSystem.moveAsync({ from: uri, to: dest });

    const job: ChunkJob = {
      id: generateId(),
      sessionId,
      filePath: dest,
      assemblyJobId: null,
      status: 'uploading',
      createdAt: Date.now(),
    };
    await storageService.saveChunkJob(job);

    transcribeChunk(
      dest,
      sessionId,
      async (utterances) => {
        for (const u of utterances) await storageService.saveUtterance(u);
        await storageService.updateChunkJob(job.id, { status: 'completed' });
        onNewRef.current();
      },
      async (assemblyJobId) => {
        await storageService.updateChunkJob(job.id, { assemblyJobId, status: 'processing' });
      },
    );
  }

  // Stored in a ref so the setTimeout callback always gets the latest version
  // without stale closure issues.
  const rollRef = useRef<() => Promise<void>>(async () => {});
  rollRef.current = async () => {
    const sessionId = sessionIdRef.current;
    if (!sessionId) return;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (uri) await saveAndTranscribe(uri, sessionId);
    } catch (e) {
      console.error('Error rolling chunk:', e);
    }
    if (isRecordingRef.current) {
      await recorder.prepareToRecordAsync();
      recorder.record();
      timerRef.current = setTimeout(() => rollRef.current(), CHUNK_DURATION_MS);
    }
  };

  async function startSession(): Promise<void> {
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) throw new Error('Microphone permission denied');

    await setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
      allowsBackgroundRecording: true,
      shouldPlayInBackground: true,
      interruptionMode: 'duckOthers',
    });

    const sessionId = generateId();
    await storageService.saveSession({
      id: sessionId,
      startTime: Date.now(),
      endTime: null,
      date: new Date().toISOString().split('T')[0],
    });

    sessionIdRef.current = sessionId;
    isRecordingRef.current = true;
    setIsRecording(true);

    await recorder.prepareToRecordAsync();
    recorder.record();
    timerRef.current = setTimeout(() => rollRef.current(), CHUNK_DURATION_MS);
  }

  async function stopSession(): Promise<void> {
    isRecordingRef.current = false;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const sessionId = sessionIdRef.current;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (uri && sessionId) await saveAndTranscribe(uri, sessionId);
    } catch (e) {
      console.error('Error stopping session:', e);
    }

    if (sessionId) await storageService.updateSessionEndTime(sessionId, Date.now());
    sessionIdRef.current = null;
    setIsRecording(false);

    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      allowsBackgroundRecording: false,
      shouldPlayInBackground: false,
      interruptionMode: 'duckOthers',
    });
  }

  return { isRecording, startSession, stopSession };
}

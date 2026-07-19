import * as FileSystem from 'expo-file-system';
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { getOpenAIKey } from './settingsService';

const TTS_CACHE_PATH = `${FileSystem.cacheDirectory}tts_output.mp3`;

let currentPlayer: AudioPlayer | null = null;

function stopCurrentPlayer(): void {
  if (currentPlayer) {
    try {
      currentPlayer.remove();
    } catch {}
    currentPlayer = null;
  }
}

export async function speakText(text: string): Promise<void> {
  stopCurrentPlayer();
  const openaiKey = await getOpenAIKey();

  const response = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${openaiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model: 'tts-1', input: text, voice: 'nova' }),
  });

  if (!response.ok) {
    throw new Error(`TTS request failed: ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const uint8Array = new Uint8Array(arrayBuffer);
  const CHUNK = 8192;
  let binary = '';
  for (let i = 0; i < uint8Array.length; i += CHUNK) {
    binary += String.fromCharCode(...Array.from(uint8Array.slice(i, i + CHUNK)));
  }
  const base64 = btoa(binary);

  await FileSystem.writeAsStringAsync(TTS_CACHE_PATH, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  await setAudioModeAsync({
    allowsRecording: false,
    playsInSilentMode: true,
    shouldPlayInBackground: false,
    interruptionMode: 'doNotMix',
  });

  const player = createAudioPlayer({ uri: TTS_CACHE_PATH });
  currentPlayer = player;
  player.play();
}

export async function playAudioFile(uri: string): Promise<void> {
  stopCurrentPlayer();

  await setAudioModeAsync({
    allowsRecording: false,
    playsInSilentMode: true,
    shouldPlayInBackground: false,
    interruptionMode: 'doNotMix',
  });

  const player = createAudioPlayer({ uri });
  currentPlayer = player;
  player.play();
}

export function stopPlayback(): void {
  stopCurrentPlayer();
}

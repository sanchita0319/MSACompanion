import * as FileSystem from 'expo-file-system';
import { Audio, InterruptionModeIOS, InterruptionModeAndroid } from 'expo-av';
import { getOpenAIKey } from './settingsService';

const TTS_CACHE_PATH = `${FileSystem.cacheDirectory}tts_output.mp3`;

let currentSound: Audio.Sound | null = null;

async function stopCurrentSound(): Promise<void> {
  if (currentSound) {
    try {
      await currentSound.stopAsync();
      await currentSound.unloadAsync();
    } catch {}
    currentSound = null;
  }
}

export async function speakText(text: string): Promise<void> {
  await stopCurrentSound();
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

  // Convert response to base64 and write to cache file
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

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: false,
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
    interruptionModeIOS: InterruptionModeIOS.DoNotMix,
    interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
  });

  const { sound } = await Audio.Sound.createAsync({ uri: TTS_CACHE_PATH });
  currentSound = sound;
  await sound.playAsync();
}

export async function playAudioFile(uri: string): Promise<void> {
  await stopCurrentSound();

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: false,
    playsInSilentModeIOS: true,
    staysActiveInBackground: false,
    interruptionModeIOS: InterruptionModeIOS.DoNotMix,
    interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
  });

  const { sound } = await Audio.Sound.createAsync({ uri });
  currentSound = sound;
  await sound.playAsync();
}

export async function stopPlayback(): Promise<void> {
  await stopCurrentSound();
}

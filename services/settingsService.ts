import AsyncStorage from '@react-native-async-storage/async-storage';

const K = {
  assemblyai:        '@settings/assemblyai_key',
  openai:            '@settings/openai_key',
  modalApiUrl:       '@settings/modal_api_url',
  modalTranscribeUrl:'@settings/modal_transcribe_url',
  modalKey:          '@settings/modal_key',
} as const;

async function read(key: string, envVal: string): Promise<string> {
  return (await AsyncStorage.getItem(key)) ?? envVal;
}

export async function getAssemblyAIKey(): Promise<string> {
  return read(K.assemblyai, process.env.EXPO_PUBLIC_ASSEMBLYAI_KEY ?? '');
}

export async function getOpenAIKey(): Promise<string> {
  return read(K.openai, process.env.EXPO_PUBLIC_OPENAI_KEY ?? '');
}

export async function getModalApiUrl(): Promise<string> {
  return read(K.modalApiUrl, process.env.EXPO_PUBLIC_MODAL_API_URL ?? '');
}

export async function getModalTranscribeUrl(): Promise<string> {
  return read(K.modalTranscribeUrl, process.env.EXPO_PUBLIC_MODAL_TRANSCRIBE_URL ?? '');
}

export async function getModalKey(): Promise<string> {
  return read(K.modalKey, process.env.EXPO_PUBLIC_MODAL_KEY ?? '');
}

export interface AppSettings {
  assemblyaiKey: string;
  openaiKey: string;
  modalApiUrl: string;
  modalTranscribeUrl: string;
  modalKey: string;
}

export async function getAllSettings(): Promise<AppSettings> {
  const [assemblyaiKey, openaiKey, modalApiUrl, modalTranscribeUrl, modalKey] = await Promise.all([
    getAssemblyAIKey(),
    getOpenAIKey(),
    getModalApiUrl(),
    getModalTranscribeUrl(),
    getModalKey(),
  ]);
  return { assemblyaiKey, openaiKey, modalApiUrl, modalTranscribeUrl, modalKey };
}

export async function saveSettings(settings: Partial<AppSettings>): Promise<void> {
  const pairs: [string, string][] = [];
  if (settings.assemblyaiKey      !== undefined) pairs.push([K.assemblyai,         settings.assemblyaiKey]);
  if (settings.openaiKey          !== undefined) pairs.push([K.openai,             settings.openaiKey]);
  if (settings.modalApiUrl        !== undefined) pairs.push([K.modalApiUrl,        settings.modalApiUrl]);
  if (settings.modalTranscribeUrl !== undefined) pairs.push([K.modalTranscribeUrl, settings.modalTranscribeUrl]);
  if (settings.modalKey           !== undefined) pairs.push([K.modalKey,           settings.modalKey]);
  if (pairs.length > 0) await AsyncStorage.multiSet(pairs);
}

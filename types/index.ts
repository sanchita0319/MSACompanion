export interface Session {
  id: string;
  startTime: number;
  endTime: number | null;
  date: string; // YYYY-MM-DD
}

export interface Utterance {
  id: string;
  sessionId: string;
  chunkFilePath: string;
  startMs: number;
  endMs: number;
  speaker: string; // "A", "B", or renamed to "Mom", "Maria", etc.
  isMom: boolean;
  rawTranscript: string;
  correctedTranscript: string | null;
  createdAt: number;
}

export interface ChunkJob {
  id: string;
  sessionId: string;
  filePath: string;
  assemblyJobId: string | null;
  status: 'pending' | 'uploading' | 'processing' | 'completed' | 'error';
  createdAt: number;
}

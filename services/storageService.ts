import * as SQLite from 'expo-sqlite';
import { Session, Utterance, ChunkJob } from '../types';

let db: SQLite.SQLiteDatabase | null = null;

export async function init(): Promise<void> {
  db = await SQLite.openDatabaseAsync('msacompanion.db');
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      startTime INTEGER NOT NULL,
      endTime INTEGER,
      date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS utterances (
      id TEXT PRIMARY KEY,
      sessionId TEXT NOT NULL,
      chunkFilePath TEXT NOT NULL,
      startMs INTEGER NOT NULL,
      endMs INTEGER NOT NULL,
      speaker TEXT NOT NULL,
      isMom INTEGER NOT NULL DEFAULT 0,
      rawTranscript TEXT NOT NULL,
      correctedTranscript TEXT,
      createdAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chunk_jobs (
      id TEXT PRIMARY KEY,
      sessionId TEXT NOT NULL,
      filePath TEXT NOT NULL,
      assemblyJobId TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      createdAt INTEGER NOT NULL
    );
  `);
}

function getDb(): SQLite.SQLiteDatabase {
  if (!db) throw new Error('Database not initialized — call init() first');
  return db;
}

export async function saveSession(session: Session): Promise<void> {
  await getDb().runAsync(
    'INSERT OR REPLACE INTO sessions (id, startTime, endTime, date) VALUES (?, ?, ?, ?)',
    [session.id, session.startTime, session.endTime, session.date]
  );
}

export async function updateSessionEndTime(id: string, endTime: number): Promise<void> {
  await getDb().runAsync('UPDATE sessions SET endTime = ? WHERE id = ?', [endTime, id]);
}

export async function getSessions(): Promise<Session[]> {
  return await getDb().getAllAsync<Session>(
    'SELECT * FROM sessions ORDER BY startTime DESC'
  );
}

export async function saveUtterance(utterance: Utterance): Promise<void> {
  await getDb().runAsync(
    `INSERT OR REPLACE INTO utterances
     (id, sessionId, chunkFilePath, startMs, endMs, speaker, isMom, rawTranscript, correctedTranscript, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      utterance.id, utterance.sessionId, utterance.chunkFilePath,
      utterance.startMs, utterance.endMs, utterance.speaker,
      utterance.isMom ? 1 : 0, utterance.rawTranscript,
      utterance.correctedTranscript, utterance.createdAt,
    ]
  );
}

export async function getUtterancesBySession(sessionId: string): Promise<Utterance[]> {
  const rows = await getDb().getAllAsync<any>(
    'SELECT * FROM utterances WHERE sessionId = ? ORDER BY startMs ASC',
    [sessionId]
  );
  return rows.map(r => ({ ...r, isMom: r.isMom === 1 }));
}

export async function getTodaysUtterances(): Promise<Utterance[]> {
  const today = new Date().toISOString().split('T')[0];
  const rows = await getDb().getAllAsync<any>(
    `SELECT u.* FROM utterances u
     JOIN sessions s ON u.sessionId = s.id
     WHERE s.date = ?
     ORDER BY u.createdAt DESC`,
    [today]
  );
  return rows.map(r => ({ ...r, isMom: r.isMom === 1 }));
}

export async function updateSpeaker(id: string, speaker: string, isMom: boolean): Promise<void> {
  await getDb().runAsync(
    'UPDATE utterances SET speaker = ?, isMom = ? WHERE id = ?',
    [speaker, isMom ? 1 : 0, id]
  );
}

export async function updateCorrection(id: string, correctedTranscript: string): Promise<void> {
  await getDb().runAsync(
    'UPDATE utterances SET correctedTranscript = ? WHERE id = ?',
    [correctedTranscript, id]
  );
}

export async function saveChunkJob(job: ChunkJob): Promise<void> {
  await getDb().runAsync(
    'INSERT OR REPLACE INTO chunk_jobs (id, sessionId, filePath, assemblyJobId, status, createdAt) VALUES (?, ?, ?, ?, ?, ?)',
    [job.id, job.sessionId, job.filePath, job.assemblyJobId, job.status, job.createdAt]
  );
}

export async function updateChunkJob(id: string, updates: Partial<ChunkJob>): Promise<void> {
  const fields = Object.keys(updates).map(k => `${k} = ?`).join(', ');
  const values = [...Object.values(updates), id];
  await getDb().runAsync(`UPDATE chunk_jobs SET ${fields} WHERE id = ?`, values as any[]);
}

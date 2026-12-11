import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const dbPath = path.join(DATA_DIR, 'wishwalk.sqlite');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    color TEXT NOT NULL DEFAULT '#2563eb',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS invite_codes (
    code TEXT PRIMARY KEY,
    created_by TEXT,
    max_uses INTEGER NOT NULL DEFAULT 50,
    used_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS yjs_documents (
    doc_name TEXT PRIMARY KEY,
    state BLOB NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const defaultInviteCode = (process.env.INVITE_CODE || 'WISHWALK-2026').trim();
if (defaultInviteCode) {
  const existing = db.prepare('SELECT code FROM invite_codes WHERE code = ?').get(defaultInviteCode);
  if (!existing) {
    db.prepare(
      'INSERT INTO invite_codes (code, created_by, max_uses, used_count, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(defaultInviteCode, 'system', 9999, 0, new Date().toISOString());
  }
}

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: string;
  color: string;
  created_at: string;
}

export interface InviteRow {
  code: string;
  created_by: string | null;
  max_uses: number;
  used_count: number;
  created_at: string;
}

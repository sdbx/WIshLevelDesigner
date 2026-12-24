import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const CODEX_HOME_DIR = path.resolve(process.env.CODEX_HOME || path.join(DATA_DIR, 'codex'));
export const AGY_HOME_DIR = path.resolve(process.env.AGY_HOME || path.join(DATA_DIR, 'agy'));

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(CODEX_HOME_DIR, { recursive: true });
fs.mkdirSync(AGY_HOME_DIR, { recursive: true });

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

  CREATE TABLE IF NOT EXISTS workspace_history (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    source TEXT NOT NULL,
    summary TEXT NOT NULL,
    state BLOB NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS llm_providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    base_url TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL DEFAULT '',
    default_model TEXT NOT NULL DEFAULT '',
    effort TEXT NOT NULL DEFAULT 'medium',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS level_gen_generations (
    id TEXT PRIMARY KEY,
    number INTEGER NOT NULL,
    status TEXT NOT NULL,
    target_count INTEGER NOT NULL,
    completed_count INTEGER NOT NULL DEFAULT 0,
    passed_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    concurrency INTEGER NOT NULL DEFAULT 3,
    designer_prompt TEXT NOT NULL,
    solver_prompt TEXT NOT NULL,
    critic_prompt TEXT NOT NULL,
    designer_provider_id TEXT NOT NULL,
    designer_model TEXT NOT NULL DEFAULT '',
    solver_provider_id TEXT NOT NULL,
    solver_model TEXT NOT NULL DEFAULT '',
    critic_provider_id TEXT NOT NULL,
    critic_model TEXT NOT NULL DEFAULT '',
    evolver_provider_id TEXT NOT NULL,
    evolver_model TEXT NOT NULL DEFAULT '',
    parent_generation_id TEXT,
    evolution_notes TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS level_gen_candidates (
    id TEXT PRIMARY KEY,
    generation_id TEXT NOT NULL,
    idx INTEGER NOT NULL,
    status TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    concept TEXT NOT NULL DEFAULT '',
    design_json TEXT NOT NULL DEFAULT '{}',
    solver_json TEXT NOT NULL DEFAULT '{}',
    critic_json TEXT NOT NULL DEFAULT '{}',
    score REAL NOT NULL DEFAULT 0,
    passed_stage1 INTEGER NOT NULL DEFAULT 0,
    categories_json TEXT NOT NULL DEFAULT '[]',
    decision TEXT NOT NULL DEFAULT 'accepted',
    hall_of_fame INTEGER NOT NULL DEFAULT 0,
    hall_category TEXT NOT NULL DEFAULT '',
    human_summary TEXT NOT NULL DEFAULT '',
    exported_room_id TEXT,
    exported_map_id TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS level_gen_sessions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT 'member',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS level_gen_comments (
    id TEXT PRIMARY KEY,
    candidate_id TEXT NOT NULL,
    pane TEXT NOT NULL,
    quote TEXT NOT NULL,
    comment TEXT NOT NULL,
    author TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

const DEFAULT_PROVIDERS: Array<[string, string, string, string, string, string, string]> = [
  ['codex-default', 'Codex CLI (구독)', 'codex', '', '', 'gpt-6.2-sol', 'medium'],
  ['agy-default', 'Antigravity CLI (agy)', 'agy', '', '', '', 'medium'],
  ['openai-default', 'OpenAI 호환 API', 'openai_compat', 'https://api.openai.com/v1', '', 'gpt-4.1-mini', 'medium'],
];
const nowIso = new Date().toISOString();
for (const [id, name, kind, baseUrl, apiKey, defaultModel, effort] of DEFAULT_PROVIDERS) {
  db.prepare(
    `INSERT OR IGNORE INTO llm_providers
     (id, name, kind, base_url, api_key, default_model, effort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, name, kind, baseUrl, apiKey, defaultModel, effort, nowIso);
}

const LEGACY_GEN_COLUMNS: Array<[string, string]> = [
  ['designer_pool_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['solver_pool_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['critic_pool_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['doc_ids_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['session_id', "TEXT NOT NULL DEFAULT ''"],
  ['mode', "TEXT NOT NULL DEFAULT 'fresh'"],
  ['gm_provider_id', "TEXT NOT NULL DEFAULT ''"],
  ['gm_model', "TEXT NOT NULL DEFAULT ''"],
  ['gm_prompt', "TEXT NOT NULL DEFAULT ''"],
  ['round_note', "TEXT NOT NULL DEFAULT ''"],
];
for (const [col, def] of LEGACY_GEN_COLUMNS) {
  try {
    db.exec(`ALTER TABLE level_gen_generations ADD COLUMN ${col} ${def}`);
  } catch {
    // column already exists
  }
}

const LEGACY_CAND_COLUMNS: Array<[string, string]> = [
  ['parent_candidate_id', 'TEXT'],
  ['lineage_id', "TEXT NOT NULL DEFAULT ''"],
  ['prev_score', 'REAL'],
  ['change_note', "TEXT NOT NULL DEFAULT ''"],
];
for (const [col, def] of LEGACY_CAND_COLUMNS) {
  try {
    db.exec(`ALTER TABLE level_gen_candidates ADD COLUMN ${col} ${def}`);
  } catch {
    // column already exists
  }
}

// Backfill legacy generations into a default session
const orphanGenCount = db
  .prepare("SELECT COUNT(*) AS cnt FROM level_gen_generations WHERE session_id = '' OR session_id IS NULL")
  .get() as { cnt: number };
if (orphanGenCount && orphanGenCount.cnt > 0) {
  db.prepare(
    `INSERT OR IGNORE INTO level_gen_sessions (id, name, created_by, created_at)
     VALUES ('lgs-legacy', '기본 세션', 'system', ?)`
  ).run(nowIso);
  db.prepare(
    "UPDATE level_gen_generations SET session_id = 'lgs-legacy' WHERE session_id = '' OR session_id IS NULL"
  ).run();
}

const defaultInviteCode = (process.env.INVITE_CODE || 'WISHWALK-2026').trim();
if (defaultInviteCode) {
  const existing = db.prepare('SELECT code FROM invite_codes WHERE code = ?').get(defaultInviteCode);
  if (!existing) {
    db.prepare(
      'INSERT INTO invite_codes (code, created_by, max_uses, used_count, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(defaultInviteCode, 'system', 9999, 0, new Date().toISOString());
  }
}

const DEFAULT_AI_SETTINGS: Array<[string, string]> = [
  ['model', 'gpt-6.2-sol'],
  ['reasoning_effort', 'medium'],
  ['auth_mode', 'codex'],
  ['openai_api_key', ''],
];

for (const [k, v] of DEFAULT_AI_SETTINGS) {
  db.prepare('INSERT OR IGNORE INTO ai_settings (key, value) VALUES (?, ?)').run(k, v);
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

export interface HistoryRow {
  id: string;
  actor: string;
  source: string;
  summary: string;
  state: Uint8Array;
  created_at: string;
}

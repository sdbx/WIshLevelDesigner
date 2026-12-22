import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { CODEX_HOME_DIR, UPLOADS_DIR, db } from './db.js';
import { createHistorySnapshot } from './history.js';
import {
  deleteLevelMapEntities,
  getLiveDoc,
  getReconstructedLevelMap,
  getWorkspaceSnapshotJson,
  writeLevelMapEntitiesFromRecord,
} from './yjsServer.js';

export type ReasoningEffort = 'low' | 'medium' | 'high';
export type AiAuthMode = 'codex' | 'apikey';

export interface AiSettings {
  model: string;
  reasoningEffort: ReasoningEffort;
  authMode: AiAuthMode;
  hasApiKey: boolean;
}

export interface AiToolLog {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface CodexStatusInfo {
  installed: boolean;
  loggedIn: boolean;
  message: string;
}

export interface DeviceAuthSession {
  id: string;
  status: 'starting' | 'pending' | 'success' | 'error';
  verificationUrl: string | null;
  userCode: string | null;
  rawOutput: string;
  error: string | null;
}

export interface BrowserLoginSession {
  id: string;
  status: 'starting' | 'pending' | 'success' | 'error';
  loginUrl: string | null;
  rawOutput: string;
  error: string | null;
}

const CODEX_CMD = process.platform === 'win32' ? 'codex.cmd' : 'codex';
let activeDeviceSession: DeviceAuthSession | null = null;
let activeDeviceProc: ChildProcess | null = null;
let activeBrowserSession: BrowserLoginSession | null = null;
let activeBrowserProc: ChildProcess | null = null;

function normalizeIdeaDocMentions(content: string, doc: ReturnType<typeof getLiveDoc>): string {
  if (!content) return content;

  const collectEntries = (mapName: string): Array<{ id: string; name: string }> => {
    const res: Array<{ id: string; name: string }> = [];
    doc.getMap(mapName).forEach((val, key) => {
      const rec = (val && typeof val === 'object' ? val : {}) as Record<string, unknown>;
      res.push({ id: String(rec.id || key), name: String(rec.name || '') });
    });
    return res;
  };

  const buckets = {
    item: collectEntries('items'),
    attr: collectEntries('attributes'),
    action: collectEntries('actions'),
    room: collectEntries('rooms'),
  };

  const mapAlias = (rawType: string): keyof typeof buckets | null => {
    const k = rawType.trim().toLowerCase();
    if (k === 'item' || k === '아이템') return 'item';
    if (k === 'attr' || k === 'attribute' || k === '속성') return 'attr';
    if (k === 'action' || k === '행위' || k === '행동') return 'action';
    if (k === 'room' || k === '방') return 'room';
    return null;
  };

  const resolveInner = (rawInner: string): string | null => {
    const trimmed = rawInner.trim();
    if (!trimmed) return null;
    const pipeIdx = trimmed.indexOf('|');
    const target = (pipeIdx >= 0 ? trimmed.slice(0, pipeIdx) : trimmed).trim();
    if (!target) return null;

    const colonIdx = target.indexOf(':');
    if (colonIdx >= 0) {
      const type = mapAlias(target.slice(0, colonIdx));
      const rawRef = target.slice(colonIdx + 1).trim();
      if (!type || !rawRef) return null;
      const list = buckets[type];
      const byId = list.find((e) => e.id === rawRef);
      if (byId) return `[[${type}:${byId.id}]]`;
      const lower = rawRef.toLowerCase();
      const byName = list.find((e) => e.name.trim().toLowerCase() === lower);
      if (byName) return `[[${type}:${byName.id}]]`;
      return `[[${type}:${rawRef}]]`;
    }

    const order: Array<keyof typeof buckets> = ['item', 'room', 'action', 'attr'];
    for (const type of order) {
      const byId = buckets[type].find((e) => e.id === target);
      if (byId) return `[[${type}:${byId.id}]]`;
    }
    const lower = target.toLowerCase();
    for (const type of order) {
      const byName = buckets[type].find((e) => e.name.trim().toLowerCase() === lower);
      if (byName) return `[[${type}:${byName.id}]]`;
    }
    return null;
  };

  const segments = content.split(/(```[\s\S]*?```)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      return seg
        .replace(/`\[\[([^\]]+)\]\]`/g, (full, inner: string) => resolveInner(inner) ?? full)
        .replace(/\[\[([^\]]+)\]\]/g, (full, inner: string) => resolveInner(inner) ?? full);
    })
    .join('');
}

function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function getSettingValue(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM ai_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? fallback;
}

function setSettingValue(key: string, value: string): void {
  db.prepare(
    `INSERT INTO ai_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function getEffectiveOpenAiApiKey(): string {
  const saved = getSettingValue('openai_api_key', '').trim();
  if (saved) return saved;
  return (process.env.OPENAI_API_KEY || '').trim();
}

export function getAiSettings(): AiSettings {
  const model = getSettingValue('model', 'gpt-6.2-sol');
  const effort = getSettingValue('reasoning_effort', 'medium') as ReasoningEffort;
  const authMode = getSettingValue('auth_mode', 'codex') as AiAuthMode;
  return {
    model: model || 'gpt-6.2-sol',
    reasoningEffort: ['low', 'medium', 'high'].includes(effort) ? effort : 'medium',
    authMode: authMode === 'apikey' ? 'apikey' : 'codex',
    hasApiKey: getEffectiveOpenAiApiKey().length > 0,
  };
}

export function updateAiSettings(patch: {
  model?: string;
  reasoningEffort?: ReasoningEffort;
  authMode?: AiAuthMode;
  openaiApiKey?: string;
}): AiSettings {
  if (patch.model !== undefined && patch.model.trim()) {
    setSettingValue('model', patch.model.trim());
  }
  if (patch.reasoningEffort && ['low', 'medium', 'high'].includes(patch.reasoningEffort)) {
    setSettingValue('reasoning_effort', patch.reasoningEffort);
  }
  if (patch.authMode && ['codex', 'apikey'].includes(patch.authMode)) {
    setSettingValue('auth_mode', patch.authMode);
  }
  if (patch.openaiApiKey !== undefined) {
    setSettingValue('openai_api_key', patch.openaiApiKey.trim());
  }
  return getAiSettings();
}

function runCodexProcess(
  args: string[],
  stdinText?: string,
  timeoutMs = 120000,
  signal?: AbortSignal
): Promise<{
  code: number | null;
  stdout: string;
  stderr: string;
  notInstalled?: boolean;
  aborted?: boolean;
}> {
  if (signal?.aborted) {
    return Promise.resolve({
      code: -1,
      stdout: '',
      stderr: '사용자에 의해 실행이 중단되었습니다.',
      aborted: true,
    });
  }

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const proc = spawn(CODEX_CMD, args, {
      env: {
        ...process.env,
        CODEX_HOME: CODEX_HOME_DIR,
      },
      shell: process.platform === 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        proc.kill('SIGTERM');
      } catch {}
      resolve({
        code: -1,
        stdout,
        stderr: '사용자에 의해 실행이 중단되었습니다.',
        aborted: true,
      });
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        try {
          proc.kill('SIGTERM');
        } catch {}
        resolve({ code: -1, stdout, stderr: `${stderr}\nTimeout after ${timeoutMs}ms` });
      }
    }, timeoutMs);

    proc.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    proc.on('error', (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      cleanup();
      const isMissing = err.code === 'ENOENT';
      resolve({ code: -1, stdout, stderr: err.message, notInstalled: isMissing });
    });

    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      const combined = `${stdout}\n${stderr}`.toLowerCase();
      const notFound =
        code !== 0 &&
        (combined.includes('is not recognized') ||
          combined.includes('command not found') ||
          combined.includes('enoent'));
      resolve({ code, stdout, stderr, notInstalled: notFound });
    });

    if (stdinText !== undefined && proc.stdin) {
      proc.stdin.write(stdinText);
      proc.stdin.end();
    } else if (proc.stdin) {
      proc.stdin.end();
    }
  });
}

export async function getCodexLoginStatus(): Promise<CodexStatusInfo> {
  const res = await runCodexProcess(['login', 'status'], undefined, 10000);
  if (res.notInstalled) {
    return {
      installed: false,
      loggedIn: false,
      message: 'Codex CLI(@openai/codex)가 서버에 설치되어 있지 않습니다.',
    };
  }
  const combined = stripAnsi(`${res.stdout}\n${res.stderr}`).trim();
  const loggedIn = res.code === 0 && !combined.toLowerCase().includes('not logged in');
  return {
    installed: true,
    loggedIn,
    message: combined || (loggedIn ? 'Codex 로그인됨' : '로그인이 필요합니다.'),
  };
}

export function getDeviceAuthSession(): DeviceAuthSession | null {
  return activeDeviceSession;
}

export async function startCodexDeviceLogin(): Promise<DeviceAuthSession> {
  if (activeDeviceProc) {
    try {
      activeDeviceProc.kill('SIGTERM');
    } catch {}
    activeDeviceProc = null;
  }

  const session: DeviceAuthSession = {
    id: `dev-${uuidv4().slice(0, 8)}`,
    status: 'starting',
    verificationUrl: null,
    userCode: null,
    rawOutput: '',
    error: null,
  };
  activeDeviceSession = session;

  const proc = spawn(CODEX_CMD, ['login', '--device-auth'], {
    env: {
      ...process.env,
      CODEX_HOME: CODEX_HOME_DIR,
    },
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  activeDeviceProc = proc;

  const parseChunk = (chunk: Buffer) => {
    const clean = stripAnsi(chunk.toString());
    session.rawOutput += clean;

    const urlMatch = session.rawOutput.match(/https:\/\/[^\s)\]]+/i);
    if (urlMatch) {
      session.verificationUrl = urlMatch[0];
    }

    const codeMatch = session.rawOutput.match(/\b[A-Z0-9]{4,5}-[A-Z0-9]{4,6}\b/);
    if (codeMatch) {
      session.userCode = codeMatch[0];
    }

    if (session.verificationUrl || session.userCode) {
      session.status = 'pending';
    }
  };

  proc.stdout?.on('data', parseChunk);
  proc.stderr?.on('data', parseChunk);

  proc.on('error', (err) => {
    session.status = 'error';
    session.error = err.message;
  });

  proc.on('close', (code) => {
    activeDeviceProc = null;
    if (code === 0) {
      session.status = 'success';
    } else if (session.status !== 'error') {
      session.status = 'error';
      session.error = session.rawOutput.trim() || `Codex 로그인 종료 (코드 ${code})`;
    }
  });

  // Wait briefly (up to 4s) for URL & device code to appear
  for (let i = 0; i < 20; i++) {
    if (
      (session.verificationUrl && session.userCode) ||
      session.status === 'error' ||
      session.status === 'success'
    ) {
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  return session;
}

export async function logoutCodex(): Promise<void> {
  await runCodexProcess(['logout'], undefined, 10000);
}

export async function startCodexBrowserLogin(): Promise<BrowserLoginSession> {
  if (activeBrowserProc) {
    try {
      activeBrowserProc.kill('SIGTERM');
    } catch {}
    activeBrowserProc = null;
  }

  const session: BrowserLoginSession = {
    id: `brw-${uuidv4().slice(0, 8)}`,
    status: 'starting',
    loginUrl: null,
    rawOutput: '',
    error: null,
  };
  activeBrowserSession = session;

  const proc = spawn(CODEX_CMD, ['login'], {
    env: {
      ...process.env,
      CODEX_HOME: CODEX_HOME_DIR,
      BROWSER: 'none',
      DISPLAY: '',
    },
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  activeBrowserProc = proc;

  const parseChunk = (chunk: Buffer) => {
    const clean = stripAnsi(chunk.toString());
    session.rawOutput += clean;

    const urlMatch = session.rawOutput.match(/https:\/\/auth\.openai\.com[^\s)\]]+/i) ||
      session.rawOutput.match(/https:\/\/[^\s)\]]+/i);
    if (urlMatch) {
      session.loginUrl = urlMatch[0];
      session.status = 'pending';
    }
  };

  proc.stdout?.on('data', parseChunk);
  proc.stderr?.on('data', parseChunk);

  proc.on('error', (err) => {
    session.status = 'error';
    session.error = err.message;
  });

  proc.on('close', (code) => {
    activeBrowserProc = null;
    if (code === 0) {
      session.status = 'success';
    } else if (session.status !== 'error') {
      session.status = 'error';
      session.error = session.rawOutput.trim() || `Codex 웹 로그인 종료 (코드 ${code})`;
    }
  });

  for (let i = 0; i < 25; i++) {
    if (session.loginUrl || session.status === 'error' || session.status === 'success') {
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  return session;
}

export async function submitCodexCallbackUrl(callbackUrl: string): Promise<{
  ok: boolean;
  codexStatus: CodexStatusInfo;
  message: string;
}> {
  if (!activeBrowserSession || !activeBrowserProc) {
    throw new Error('먼저 "웹 로그인 URL 생성"을 눌러 로그인 세션을 시작하세요.');
  }

  let parsed: URL;
  try {
    parsed = new URL(callbackUrl.trim());
  } catch {
    throw new Error('올바른 URL 형식이 아닙니다. 브라우저 주소창의 전체 URL을 붙여넣으세요.');
  }

  if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('localhost 또는 127.0.0.1 콜백 URL만 허용됩니다.');
  }
  if (!parsed.pathname.includes('callback') || !parsed.searchParams.get('code')) {
    throw new Error('OAuth 인증 코드(code=)가 포함된 콜백 URL을 붙여넣어 주세요.');
  }

  const targetPort = parsed.port || '1455';
  const localCallback = `http://127.0.0.1:${targetPort}${parsed.pathname}${parsed.search}`;

  const cbRes = await fetch(localCallback);
  const cbText = await cbRes.text().catch(() => '');

  // Wait up to 5 seconds for codex login process to finish writing credentials
  for (let i = 0; i < 25; i++) {
    if (activeBrowserSession.status === 'success' || activeBrowserSession.status === 'error') {
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  const codexStatus = await getCodexLoginStatus();
  if (!codexStatus.loggedIn && activeBrowserSession.status === 'error') {
    throw new Error(activeBrowserSession.error || `콜백 처리 실패 (${cbRes.status} ${cbText})`);
  }

  return {
    ok: codexStatus.loggedIn,
    codexStatus,
    message: codexStatus.loggedIn
      ? 'Codex 웹 로그인이 서버에 저장되었습니다!'
      : '콜백을 전달했습니다. 로그인 상태를 확인해주세요.',
  };
}

async function performWebSearch(query: string): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const q = query.trim();
  if (!q) return [];
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36',
    },
  });
  if (!res.ok) {
    throw new Error(`웹 검색 실패 (${res.status})`);
  }
  const html = await res.text();
  const results: Array<{ title: string; url: string; snippet: string }> = [];
  const blockRegex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  const stripTags = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  while ((match = blockRegex.exec(html)) !== null && results.length < 6) {
    results.push({
      url: match[1],
      title: stripTags(match[2]),
      snippet: stripTags(match[3]),
    });
  }
  return results;
}

function expandMentionsContext(texts: string[]): Record<string, unknown> {
  const snap = getWorkspaceSnapshotJson();
  const refs: Record<string, unknown> = {};
  const joined = texts.join('\n');

  const bracketRegex = /\[\[(item|attr|action|room):([^\]]+)\]\]/g;
  const htmlRegex = /<span\b[^>]*data-entity-mention[^>]*>/gi;

  const collect = (type: string, id: string) => {
    const mapName =
      type === 'item'
        ? 'items'
        : type === 'attr'
          ? 'attributes'
          : type === 'action'
            ? 'actions'
            : 'rooms';
    const record = snap[mapName]?.[id];
    if (record) {
      refs[`${type}:${id}`] = record;
    }
  };

  let m: RegExpExecArray | null;
  while ((m = bracketRegex.exec(joined)) !== null) {
    collect(m[1], m[2]);
  }
  while ((m = htmlRegex.exec(joined)) !== null) {
    const tag = m[0];
    const t = tag.match(/data-entity-type=["'](item|attr|action|room)["']/i);
    const id = tag.match(/data-entity-id=["']([^"']+)["']/i);
    if (t && id) collect(t[1], id[1]);
  }

  return refs;
}

async function generateOpenAiImage(
  imagePrompt: string,
  signal?: AbortSignal
): Promise<string> {
  const apiKey = getEffectiveOpenAiApiKey();
  if (!apiKey) {
    throw new Error('실제 PNG 이미지 생성(gpt-image-1)을 위해 [AI 설정]에서 OpenAI API Key를 등록해주세요.');
  }

  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-image-1',
      prompt: imagePrompt,
      size: '1024x1024',
      quality: 'medium',
    }),
    signal,
  });

  const data = (await res.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(data.error?.message || `이미지 생성 API 오류 (${res.status})`);
  }

  const first = data.data?.[0];
  if (first?.b64_json) {
    const filename = `ai-${uuidv4().slice(0, 10)}.png`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), Buffer.from(first.b64_json, 'base64'));
    return `/uploads/${filename}`;
  }
  if (first?.url) {
    const imgRes = await fetch(first.url, { signal });
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const filename = `ai-${uuidv4().slice(0, 10)}.png`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
    return `/uploads/${filename}`;
  }

  throw new Error('이미지 생성 API가 이미지를 반환하지 않았습니다.');
}

function executeWorkspaceTool(
  toolName: string,
  args: Record<string, unknown>,
  options: {
    allowDbWrite: boolean;
    allowWebSearch: boolean;
    actorLabel: string;
    sourceTag: string;
    backupRef: { id: string | null };
    signal?: AbortSignal;
  }
): Promise<{ ok: boolean; result: unknown; summary: string }> | { ok: boolean; result: unknown; summary: string } {
  const doc = getLiveDoc();

  const ensureBackup = (reason: string) => {
    if (!options.backupRef.id) {
      options.backupRef.id = createHistorySnapshot(
        options.actorLabel,
        options.sourceTag,
        `AI 수정 전 자동 백업 (${reason})`
      );
    }
  };

  if (toolName === 'list_workspace_summary') {
    const snap = getWorkspaceSnapshotJson();
    const summarize = (rec: Record<string, unknown>) =>
      Object.values(rec).map((v) => {
        const obj = v as { id?: string; name?: string; type?: string };
        return { id: obj.id, name: obj.name, type: obj.type };
      });
    return {
      ok: true,
      summary: '워크스페이스 전체 목록 요약 조회',
      result: {
        attributes: summarize(snap.attributes || {}),
        items: summarize(snap.items || {}),
        actions: summarize(snap.actions || {}),
        rooms: summarize(snap.rooms || {}),
        files: summarize(snap.files || {}),
      },
    };
  }

  if (toolName === 'get_db_entries') {
    const col = String(args.collection || '');
    const allowed = ['items', 'attributes', 'actions', 'rooms', 'files'];
    if (!allowed.includes(col)) {
      return { ok: false, summary: `잘못된 컬렉션: ${col}`, result: { error: 'Invalid collection' } };
    }
    const snap = getWorkspaceSnapshotJson();
    const list = Object.values(snap[col] || {});
    return {
      ok: true,
      summary: `${col} (${list.length}개) 조회`,
      result: list,
    };
  }

  if (toolName === 'get_entity') {
    const type = String(args.type || '');
    const id = String(args.id || '');
    const mapName =
      type === 'item'
        ? 'items'
        : type === 'attr' || type === 'attribute'
          ? 'attributes'
          : type === 'action'
            ? 'actions'
            : type === 'room'
              ? 'rooms'
              : '';
    if (!mapName) {
      return { ok: false, summary: `잘못된 타입: ${type}`, result: { error: 'Invalid type' } };
    }
    const val = doc.getMap(mapName).get(id);
    return {
      ok: Boolean(val),
      summary: val ? `${type}:${id} 조회` : `${type}:${id} 없음`,
      result: val || { error: 'Not found' },
    };
  }

  if (toolName === 'get_idea_doc') {
    const id = String(args.id || '');
    const file = doc.getMap('files').get(id);
    const idea = doc.getMap('ideaDocs').get(id);
    return {
      ok: Boolean(idea || file),
      summary: `문서 ${id} 조회`,
      result: { file, doc: idea },
    };
  }

  if (toolName === 'get_level_map') {
    const id = String(args.id || '');
    const file = doc.getMap('files').get(id);
    const map = getReconstructedLevelMap(id) || doc.getMap('levelMaps').get(id);
    return {
      ok: Boolean(map || file),
      summary: `레벨맵 ${id} 조회`,
      result: { file, map },
    };
  }

  if (toolName === 'web_search') {
    if (!options.allowWebSearch) {
      return {
        ok: false,
        summary: '외부 검색 비활성화됨',
        result: { error: 'Web search is disabled for this node/chat.' },
      };
    }
    const query = String(args.query || '');
    return performWebSearch(query)
      .then((results) => ({
        ok: true,
        summary: `웹 검색 "${query}" (${results.length}건)`,
        result: results,
      }))
      .catch((err) => ({
        ok: false,
        summary: `웹 검색 실패: ${err instanceof Error ? err.message : String(err)}`,
        result: { error: err instanceof Error ? err.message : 'Search failed' },
      }));
  }

  // Write tools require allowDbWrite
  if (!options.allowDbWrite) {
    return {
      ok: false,
      summary: `${toolName} 차단됨 (DB 수정 비활성화)`,
      result: { error: 'DB write permission is disabled. Only read tools are allowed.' },
    };
  }

  if (toolName === 'upsert_item') {
    const id = String(args.id || `item-${uuidv4().slice(0, 8)}`);
    const itemsMap = doc.getMap('items');
    const existing = (itemsMap.get(id) as Record<string, unknown> | undefined) || {};
    ensureBackup(`아이템 ${args.name || id}`);
    const next = {
      id,
      name: String(args.name ?? existing.name ?? '새 아이템'),
      value: Number(args.value ?? existing.value ?? 0),
      description: String(args.description ?? existing.description ?? ''),
      attributes: Array.isArray(args.attributes)
        ? args.attributes
        : (existing.attributes as unknown[]) || [],
      images: Array.isArray(args.images) ? args.images : (existing.images as unknown[]) || [],
      order: Number(args.order ?? existing.order ?? itemsMap.size),
    };
    doc.transact(() => itemsMap.set(id, next), 'ai-tool');
    return { ok: true, summary: `아이템 저장: ${next.name} (${id})`, result: next };
  }

  if (toolName === 'delete_item') {
    const id = String(args.id || '');
    ensureBackup(`아이템 삭제 ${id}`);
    doc.transact(() => doc.getMap('items').delete(id), 'ai-tool');
    return { ok: true, summary: `아이템 삭제: ${id}`, result: { deleted: id } };
  }

  if (toolName === 'upsert_attribute') {
    const id = String(args.id || `attr-${uuidv4().slice(0, 8)}`);
    const attrMap = doc.getMap('attributes');
    const existing = (attrMap.get(id) as Record<string, unknown> | undefined) || {};
    ensureBackup(`속성 ${args.name || id}`);
    const next = {
      id,
      name: String(args.name ?? existing.name ?? '새 속성'),
      type: ['tag', 'number', 'text'].includes(String(args.type))
        ? String(args.type)
        : String(existing.type || 'tag'),
      color: String(args.color ?? existing.color ?? '#2563eb'),
      description: String(args.description ?? existing.description ?? ''),
      order: Number(args.order ?? existing.order ?? attrMap.size),
    };
    doc.transact(() => attrMap.set(id, next), 'ai-tool');
    return { ok: true, summary: `속성 저장: ${next.name} (${id})`, result: next };
  }

  if (toolName === 'delete_attribute') {
    const id = String(args.id || '');
    ensureBackup(`속성 삭제 ${id}`);
    doc.transact(() => doc.getMap('attributes').delete(id), 'ai-tool');
    return { ok: true, summary: `속성 삭제: ${id}`, result: { deleted: id } };
  }

  if (toolName === 'upsert_action') {
    const id = String(args.id || `act-${uuidv4().slice(0, 8)}`);
    const actMap = doc.getMap('actions');
    const existing = (actMap.get(id) as Record<string, unknown> | undefined) || {};
    ensureBackup(`행위 ${args.name || id}`);
    const next = {
      id,
      name: String(args.name ?? existing.name ?? '새 행위'),
      category: String(args.category ?? existing.category ?? '일반'),
      description: String(args.description ?? existing.description ?? ''),
      order: Number(args.order ?? existing.order ?? actMap.size),
    };
    doc.transact(() => actMap.set(id, next), 'ai-tool');
    return { ok: true, summary: `행위 저장: ${next.name} (${id})`, result: next };
  }

  if (toolName === 'delete_action') {
    const id = String(args.id || '');
    ensureBackup(`행위 삭제 ${id}`);
    doc.transact(() => doc.getMap('actions').delete(id), 'ai-tool');
    return { ok: true, summary: `행위 삭제: ${id}`, result: { deleted: id } };
  }

  if (toolName === 'upsert_room') {
    const id = String(args.id || `room-${uuidv4().slice(0, 8)}`);
    const roomsMap = doc.getMap('rooms');
    const existing = (roomsMap.get(id) as Record<string, unknown> | undefined) || {};
    ensureBackup(`방 ${args.name || id}`);
    const next = {
      id,
      name: String(args.name ?? existing.name ?? '새 방'),
      description: String(args.description ?? existing.description ?? ''),
      itemIds: Array.isArray(args.itemIds) ? args.itemIds : (existing.itemIds as unknown[]) || [],
      solutions: Array.isArray(args.solutions)
        ? args.solutions
        : (existing.solutions as unknown[]) || [],
      doors: Array.isArray(args.doors)
        ? args.doors
        : (existing.doors as unknown[]) || [
            { id: `door-${uuidv4().slice(0, 8)}`, label: '출입문', gridX: 9, gridY: 4, side: 'right' },
          ],
      annotations: Array.isArray(args.annotations)
        ? args.annotations
        : (existing.annotations as unknown[]) || [],
      images: Array.isArray(args.images) ? args.images : (existing.images as unknown[]) || [],
      order: Number(args.order ?? existing.order ?? roomsMap.size),
    };
    doc.transact(() => roomsMap.set(id, next), 'ai-tool');
    return { ok: true, summary: `방 저장: ${next.name} (${id})`, result: next };
  }

  if (toolName === 'delete_room') {
    const id = String(args.id || '');
    ensureBackup(`방 삭제 ${id}`);
    doc.transact(() => doc.getMap('rooms').delete(id), 'ai-tool');
    return { ok: true, summary: `방 삭제: ${id}`, result: { deleted: id } };
  }

  if (toolName === 'create_idea_doc') {
    const id = `file-idea-${uuidv4().slice(0, 8)}`;
    const name = String(args.name || 'AI 생성 문서');
    const content = normalizeIdeaDocMentions(String(args.content || ''), doc);
    const parentId = args.parentId ? String(args.parentId) : null;
    ensureBackup(`문서 생성 ${name}`);
    const filesMap = doc.getMap('files');
    const docsMap = doc.getMap('ideaDocs');
    doc.transact(() => {
      filesMap.set(id, {
        id,
        parentId,
        name,
        type: 'idea',
        order: filesMap.size,
        createdAt: new Date().toISOString(),
      });
      docsMap.set(id, { id, content, externalUpdatedAt: Date.now() });
    }, 'ai-tool');
    return { ok: true, summary: `아이디어 문서 생성: ${name} (${id})`, result: { id, name } };
  }

  if (toolName === 'update_idea_doc') {
    const id = String(args.id || '');
    const content = normalizeIdeaDocMentions(String(args.content || ''), doc);
    const name = args.name !== undefined ? String(args.name) : undefined;
    ensureBackup(`문서 수정 ${id}`);
    const filesMap = doc.getMap('files');
    const docsMap = doc.getMap('ideaDocs');
    doc.transact(() => {
      docsMap.set(id, { id, content, externalUpdatedAt: Date.now() });
      if (name && filesMap.has(id)) {
        const f = filesMap.get(id) as Record<string, unknown>;
        filesMap.set(id, { ...f, name });
      }
    }, 'ai-tool');
    return { ok: true, summary: `아이디어 문서 수정: ${id}`, result: { id } };
  }

  if (toolName === 'update_level_map') {
    const id = String(args.id || '');
    const existing = getReconstructedLevelMap(id) || {
      id,
      nodes: [],
      edges: [],
      annotations: [],
      pipelineNodes: [],
      pipelineEdges: [],
    };
    ensureBackup(`레벨맵 수정 ${id}`);
    const next = {
      id,
      nodes: Array.isArray(args.nodes) ? args.nodes : existing.nodes,
      edges: Array.isArray(args.edges) ? args.edges : existing.edges,
      annotations: Array.isArray(args.annotations) ? args.annotations : existing.annotations,
      pipelineNodes: existing.pipelineNodes,
      pipelineEdges: existing.pipelineEdges,
    };
    doc.transact(() => writeLevelMapEntitiesFromRecord(doc, next as { id: string } & Record<string, unknown>), 'ai-tool');
    return { ok: true, summary: `레벨맵 수정: ${id}`, result: next };
  }

  if (toolName === 'create_image_asset') {
    return (async () => {
      const imagePrompt = String(args.prompt || args.title || '').trim();
      const rawSvg = String(args.svg || '');
      const hasApiKey = getEffectiveOpenAiApiKey().length > 0;

      let url = '';
      let modeLabel = '';

      if (hasApiKey && imagePrompt) {
        try {
          url = await generateOpenAiImage(imagePrompt, options.signal);
          modeLabel = 'gpt-image-1 PNG';
        } catch (err) {
          if (!rawSvg.includes('<svg')) {
            return {
              ok: false,
              summary: `이미지 생성 실패: ${err instanceof Error ? err.message : String(err)}`,
              result: { error: err instanceof Error ? err.message : 'Image generation failed' },
            };
          }
        }
      }

      if (!url) {
        if (!rawSvg.includes('<svg')) {
          return {
            ok: false,
            summary: '이미지 생성 실패 (API 키 미등록 — SVG 폴백도 없음)',
            result: {
              error:
                '실제 이미지(gpt-image-1)를 생성하려면 [AI 설정]에 OpenAI API Key를 등록하거나, svg 필드를 전달하세요.',
            },
          };
        }
        const svgClean = rawSvg.slice(rawSvg.indexOf('<svg'), rawSvg.lastIndexOf('</svg>') + 6);
        const filename = `ai-${uuidv4().slice(0, 10)}.svg`;
        fs.writeFileSync(path.join(UPLOADS_DIR, filename), svgClean, 'utf-8');
        url = `/uploads/${filename}`;
        modeLabel = 'SVG 폴백 (고화질 PNG는 AI 설정에 API Key 등록 필요)';
      }

      const attachTo = args.attachTo as { type?: string; id?: string } | undefined;
      if (attachTo?.type && attachTo?.id) {
        const targetType = attachTo.type;
        const targetId = attachTo.id;
        if (targetType === 'item') {
          const itemsMap = doc.getMap('items');
          const item = itemsMap.get(targetId) as Record<string, unknown> | undefined;
          if (!item) {
            return {
              ok: false,
              summary: `아이템 ${targetId} 없음 (이미지 ${url} 저장됨)`,
              result: { url, error: 'Item not found' },
            };
          }
          ensureBackup(`아이템 이미지 첨부 ${item.name || targetId}`);
          const prevImages = Array.isArray(item.images) ? item.images : [];
          doc.transact(() => itemsMap.set(targetId, { ...item, images: [...prevImages, url] }), 'ai-tool');
          return {
            ok: true,
            summary: `이미지(${modeLabel}) 생성 및 아이템(${item.name || targetId}) 등록: ${url}`,
            result: { url, mode: modeLabel, attachedTo: attachTo },
          };
        }
        if (targetType === 'room') {
          const roomsMap = doc.getMap('rooms');
          const room = roomsMap.get(targetId) as Record<string, unknown> | undefined;
          if (!room) {
            return {
              ok: false,
              summary: `방 ${targetId} 없음 (이미지 ${url} 저장됨)`,
              result: { url, error: 'Room not found' },
            };
          }
          ensureBackup(`방 이미지 첨부 ${room.name || targetId}`);
          const prevImages = Array.isArray(room.images) ? room.images : [];
          doc.transact(() => roomsMap.set(targetId, { ...room, images: [...prevImages, url] }), 'ai-tool');
          return {
            ok: true,
            summary: `이미지(${modeLabel}) 생성 및 방(${room.name || targetId}) 등록: ${url}`,
            result: { url, mode: modeLabel, attachedTo: attachTo },
          };
        }
        if (targetType === 'idea') {
          const docsMap = doc.getMap('ideaDocs');
          const idea = (docsMap.get(targetId) as { id: string; content: string } | undefined) || {
            id: targetId,
            content: '',
          };
          ensureBackup(`문서 이미지 첨부 ${targetId}`);
          const nextContent = `${idea.content}\n<img src="${url}" />`;
          doc.transact(() => docsMap.set(targetId, { id: targetId, content: nextContent }), 'ai-tool');
          return {
            ok: true,
            summary: `이미지(${modeLabel}) 생성 및 문서(${targetId}) 삽입: ${url}`,
            result: { url, mode: modeLabel, attachedTo: attachTo },
          };
        }
      }

      return { ok: true, summary: `이미지(${modeLabel}) 생성됨: ${url}`, result: { url, mode: modeLabel } };
    })();
  }

  if (toolName === 'create_folder') {
    const id = `file-folder-${uuidv4().slice(0, 8)}`;
    const name = String(args.name || '새 폴더');
    const parentId = args.parentId ? String(args.parentId) : null;
    ensureBackup(`폴더 생성 ${name}`);
    const filesMap = doc.getMap('files');
    doc.transact(() => {
      filesMap.set(id, {
        id,
        parentId,
        name,
        type: 'folder',
        order: filesMap.size,
        createdAt: new Date().toISOString(),
      });
    }, 'ai-tool');
    return { ok: true, summary: `폴더 생성: ${name} (${id})`, result: { id, name } };
  }

  if (toolName === 'create_level_map') {
    const id = `file-levelmap-${uuidv4().slice(0, 8)}`;
    const name = String(args.name || '새 레벨디자인 맵');
    const parentId = args.parentId ? String(args.parentId) : null;
    ensureBackup(`레벨맵 생성 ${name}`);
    const filesMap = doc.getMap('files');
    const mapData = {
      id,
      nodes: Array.isArray(args.nodes) ? args.nodes : [],
      edges: Array.isArray(args.edges) ? args.edges : [],
      annotations: Array.isArray(args.annotations) ? args.annotations : [],
    };
    doc.transact(() => {
      filesMap.set(id, {
        id,
        parentId,
        name,
        type: 'levelmap',
        order: filesMap.size,
        createdAt: new Date().toISOString(),
      });
      writeLevelMapEntitiesFromRecord(doc, mapData);
    }, 'ai-tool');
    return { ok: true, summary: `레벨맵 생성: ${name} (${id})`, result: { id, name } };
  }

  if (toolName === 'delete_file') {
    const id = String(args.id || '');
    ensureBackup(`파일/폴더 삭제 ${id}`);
    doc.transact(() => {
      const filesMap = doc.getMap('files');
      const allFiles = Array.from(filesMap.values()) as Array<{ id: string; parentId: string | null }>;
      const toDelete = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of allFiles) {
          if (f.parentId && toDelete.has(f.parentId) && !toDelete.has(f.id)) {
            toDelete.add(f.id);
            changed = true;
          }
        }
      }
      for (const delId of toDelete) {
        filesMap.delete(delId);
        doc.getMap('ideaDocs').delete(delId);
        deleteLevelMapEntities(doc, delId);
        doc.getMap('pipelines').delete(delId);
      }
    }, 'ai-tool');
    return { ok: true, summary: `파일/폴더 삭제: ${id}`, result: { deleted: id } };
  }

  return { ok: false, summary: `알 수 없는 툴: ${toolName}`, result: { error: 'Unknown tool' } };
}

function parseCodexJsonl(stdout: string): string {
  const lines = stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let lastAgentText = '';

  for (const line of lines) {
    try {
      const ev = JSON.parse(line) as {
        type?: string;
        item?: { type?: string; text?: string };
        msg?: { type?: string; message?: string; text?: string };
        text?: string;
      };
      if (ev.type === 'item.completed' && ev.item?.type === 'agent_message' && ev.item.text) {
        lastAgentText = ev.item.text;
      } else if (ev.type === 'agent_message' && ev.text) {
        lastAgentText = ev.text;
      } else if (ev.msg?.type === 'agent_message' && (ev.msg.message || ev.msg.text)) {
        lastAgentText = ev.msg.message || ev.msg.text || '';
      }
    } catch {
      // ignore non-json lines
    }
  }

  return lastAgentText || stdout.trim();
}

function tryExtractJsonEnvelope(rawText: string): {
  type?: string;
  calls?: Array<{ name: string; args?: Record<string, unknown> }>;
  answer?: string;
  imagePrompt?: string;
  svg?: string;
} | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  if (!candidate.startsWith('{')) return null;
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

async function invokeModelRaw(
  promptText: string,
  allowWebSearch: boolean,
  signal?: AbortSignal
): Promise<string> {
  const settings = getAiSettings();

  if (settings.authMode === 'apikey') {
    const apiKey = getSettingValue('openai_api_key', '');
    if (!apiKey) {
      throw new Error('OpenAI API 키가 설정되지 않았습니다. AI 설정에서 API 키를 입력하거나 Codex 로그인을 사용하세요.');
    }
    const body: Record<string, unknown> = {
      model: settings.model,
      reasoning: { effort: settings.reasoningEffort },
      input: promptText,
    };
    if (allowWebSearch) {
      body.tools = [{ type: 'web_search_preview' }];
    }
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });
    const data = (await res.json()) as {
      output_text?: string;
      output?: Array<{ content?: Array<{ text?: string }> }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || `OpenAI API 오류 (${res.status})`);
    }
    if (data.output_text) return data.output_text;
    const parts: string[] = [];
    for (const item of data.output || []) {
      for (const c of item.content || []) {
        if (c.text) parts.push(c.text);
      }
    }
    return parts.join('\n').trim();
  }

  // Codex subscription CLI mode (web search is handled by workspace tool web_search)
  const args = [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--config',
    'approval_policy="never"',
    '--config',
    `model="${settings.model}"`,
    '--config',
    `model_reasoning_effort="${settings.reasoningEffort}"`,
    '-',
  ];

  const res = await runCodexProcess(args, promptText, 180000, signal);
  if (res.aborted) {
    throw new Error('사용자에 의해 실행이 중단되었습니다.');
  }
  if (res.notInstalled) {
    throw new Error(
      '서버에 @openai/codex CLI가 설치되어 있지 않습니다. Docker 이미지로 실행하거나 AI 설정에서 API 키 모드를 사용하세요.'
    );
  }
  if (res.code !== 0) {
    const msg = stripAnsi(`${res.stderr}\n${res.stdout}`).trim();
    if (msg.toLowerCase().includes('login') || msg.toLowerCase().includes('auth')) {
      throw new Error(`Codex 로그인이 필요합니다. 상단 [AI 설정]에서 로그인을 완료해주세요.\n(${msg})`);
    }
    throw new Error(msg || `Codex 실행 오류 (exit ${res.code})`);
  }

  return parseCodexJsonl(res.stdout);
}

export async function runAiAgent(params: {
  prompt: string;
  inputs?: Array<{ label: string; content: string }>;
  chatHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  pageContext?: Record<string, unknown> | null;
  allowDbWrite: boolean;
  allowWebSearch: boolean;
  outputMode?: 'text' | 'image';
  actorLabel: string;
  sourceTag: 'ai-chat' | 'ai-pipeline';
  signal?: AbortSignal;
}): Promise<{
  text: string;
  imageUrl?: string;
  toolLogs: AiToolLog[];
  backupSnapshotId: string | null;
}> {
  const toolLogs: AiToolLog[] = [];
  const backupRef: { id: string | null } = { id: null };

  const expandedMentions = expandMentionsContext([
    params.prompt,
    ...(params.inputs || []).map((i) => i.content),
    ...(params.chatHistory || []).map((m) => m.content),
  ]);

  const hasApiKey = getEffectiveOpenAiApiKey().length > 0;
  const systemGuide = [
    '당신은 협업 기획 워크스페이스 WishWalk의 AI 어시스턴트입니다.',
    '이 워크스페이스에는 아이디어 문서, DB(아이템·속성·행위·방), 레벨디자인 맵이 있습니다.',
    '중요 원칙: 사용자가 요청한 본래 의도를 그대로 충실하게 따르세요.',
    '- 사용자가 일반 자료 조사, 이야기 정리, 요약, 분석, 문서 작성을 요청할 때는 게임 컨셉이나 WishWalk 방 아이디어로 억지로 각색하거나 내용을 변질시키지 마세요.',
    '- 사용자가 명시적으로 게임 기획, 레벨 디자인, 방/아이템 설계를 요청한 경우에만 게임 기획 관점을 적용하세요.',
    '한국어로 명확하고 정확하게 답변하며, 사람이 UI에서 할 수 있는 모든 조회·생성·수정·이미지 첨부 작업을 필요 시 툴 호출로 직접 수행하세요.',
    '',
    '사용 가능한 워크스페이스 툴:',
    '- list_workspace_summary(): 전체 DB 및 파일 이름/ID 요약 조회',
    '- get_db_entries({ "collection": "items" | "attributes" | "actions" | "rooms" | "files" }): 해당 컬렉션 전체 조회',
    '- get_entity({ "type": "item" | "attr" | "action" | "room", "id": "..." }): 특정 항목 상세 조회',
    '- get_idea_doc({ "id": "..." }): 아이디어 문서 본문 조회',
    '- get_level_map({ "id": "..." }): 레벨디자인 맵 노드/엣지 조회',
    params.allowWebSearch
      ? '- web_search({ "query": "..." }): 외부 웹 검색'
      : '- (외부 검색 비활성화됨)',
    params.allowDbWrite
      ? [
          '- upsert_item({ id?, name, value?, description?, attributes?, images? }): 아이템 생성/수정 (images는 ["/uploads/..."] 배열)',
          '- delete_item({ id })',
          '- upsert_attribute({ id?, name, type: "tag"|"number"|"text", color?, description? }): 속성 생성/수정',
          '- delete_attribute({ id })',
          '- upsert_action({ id?, name, category?, description? }): 행위 생성/수정',
          '- delete_action({ id })',
          '- upsert_room({ id?, name, description?, itemIds?, solutions?, doors?, annotations?, images? }): 방 생성/수정',
          '- delete_room({ id })',
          hasApiKey
            ? '- create_image_asset({ prompt, title?, attachTo?: { type: "item"|"room"|"idea", id: "..." } }): gpt-image-1 API로 고화질 PNG 이미지를 생성해 저장하고, attachTo를 지정하면 해당 아이템/방/문서에 즉시 등록합니다. prompt에는 영어로 묘사를 자세히 적으세요.'
            : '- create_image_asset({ prompt?, title?, svg, attachTo?: { type: "item"|"room"|"idea", id: "..." } }): 현재 OpenAI API Key가 미등록 상태이므로 깔끔한 SVG 일러스트로 저장합니다. attachTo를 지정하면 해당 아이템/방/문서에 즉시 등록합니다.',
          '- create_folder({ name, parentId? }): 탐색기 폴더 생성',
          '- create_level_map({ name, parentId?, nodes?, edges?, annotations? }): 새 레벨디자인 맵 생성',
          '- create_idea_doc({ name, content, parentId? }): 새 아이디어 문서 생성 (마크다운 문법 #, ##, **, 표 | col |, 목록, [[type:id]] 멘션 지원 — [[type:id]]는 백틱(`)으로 감싸지 마세요)',
          '- update_idea_doc({ id, name?, content }): 기존 아이디어 문서 수정 (마크다운 또는 HTML 지원, [[type:id]]는 백틱(`)으로 감싸지 마세요)',
          '- update_level_map({ id, nodes?, edges?, annotations? }): 레벨디자인 맵 수정',
          '- delete_file({ id }): 탐색기 파일/폴더 삭제',
        ].join('\n')
      : '- (DB/문서 수정 권한이 비활성화되어 있으므로 조회만 가능)',
    '',
    '중요 응답 형식(반드시 순수 JSON 객체 하나만 출력하세요):',
    '1) 툴을 호출해야 할 때:',
    '{"type":"tool_calls","calls":[{"name":"툴이름","args":{...}}]}',
    '2) 최종 답변을 반환할 때:',
    params.outputMode === 'image'
      ? hasApiKey
        ? '{"type":"final","answer":"이미지 설명","imagePrompt":"detailed English prompt describing the artwork, composition, lighting, style for gpt-image-1"}'
        : '{"type":"final","answer":"이미지 설명","svg":"<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"800\\" height=\\"520\\" viewBox=\\"0 0 800 520\\">...</svg>"}'
      : '{"type":"final","answer":"최종 답변 내용 (필요 시 마크다운 및 [[item:id]] 등 멘션 토큰 사용)"}',
  ].join('\n');

  const scratchTurns: string[] = [];

  for (let turn = 0; turn < 6; turn++) {
    if (params.signal?.aborted) {
      throw new Error('사용자에 의해 실행이 중단되었습니다.');
    }
    const promptParts = [
      systemGuide,
      '',
      '=== 현재 열린 페이지 컨텍스트 ===',
      JSON.stringify(params.pageContext || { note: '없음' }, null, 2),
      '',
      '=== 프롬프트/입력에 포함된 DB 멘션 참조 ===',
      JSON.stringify(expandedMentions, null, 2),
    ];

    if (params.inputs && params.inputs.length > 0) {
      promptParts.push('', '=== 이전 노드 입력 데이터 ===');
      for (const inp of params.inputs) {
        promptParts.push(`[${inp.label}]\n${inp.content}`);
      }
    }

    if (params.chatHistory && params.chatHistory.length > 0) {
      promptParts.push('', '=== 최근 대화 내역 ===');
      for (const msg of params.chatHistory.slice(-8)) {
        promptParts.push(`${msg.role === 'user' ? '사용자' : 'AI'}: ${msg.content}`);
      }
    }

    promptParts.push('', '=== 현재 요청 ===', params.prompt);

    if (scratchTurns.length > 0) {
      promptParts.push('', '=== 지금까지 실행한 툴 호출 결과 ===', scratchTurns.join('\n\n'));
      promptParts.push('', '위 툴 결과를 바탕으로 추가 툴 호출이 필요하면 tool_calls JSON을, 충분하면 final JSON을 출력하세요.');
    }

    const rawResponse = await invokeModelRaw(
      promptParts.join('\n'),
      params.allowWebSearch,
      params.signal
    );
    const envelope = tryExtractJsonEnvelope(rawResponse);

    if (envelope?.type === 'tool_calls' && Array.isArray(envelope.calls) && envelope.calls.length > 0) {
      const turnResults: Array<{ tool: string; ok: boolean; result: unknown }> = [];
      for (const call of envelope.calls) {
        const res = await executeWorkspaceTool(call.name, call.args || {}, {
          allowDbWrite: params.allowDbWrite,
          allowWebSearch: params.allowWebSearch,
          actorLabel: params.actorLabel,
          sourceTag: params.sourceTag,
          backupRef,
          signal: params.signal,
        });
        toolLogs.push({
          tool: call.name,
          args: call.args || {},
          ok: res.ok,
          summary: res.summary,
        });
        turnResults.push({ tool: call.name, ok: res.ok, result: res.result });
      }
      scratchTurns.push(JSON.stringify(turnResults, null, 2));
      continue;
    }

    const finalText = envelope?.answer ?? rawResponse;
    let imageUrl: string | undefined;

    if (params.outputMode === 'image') {
      if (hasApiKey && (envelope?.imagePrompt || finalText)) {
        imageUrl = await generateOpenAiImage(
          envelope?.imagePrompt || finalText,
          params.signal
        );
      } else {
        const svgContent =
          envelope?.svg ||
          (rawResponse.includes('<svg')
            ? rawResponse.slice(rawResponse.indexOf('<svg'), rawResponse.lastIndexOf('</svg>') + 6)
            : '');
        if (svgContent && svgContent.includes('<svg')) {
          const filename = `ai-${uuidv4().slice(0, 10)}.svg`;
          fs.writeFileSync(path.join(UPLOADS_DIR, filename), svgContent, 'utf-8');
          imageUrl = `/uploads/${filename}`;
        }
      }
    }

    return {
      text: finalText,
      imageUrl,
      toolLogs,
      backupSnapshotId: backupRef.id,
    };
  }

  return {
    text: '툴 호출 횟수 제한(6회)에 도달해 작업을 마무리했습니다.',
    toolLogs,
    backupSnapshotId: backupRef.id,
  };
}

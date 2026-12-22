import { spawn, type ChildProcess } from 'node:child_process';
import { v4 as uuidv4 } from 'uuid';
import { getEffectiveOpenAiApiKey } from './aiService.js';
import { AGY_HOME_DIR, CODEX_HOME_DIR, db } from './db.js';

export type ProviderKind = 'codex' | 'agy' | 'openai_compat';

export interface LlmProviderPublic {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  hasApiKey: boolean;
  defaultModel: string;
  effort: string;
  createdAt: string;
  builtIn: boolean;
}

interface ProviderRow {
  id: string;
  name: string;
  kind: string;
  base_url: string;
  api_key: string;
  default_model: string;
  effort: string;
  created_at: string;
}

export interface AgyStatusInfo {
  installed: boolean;
  loggedIn: boolean;
  message: string;
}

export interface AgyLoginSession {
  id: string;
  status: 'starting' | 'pending' | 'success' | 'error';
  loginUrl: string | null;
  rawOutput: string;
  error: string | null;
}

const CODEX_CMD = process.platform === 'win32' ? 'codex.cmd' : 'codex';
const AGY_CMD = process.platform === 'win32' ? 'agy.exe' : 'agy';
const BUILTIN_IDS = new Set(['codex-default', 'agy-default']);

let activeAgyLoginSession: AgyLoginSession | null = null;
let activeAgyLoginProc: ChildProcess | null = null;

function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function getAgyEnv(): NodeJS.ProcessEnv {
  if (process.env.AGY_HOME) {
    return {
      ...process.env,
      HOME: AGY_HOME_DIR,
      USERPROFILE: AGY_HOME_DIR,
      AGY_HOME: AGY_HOME_DIR,
    };
  }
  return { ...process.env };
}

function toPublic(row: ProviderRow): LlmProviderPublic {
  const kind: ProviderKind =
    row.kind === 'agy' ? 'agy' : row.kind === 'openai_compat' ? 'openai_compat' : 'codex';
  return {
    id: row.id,
    name: row.name,
    kind,
    baseUrl: row.base_url || '',
    hasApiKey: Boolean((row.api_key || '').trim()),
    defaultModel: row.default_model || '',
    effort: row.effort || 'medium',
    createdAt: row.created_at,
    builtIn: BUILTIN_IDS.has(row.id),
  };
}

export function listProviders(): LlmProviderPublic[] {
  const rows = db
    .prepare('SELECT * FROM llm_providers ORDER BY created_at ASC, id ASC')
    .all() as unknown as ProviderRow[];
  return rows.map(toPublic);
}

function getProviderRow(id: string): ProviderRow | undefined {
  return db.prepare('SELECT * FROM llm_providers WHERE id = ?').get(id) as unknown as
    | ProviderRow
    | undefined;
}

export function upsertProvider(input: {
  id?: string;
  name: string;
  kind: ProviderKind;
  baseUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  defaultModel?: string;
  effort?: string;
}): LlmProviderPublic {
  const id = (input.id || '').trim() || `prov-${uuidv4().slice(0, 8)}`;
  const existing = getProviderRow(id);
  const name = input.name.trim() || 'LLM 프로바이더';
  const kind: ProviderKind =
    input.kind === 'agy' ? 'agy' : input.kind === 'openai_compat' ? 'openai_compat' : 'codex';
  const baseUrl = (input.baseUrl ?? existing?.base_url ?? '').trim();
  const nextApiKey = input.clearApiKey
    ? ''
    : input.apiKey !== undefined && input.apiKey.trim().length > 0
      ? input.apiKey.trim()
      : existing?.api_key ?? '';
  const defaultModel = (input.defaultModel ?? existing?.default_model ?? '').trim();
  const effort = ['low', 'medium', 'high'].includes(String(input.effort || existing?.effort || 'medium'))
    ? String(input.effort || existing?.effort || 'medium')
    : 'medium';
  const createdAt = existing?.created_at || new Date().toISOString();

  db.prepare(
    `INSERT INTO llm_providers (id, name, kind, base_url, api_key, default_model, effort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       kind = excluded.kind,
       base_url = excluded.base_url,
       api_key = excluded.api_key,
       default_model = excluded.default_model,
       effort = excluded.effort`
  ).run(id, name, kind, baseUrl, nextApiKey, defaultModel, effort, createdAt);

  return toPublic(getProviderRow(id)!);
}

export function deleteProvider(id: string): { deleted: boolean } {
  if (BUILTIN_IDS.has(id)) {
    throw new Error('기본 내장 프로바이더(codex-default, agy-default)는 삭제할 수 없습니다.');
  }
  db.prepare('DELETE FROM llm_providers WHERE id = ?').run(id);
  return { deleted: true };
}

function runCliProcess(
  cmd: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  stdinText: string | null,
  timeoutMs: number | null,
  signal?: AbortSignal,
  onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void
): Promise<{
  code: number | null;
  stdout: string;
  stderr: string;
  notInstalled: boolean;
  aborted: boolean;
}> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let aborted = false;
    let stdoutLoggedFirst = false;
    let lastByteLogAt = 0;
    let lastErrLogAt = 0;

    const proc = spawn(cmd, args, {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const finish = (code: number | null, notInstalled = false) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ code, stdout, stderr, notInstalled, aborted });
    };

    const onAbort = () => {
      aborted = true;
      try {
        proc.kill('SIGTERM');
      } catch {}
      setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {}
      }, 1500);
      finish(-1, false);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const timer =
      timeoutMs && timeoutMs > 0
        ? setTimeout(() => {
            stderr += `\nTimeout after ${timeoutMs}ms`;
            onLog?.('error', `타임아웃 (${Math.round(timeoutMs / 1000)}초 초과)`);
            try {
              proc.kill('SIGKILL');
            } catch {}
            finish(-1, false);
          }, timeoutMs)
        : null;

    proc.stdout?.on('data', (chunk) => {
      const s = String(chunk);
      stdout += s;
      const now = Date.now();
      if (!stdoutLoggedFirst && s.trim()) {
        stdoutLoggedFirst = true;
        lastByteLogAt = now;
        onLog?.('info', `응답 수신 시작 (${stdout.length} bytes)`);
      } else if (now - lastByteLogAt > 4000) {
        lastByteLogAt = now;
        onLog?.('info', `응답 스트리밍 중... (${stdout.length} bytes)`);
      }
    });
    proc.stderr?.on('data', (chunk) => {
      const s = stripAnsi(String(chunk));
      stderr += s;
      const cleanLine = s
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('WARNING: This thread is configured'))
        .slice(-1)[0];
      const now = Date.now();
      if (cleanLine && now - lastErrLogAt > 1500) {
        lastErrLogAt = now;
        const isWarn = /reconnect|capacity|retry|warn|rate|limit|429|error/i.test(cleanLine);
        onLog?.(isWarn ? 'warn' : 'info', `CLI: ${cleanLine.slice(0, 220)}`);
      }
    });

    proc.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') {
        finish(-1, true);
      } else {
        stderr += `\n${err.message}`;
        finish(-1, false);
      }
    });

    proc.on('close', (code) => finish(code, false));

    if (stdinText !== null && proc.stdin) {
      proc.stdin.write(stdinText);
      proc.stdin.end();
    } else if (proc.stdin) {
      proc.stdin.end();
    }
  });
}

export async function getAgyLoginStatus(): Promise<AgyStatusInfo> {
  const res = await runCliProcess(AGY_CMD, ['login', '--status'], getAgyEnv(), null, 15000);
  if (res.notInstalled) {
    return {
      installed: false,
      loggedIn: false,
      message: '서버에 Antigravity CLI (agy)가 설치되어 있지 않습니다.',
    };
  }
  const combined = stripAnsi(`${res.stdout}\n${res.stderr}`).trim();
  const loggedIn = res.code === 0 && !/not\s+(logged|signed)\s+in/i.test(combined);
  return {
    installed: true,
    loggedIn,
    message: combined || (loggedIn ? '로그인됨' : '로그인 필요'),
  };
}

export function getAgyLoginSession(): AgyLoginSession | null {
  return activeAgyLoginSession;
}

export async function startAgyLogin(): Promise<{ session: AgyLoginSession }> {
  if (activeAgyLoginProc) {
    try {
      activeAgyLoginProc.kill('SIGKILL');
    } catch {}
    activeAgyLoginProc = null;
  }

  const session: AgyLoginSession = {
    id: uuidv4(),
    status: 'starting',
    loginUrl: null,
    rawOutput: '',
    error: null,
  };
  activeAgyLoginSession = session;

  const proc = spawn(AGY_CMD, ['login', '--no-browser'], {
    env: getAgyEnv(),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  activeAgyLoginProc = proc;

  let notifyReady: (() => void) | null = null;
  const readyPromise = new Promise<void>((resolve) => {
    const timer = setTimeout(() => resolve(), 15000);
    notifyReady = () => {
      clearTimeout(timer);
      resolve();
    };
  });

  const handleChunk = (chunk: Buffer | string) => {
    const clean = stripAnsi(String(chunk));
    session.rawOutput = (session.rawOutput + clean).slice(-4000);
    const urlMatch = session.rawOutput.match(/https?:\/\/[^\s"'<>]+/);
    if (urlMatch && !session.loginUrl) {
      session.loginUrl = urlMatch[0];
      session.status = 'pending';
      notifyReady?.();
      notifyReady = null;
    }
  };

  proc.stdout?.on('data', handleChunk);
  proc.stderr?.on('data', handleChunk);

  proc.on('error', (err: NodeJS.ErrnoException) => {
    session.status = 'error';
    session.error =
      err.code === 'ENOENT'
        ? '서버에 agy CLI가 설치되어 있지 않습니다.'
        : err.message;
    activeAgyLoginProc = null;
    notifyReady?.();
    notifyReady = null;
  });

  proc.on('close', (code) => {
    if (code === 0) {
      session.status = 'success';
    } else if (session.status !== 'error') {
      session.status = 'error';
      session.error = session.rawOutput.trim() || `종료 코드 ${code}`;
    }
    if (activeAgyLoginProc === proc) {
      activeAgyLoginProc = null;
    }
    notifyReady?.();
    notifyReady = null;
  });

  await readyPromise;
  if (session.status === 'starting' && session.rawOutput.trim()) {
    session.status = 'pending';
  }
  return { session };
}

export async function submitAgyLoginCode(code: string): Promise<{
  ok: boolean;
  agyStatus: AgyStatusInfo;
  message: string;
}> {
  const cleanCode = code.trim();
  if (!cleanCode) {
    throw new Error('인증 코드(또는 리디렉션 URL)를 입력해주세요.');
  }
  const proc = activeAgyLoginProc;
  if (!proc || !proc.stdin || proc.stdin.destroyed) {
    throw new Error('진행 중인 AGY 로그인 세션이 없습니다. 먼저 [AGY 로그인 시작]을 눌러주세요.');
  }

  proc.stdin.write(`${cleanCode}\n`);

  const exited = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 15000);
    proc.once('close', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

  const agyStatus = await getAgyLoginStatus();
  const ok = agyStatus.loggedIn;
  if (ok && activeAgyLoginSession) {
    activeAgyLoginSession.status = 'success';
    activeAgyLoginSession.error = null;
  }
  return {
    ok,
    agyStatus,
    message: ok
      ? 'Antigravity CLI 로그인이 완료되었습니다.'
      : exited
        ? agyStatus.message || '로그인 확인에 실패했습니다.'
        : '인증 응답을 기다리는 중입니다. 잠시 후 상태를 새로고침하세요.',
  };
}

export async function logoutAgy(): Promise<AgyStatusInfo> {
  if (activeAgyLoginProc) {
    try {
      activeAgyLoginProc.kill('SIGKILL');
    } catch {}
    activeAgyLoginProc = null;
  }
  activeAgyLoginSession = null;
  await runCliProcess(AGY_CMD, ['logout'], getAgyEnv(), null, 15000);
  return getAgyLoginStatus();
}

export interface ModelOption {
  id: string;
  label: string;
}

const AGY_PRESET_MODELS: ModelOption[] = [
  { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)' },
  { id: 'gemini-4-carbon-high', label: 'Gemini Carbon (High)' },
  { id: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
  { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
  { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
  { id: 'gemini-helium-high', label: 'Gemini Helium (High)' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini Hydrogen (High)' },
];

const CODEX_PRESET_MODELS: ModelOption[] = [
  { id: 'gpt-6.2-sol', label: 'gpt-6.2-sol (최신 Sol)' },
  { id: 'gpt-5.4', label: 'gpt-5.4' },
  { id: 'gpt-5.3-codex', label: 'gpt-5.3-codex' },
  { id: 'o4-mini', label: 'o4-mini' },
  { id: 'o3', label: 'o3' },
];

const OPENAI_COMPAT_PRESET_MODELS: ModelOption[] = [
  { id: 'gpt-4.1', label: 'gpt-4.1' },
  { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
  { id: 'gpt-4o', label: 'gpt-4o' },
  { id: 'o4-mini', label: 'o4-mini' },
  { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro' },
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash' },
  { id: 'claude-sonnet-4-5', label: 'claude-sonnet-4-5' },
];

export async function listAgyModels(): Promise<ModelOption[]> {
  const res = await runCliProcess(AGY_CMD, ['models'], getAgyEnv(), null, 20000);
  if (res.notInstalled || res.code !== 0) return AGY_PRESET_MODELS;
  const parsed: ModelOption[] = [];
  for (const rawLine of stripAnsi(res.stdout).split('\n')) {
    const line = rawLine.trim();
    if (
      !line ||
      /^[-=]+$/.test(line) ||
      /^fetching available models/i.test(line)
    ) {
      continue;
    }
    const parts = line.split('\t');
    const id = (parts[0] || '').trim();
    const label = (parts[1] || id).trim();
    if (id && !id.includes(' ')) {
      parsed.push({ id, label });
    }
  }
  return parsed.length > 0 ? parsed : AGY_PRESET_MODELS;
}

export async function listModelsForProvider(providerId: string): Promise<ModelOption[]> {
  const row = getProviderRow(providerId);
  if (!row) return OPENAI_COMPAT_PRESET_MODELS;
  if (row.kind === 'agy') return listAgyModels();
  if (row.kind === 'codex') return CODEX_PRESET_MODELS;

  // openai_compat: attempt live GET /models merged with presets
  const baseUrl = (row.base_url || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const apiKey = (row.api_key || '').trim() || getEffectiveOpenAiApiKey();
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        data?: Array<{ id?: string }>;
      };
      const liveIds = (data.data || [])
        .map((m) => String(m.id || '').trim())
        .filter(Boolean)
        .sort();
      if (liveIds.length > 0) {
        const seen = new Set<string>();
        const out: ModelOption[] = [];
        for (const id of liveIds.slice(0, 120)) {
          if (seen.has(id)) continue;
          seen.add(id);
          out.push({ id, label: id });
        }
        return out;
      }
    }
  } catch {
    // fallback to built-in presets
  }
  return OPENAI_COMPAT_PRESET_MODELS;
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
        message?: string;
      };
      if (ev.type === 'item.completed' && ev.item?.type === 'agent_message' && ev.item.text) {
        lastAgentText = ev.item.text;
      }
    } catch {
      // ignore non-JSON lines
    }
  }
  return lastAgentText || stripAnsi(stdout).trim();
}

function parseAgyJsonOutput(stdout: string): string {
  const trimmed = stripAnsi(stdout).trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (typeof parsed.response === 'string') return parsed.response;
    if (typeof parsed.result === 'string') return parsed.result;
    if (typeof parsed.text === 'string') return parsed.text;
    if (typeof parsed.output === 'string') return parsed.output;
    if (typeof parsed.content === 'string') return parsed.content;
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const text = (raw || '').trim();
  if (!text) return null;

  try {
    const direct = JSON.parse(text);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {}

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    try {
      const parsed = JSON.parse(fenced[1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {}
  }

  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(text.slice(firstBrace, lastBrace + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {}
  }

  return null;
}

export async function callProviderLlm(params: {
  providerId: string;
  modelOverride?: string;
  effortOverride?: string;
  timeoutMs?: number;
  temperature?: number;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
  onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void;
}): Promise<string> {
  const row = getProviderRow(params.providerId) || getProviderRow('codex-default');
  if (!row) {
    throw new Error(`LLM 프로바이더를 찾을 수 없습니다: ${params.providerId}`);
  }

  const startedAt = Date.now();
  const timeoutMs = params.timeoutMs && params.timeoutMs > 0 ? params.timeoutMs : 0;
  const printTimeoutArg =
    timeoutMs > 0 ? `${Math.max(20, Math.floor((timeoutMs - 10000) / 1000))}s` : '0s';
  const model = (params.modelOverride || row.default_model || '').trim();
  const effort = ['low', 'medium', 'high'].includes(String(params.effortOverride || row.effort))
    ? String(params.effortOverride || row.effort)
    : 'medium';
  const combinedPrompt = [params.systemPrompt.trim(), '', params.userPrompt.trim()]
    .filter(Boolean)
    .join('\n');

  if (row.kind === 'openai_compat') {
    const baseUrl = (row.base_url || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
    const apiKey = (row.api_key || '').trim() || getEffectiveOpenAiApiKey();
    const useModel = model || 'gpt-4.1-mini';
    params.onLog?.('info', `API 호출 시작: ${useModel} -> ${baseUrl}`);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    let res: globalThis.Response;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal: params.signal,
        body: JSON.stringify({
          model: useModel,
          messages: [
            { role: 'system', content: params.systemPrompt },
            { role: 'user', content: params.userPrompt },
          ],
          temperature: params.temperature ?? 0.7,
        }),
      });
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      params.onLog?.('error', `API 네트워크 오류: ${msg}`);
      throw fetchErr;
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    const data = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      const errText = `OpenAI 호환 API 오류 (${res.status}): ${data.error?.message || res.statusText}`;
      params.onLog?.('error', `${errText} (${elapsedSec}s)`);
      throw new Error(errText);
    }
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      params.onLog?.('error', `API 응답 본문 비어 있음 (${elapsedSec}s)`);
      throw new Error('OpenAI 호환 API 응답 본문이 비어 있습니다.');
    }
    params.onLog?.('info', `API 응답 완료: HTTP ${res.status} · ${elapsedSec}s · ${content.length}자`);
    return content;
  }

  if (row.kind === 'agy') {
    const modelHasEffortSuffix = Boolean(
      model && /(?:^|[-_])(minimal|low|medium|high|max|xhigh)$/i.test(model)
    );
    const passEffort = Boolean(effort && !modelHasEffortSuffix);
    params.onLog?.(
      'info',
      `AGY CLI 호출 시작 (model=${model || 'CLI기본'}, effort=${passEffort ? effort : '모델내장'})`
    );
    const baseArgs = [
      '-p',
      combinedPrompt,
      '--output-format',
      'json',
      '--disable-slash-commands',
      '--no-server',
      '--print-timeout',
      printTimeoutArg,
    ];
    if (model) {
      baseArgs.push('--model', model);
    }
    const args = passEffort ? [...baseArgs, '--effort', effort] : baseArgs;

    let res = await runCliProcess(
      AGY_CMD,
      args,
      getAgyEnv(),
      null,
      timeoutMs,
      params.signal,
      params.onLog
    );

    if (
      passEffort &&
      res.code !== 0 &&
      !res.aborted &&
      !res.notInstalled &&
      /conflicts with --effort|invalid model selection/i.test(
        stripAnsi(`${res.stderr}\n${res.stdout}`)
      )
    ) {
      params.onLog?.('warn', '--effort 충돌 감지, --effort 옵션 제외 후 재시도');
      res = await runCliProcess(
        AGY_CMD,
        baseArgs,
        getAgyEnv(),
        null,
        timeoutMs,
        params.signal,
        params.onLog
      );
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    if (res.aborted) throw new Error('사용자에 의해 실행이 중단되었습니다.');
    if (res.notInstalled) {
      params.onLog?.('error', 'AGY CLI 미설치');
      throw new Error('서버에 Antigravity CLI (agy)가 설치되어 있지 않습니다.');
    }
    if (res.code !== 0) {
      const msg = stripAnsi(`${res.stderr}\n${res.stdout}`).trim();
      params.onLog?.('error', `AGY 실패 (exit ${res.code}, ${elapsedSec}s): ${msg.slice(0, 240)}`);
      throw new Error(`AGY 실행 오류: ${msg || `exit ${res.code}`}`);
    }
    const out = parseAgyJsonOutput(res.stdout);
    params.onLog?.('info', `AGY 완료 (${elapsedSec}s, ${out.length}자)`);
    return out;
  }

  // Default: codex CLI
  const codexModel = model || 'gpt-6.2-sol';
  params.onLog?.('info', `Codex CLI 호출 시작 (model=${codexModel}, effort=${effort})`);
  const args = [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--config',
    'approval_policy="never"',
    '--config',
    `model="${codexModel}"`,
    '--config',
    `model_reasoning_effort="${effort}"`,
    '-',
  ];
  const res = await runCliProcess(
    CODEX_CMD,
    args,
    { ...process.env, CODEX_HOME: CODEX_HOME_DIR },
    combinedPrompt,
    timeoutMs,
    params.signal,
    params.onLog
  );
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (res.aborted) throw new Error('사용자에 의해 실행이 중단되었습니다.');
  if (res.notInstalled) {
    params.onLog?.('error', 'Codex CLI 미설치');
    throw new Error('서버에 @openai/codex CLI가 설치되어 있지 않습니다.');
  }
  if (res.code !== 0) {
    const msg = stripAnsi(`${res.stderr}\n${res.stdout}`).trim();
    params.onLog?.('error', `Codex 실패 (exit ${res.code}, ${elapsedSec}s): ${msg.slice(0, 240)}`);
    throw new Error(`Codex 실행 오류: ${msg || `exit ${res.code}`}`);
  }
  const out = parseCodexJsonl(res.stdout);
  params.onLog?.('info', `Codex 완료 (${elapsedSec}s, ${out.length}자)`);
  return out;
}

export async function testProviderConnection(providerId: string): Promise<{
  ok: boolean;
  elapsedMs: number;
  reply?: string;
  error?: string;
}> {
  const start = Date.now();
  try {
    const reply = await callProviderLlm({
      providerId,
      timeoutMs: 35000,
      systemPrompt: 'You are a connectivity test. Reply with exactly: OK',
      userPrompt: 'Ping',
      signal: AbortSignal.timeout(30000),
    });
    return {
      ok: true,
      elapsedMs: Date.now() - start,
      reply: reply.trim().slice(0, 120),
    };
  } catch (err) {
    return {
      ok: false,
      elapsedMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

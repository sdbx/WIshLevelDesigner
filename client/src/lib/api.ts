import type {
  AiSettings,
  AiToolLog,
  AuthUser,
  BrowserLoginSession,
  CodexStatusInfo,
  DeviceAuthSession,
  HistorySnapshotItem,
  InviteCodeInfo,
} from '../types/workspace';

const TOKEN_STORAGE_KEY = 'wishwalk_jwt_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `요청 실패 (${res.status})`);
  }
  return data as T;
}

export async function loginUser(username: string, password: string): Promise<{ user: AuthUser; token: string }> {
  const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(res.token);
  return res;
}

export async function registerWithInvite(params: {
  username: string;
  password: string;
  displayName: string;
  inviteCode: string;
}): Promise<{ user: AuthUser; token: string }> {
  const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setStoredToken(res.token);
  return res;
}

export async function logoutUser(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  setStoredToken(null);
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser; token: string | null } | null> {
  try {
    return await apiFetch<{ user: AuthUser; token: string | null }>('/api/auth/me');
  } catch {
    return null;
  }
}

export async function fetchInvites(): Promise<InviteCodeInfo[]> {
  const res = await apiFetch<{ invites: InviteCodeInfo[] }>('/api/invites');
  return res.invites;
}

export async function createInviteCode(code?: string, maxUses = 20): Promise<InviteCodeInfo> {
  const res = await apiFetch<{ invite: InviteCodeInfo }>('/api/invites', {
    method: 'POST',
    body: JSON.stringify({ code, maxUses }),
  });
  return res.invite;
}

export async function uploadImageFile(file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch<{ url: string }>('/api/uploads', {
    method: 'POST',
    body: form,
  });
  return res.url;
}

// History & Rollback APIs
export async function fetchWorkspaceHistory(): Promise<HistorySnapshotItem[]> {
  const res = await apiFetch<{ history: HistorySnapshotItem[] }>('/api/history');
  return res.history;
}

export async function createWorkspaceCheckpoint(summary: string): Promise<HistorySnapshotItem> {
  return apiFetch<HistorySnapshotItem>('/api/history/checkpoint', {
    method: 'POST',
    body: JSON.stringify({ summary }),
  });
}

export async function rollbackWorkspaceHistory(id: string): Promise<{
  ok: boolean;
  restoredId: string;
  restoredSummary: string;
  preBackupId: string;
}> {
  return apiFetch(`/api/history/${encodeURIComponent(id)}/rollback`, {
    method: 'POST',
  });
}

// AI & Codex APIs
export async function fetchAiSettings(): Promise<{
  settings: AiSettings;
  codexStatus: CodexStatusInfo;
}> {
  return apiFetch('/api/ai/settings');
}

export async function saveAiSettings(patch: {
  model?: string;
  reasoningEffort?: 'low' | 'medium' | 'high';
  authMode?: 'codex' | 'apikey';
  openaiApiKey?: string;
}): Promise<{ settings: AiSettings; codexStatus: CodexStatusInfo }> {
  return apiFetch('/api/ai/settings', {
    method: 'POST',
    body: JSON.stringify(patch),
  });
}

export async function startCodexDeviceLoginApi(): Promise<{ session: DeviceAuthSession }> {
  return apiFetch('/api/ai/codex/device-login', { method: 'POST' });
}

export async function pollCodexDeviceLoginApi(): Promise<{
  session: DeviceAuthSession | null;
  codexStatus: CodexStatusInfo;
}> {
  return apiFetch('/api/ai/codex/device-login/status');
}

export async function logoutCodexApi(): Promise<{ codexStatus: CodexStatusInfo }> {
  return apiFetch('/api/ai/codex/logout', { method: 'POST' });
}

export async function startCodexBrowserLoginApi(): Promise<{ session: BrowserLoginSession }> {
  return apiFetch('/api/ai/codex/browser-login', { method: 'POST' });
}

export async function submitCodexCallbackUrlApi(callbackUrl: string): Promise<{
  ok: boolean;
  codexStatus: CodexStatusInfo;
  message: string;
}> {
  return apiFetch('/api/ai/codex/browser-login/callback', {
    method: 'POST',
    body: JSON.stringify({ callbackUrl }),
  });
}

export async function runAiChatApi(
  params: {
    prompt: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    pageContext?: Record<string, unknown> | null;
    allowDbWrite: boolean;
    allowWebSearch: boolean;
  },
  signal?: AbortSignal
): Promise<{
  text: string;
  toolLogs: AiToolLog[];
  backupSnapshotId: string | null;
}> {
  return apiFetch('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify(params),
    signal,
  });
}

export async function startSharedAiChatJobApi(params: {
  chatId: string;
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  pageContext?: Record<string, unknown> | null;
  allowDbWrite: boolean;
  allowWebSearch: boolean;
}): Promise<{ ok: boolean; chatId: string }> {
  return apiFetch('/api/ai/chat/start', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function stopSharedAiChatJobApi(
  chatId: string
): Promise<{ ok: boolean; stopped: boolean }> {
  return apiFetch('/api/ai/chat/stop', {
    method: 'POST',
    body: JSON.stringify({ chatId }),
  });
}

export async function runAiPipelineNodeApi(
  params: {
    prompt: string;
    upstreamInputs: Array<{ label: string; content: string }>;
    pageContext?: Record<string, unknown> | null;
    allowDbWrite: boolean;
    allowWebSearch: boolean;
    outputMode: 'text' | 'image';
  },
  signal?: AbortSignal
): Promise<{
  text: string;
  imageUrl?: string;
  toolLogs: AiToolLog[];
  backupSnapshotId: string | null;
}> {
  return apiFetch('/api/ai/pipeline/run-node', {
    method: 'POST',
    body: JSON.stringify(params),
    signal,
  });
}

export async function startAiPipelineJobApi(params: {
  containerType: 'levelmap' | 'pipeline';
  containerId: string;
  mode: 'only-this' | 'up-to-here' | 'all';
  targetNodeId?: string;
}): Promise<{ ok: boolean; runKey: string; order: string[] }> {
  return apiFetch('/api/ai/pipeline/start', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function stopAiPipelineJobApi(params: {
  containerType: 'levelmap' | 'pipeline';
  containerId: string;
}): Promise<{ ok: boolean; stopped: boolean }> {
  return apiFetch('/api/ai/pipeline/stop', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

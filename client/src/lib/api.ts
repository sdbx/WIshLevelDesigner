import type { AuthUser, InviteCodeInfo } from '../types/workspace';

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

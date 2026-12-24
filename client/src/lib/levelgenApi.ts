import { getStoredToken } from './api';
import type {
  AgyLoginSession,
  AgyStatusInfo,
  CandidateComment,
  CandidateRecord,
  CriticPayload,
  DefaultPrompts,
  EvolutionResult,
  GenerationLogEntry,
  GenerationRecord,
  LlmProviderRecord,
  ModelOption,
  ProviderKind,
  ProviderSlot,
  SessionRecord,
} from '../types/levelgen';

async function lgFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `요청 실패 (${res.status})`);
  }
  return data;
}

export const fetchLevelGenDefaults = () =>
  lgFetch<DefaultPrompts>('/api/levelgen/defaults');

export const fetchProviders = async () =>
  (await lgFetch<{ providers: LlmProviderRecord[] }>('/api/levelgen/providers')).providers;

export const saveProvider = async (input: {
  id?: string;
  name: string;
  kind: ProviderKind;
  baseUrl?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  defaultModel?: string;
  effort?: string;
}) =>
  (
    await lgFetch<{ provider: LlmProviderRecord }>('/api/levelgen/providers', {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).provider;

export const deleteProviderApi = (id: string) =>
  lgFetch<{ deleted: boolean }>(`/api/levelgen/providers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const testProviderApi = (id: string) =>
  lgFetch<{ ok: boolean; elapsedMs: number; reply?: string; error?: string }>(
    `/api/levelgen/providers/${encodeURIComponent(id)}/test`,
    { method: 'POST' }
  );

export const fetchAgyStatus = () =>
  lgFetch<{ agyStatus: AgyStatusInfo; session: AgyLoginSession | null }>(
    '/api/levelgen/agy/status'
  );

export const startAgyLoginApi = () =>
  lgFetch<{ session: AgyLoginSession }>('/api/levelgen/agy/login', { method: 'POST' });

export const submitAgyLoginCodeApi = (code: string) =>
  lgFetch<{ ok: boolean; agyStatus: AgyStatusInfo; message: string }>(
    '/api/levelgen/agy/login/code',
    { method: 'POST', body: JSON.stringify({ code }) }
  );

export const logoutAgyApi = () =>
  lgFetch<{ agyStatus: AgyStatusInfo }>('/api/levelgen/agy/logout', { method: 'POST' });

export const fetchAgyModelsApi = async () =>
  (await lgFetch<{ models: ModelOption[] }>('/api/levelgen/agy/models')).models;

export const fetchProviderModelsApi = async (providerId: string) =>
  (
    await lgFetch<{ models: ModelOption[] }>(
      `/api/levelgen/providers/${encodeURIComponent(providerId)}/models`
    )
  ).models;

export const fetchSessions = async () =>
  (await lgFetch<{ sessions: SessionRecord[] }>('/api/levelgen/sessions')).sessions;

export const deleteSessionApi = (id: string) =>
  lgFetch<{ deleted: boolean }>(`/api/levelgen/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const fetchGenerations = async (sessionId?: string) =>
  (
    await lgFetch<{ generations: GenerationRecord[] }>(
      sessionId
        ? `/api/levelgen/generations?sessionId=${encodeURIComponent(sessionId)}`
        : '/api/levelgen/generations'
    )
  ).generations;

export const startGenerationApi = async (params: {
  sessionId?: string;
  sessionName?: string;
  mode?: 'fresh' | 'refine';
  roundNote?: string;
  targetCount: number;
  concurrency: number;
  designerPrompt: string;
  solverPrompt: string;
  criticPrompt: string;
  gmPrompt?: string;
  designerProviderId: string;
  designerModel?: string;
  solverProviderId: string;
  solverModel?: string;
  criticProviderId: string;
  criticModel?: string;
  evolverProviderId?: string;
  evolverModel?: string;
  gmProviderId?: string;
  gmModel?: string;
  designerPool?: ProviderSlot[];
  solverPool?: ProviderSlot[];
  criticPool?: ProviderSlot[];
  docIds?: string[];
  parentGenerationId?: string | null;
  evolutionNotes?: string;
}) =>
  await lgFetch<{ generation: GenerationRecord; session: SessionRecord }>(
    '/api/levelgen/generations',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );

export const stopGenerationApi = (id: string) =>
  lgFetch<{ stopped: boolean }>(`/api/levelgen/generations/${encodeURIComponent(id)}/stop`, {
    method: 'POST',
  });

export const resumeGenerationApi = (id: string) =>
  lgFetch<{ resumed: boolean; remainingCount: number; generation: GenerationRecord | null }>(
    `/api/levelgen/generations/${encodeURIComponent(id)}/resume`,
    { method: 'POST' }
  );

export const fetchGenerationLogs = async (id: string) =>
  (
    await lgFetch<{ logs: GenerationLogEntry[] }>(
      `/api/levelgen/generations/${encodeURIComponent(id)}/logs`
    )
  ).logs;

export const deleteGenerationApi = (id: string) =>
  lgFetch<{ deleted: boolean }>(`/api/levelgen/generations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const evolveGenerationApi = (
  id: string,
  body: {
    designerFeedback: string;
    solverFeedback: string;
    criticFeedback: string;
    evolverProviderId?: string;
    evolverModel?: string;
  }
) =>
  lgFetch<EvolutionResult>(`/api/levelgen/generations/${encodeURIComponent(id)}/evolve`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const fetchCandidates = async (generationId: string) =>
  (
    await lgFetch<{ candidates: CandidateRecord[] }>(
      `/api/levelgen/generations/${encodeURIComponent(generationId)}/candidates`
    )
  ).candidates;

export const updateCandidateApi = async (
  candidateId: string,
  patch: {
    decision?: 'accepted' | 'discarded';
    hallOfFame?: boolean;
    hallCategory?: string;
    humanSummary?: string;
    critic?: CriticPayload;
  }
) =>
  (
    await lgFetch<{ candidate: CandidateRecord }>(
      `/api/levelgen/candidates/${encodeURIComponent(candidateId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    )
  ).candidate;

export const addCandidateCommentApi = async (
  candidateId: string,
  body: { pane: 'problem' | 'solver' | 'critic'; quote: string; comment: string }
) =>
  (
    await lgFetch<{ comment: CandidateComment }>(
      `/api/levelgen/candidates/${encodeURIComponent(candidateId)}/comments`,
      { method: 'POST', body: JSON.stringify(body) }
    )
  ).comment;

export const deleteCandidateCommentApi = (commentId: string) =>
  lgFetch<{ deleted: boolean }>(`/api/levelgen/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
  });

export const exportCandidateApi = (
  candidateId: string,
  body: {
    selectedNewItems: string[];
    selectedNewAttributes: string[];
    selectedNewActions: string[];
  }
) =>
  lgFetch<{ ok: boolean; roomId: string; mapId: string; mapName: string }>(
    `/api/levelgen/candidates/${encodeURIComponent(candidateId)}/export`,
    { method: 'POST', body: JSON.stringify(body) }
  );

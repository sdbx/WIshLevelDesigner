import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  deleteProviderApi,
  fetchAgyModelsApi,
  fetchAgyStatus,
  logoutAgyApi,
  saveProvider,
  startAgyLoginApi,
  submitAgyLoginCodeApi,
  testProviderApi,
} from '../../lib/levelgenApi';
import type {
  AgyLoginSession,
  AgyStatusInfo,
  LlmProviderRecord,
  ProviderKind,
} from '../../types/levelgen';

interface ProviderSettingsModalProps {
  open: boolean;
  providers: LlmProviderRecord[];
  onClose: () => void;
  onProvidersChanged: () => void;
}

export const ProviderSettingsModal: React.FC<ProviderSettingsModalProps> = ({
  open,
  providers,
  onClose,
  onProvidersChanged,
}) => {
  const [agyStatus, setAgyStatus] = useState<AgyStatusInfo | null>(null);
  const [agySession, setAgySession] = useState<AgyLoginSession | null>(null);
  const [agyModels, setAgyModels] = useState<string[]>([]);
  const [agyCode, setAgyCode] = useState('');
  const [agyBusy, setAgyBusy] = useState(false);
  const [agyMsg, setAgyMsg] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ProviderKind>('openai_compat');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState('gpt-4.1-mini');
  const [effort, setEffort] = useState('medium');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [testResults, setTestResults] = useState<
    Record<string, { busy: boolean; ok?: boolean; elapsedMs?: number; text?: string }>
  >({});

  const handleTestProvider = async (id: string) => {
    setTestResults((prev) => ({ ...prev, [id]: { busy: true } }));
    try {
      const res = await testProviderApi(id);
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          busy: false,
          ok: res.ok,
          elapsedMs: res.elapsedMs,
          text: res.ok ? res.reply || 'OK' : res.error || '실패',
        },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          busy: false,
          ok: false,
          text: err instanceof Error ? err.message : '요청 실패',
        },
      }));
    }
  };

  const refreshAgy = async () => {
    try {
      const res = await fetchAgyStatus();
      setAgyStatus(res.agyStatus);
      setAgySession(res.session);
      if (res.agyStatus.loggedIn) {
        const models = await fetchAgyModelsApi().catch(() => []);
        setAgyModels(models);
      }
    } catch (err) {
      setAgyMsg(err instanceof Error ? err.message : 'AGY 상태 조회 실패');
    }
  };

  useEffect(() => {
    if (!open) return;
    void refreshAgy();
  }, [open]);

  useEffect(() => {
    if (!open || !agySession) return;
    if (
      agySession.loginUrl ||
      agySession.status === 'error' ||
      agySession.status === 'success'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshAgy();
    }, 1500);
    return () => clearInterval(timer);
  }, [open, agySession]);

  if (!open) return null;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setKind('openai_compat');
    setBaseUrl('https://api.openai.com/v1');
    setApiKey('');
    setDefaultModel('gpt-4.1-mini');
    setEffort('medium');
    setError('');
  };

  const startEdit = (p: LlmProviderRecord) => {
    setEditingId(p.id);
    setName(p.name);
    setKind(p.kind);
    setBaseUrl(p.baseUrl || '');
    setApiKey('');
    setDefaultModel(p.defaultModel || '');
    setEffort(p.effort || 'medium');
    setError('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('이름을 입력해주세요.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await saveProvider({
        id: editingId || undefined,
        name: name.trim(),
        kind,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        defaultModel: defaultModel.trim(),
        effort,
      });
      resetForm();
      onProvidersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장 실패');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('이 LLM 프로바이더를 삭제할까요?')) return;
    try {
      await deleteProviderApi(id);
      if (editingId === id) resetForm();
      onProvidersChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : '삭제 실패');
    }
  };

  const handleStartAgyLogin = async () => {
    setAgyBusy(true);
    setAgyMsg('');
    try {
      const res = await startAgyLoginApi();
      setAgySession(res.session);
      if (res.session.loginUrl) {
        setAgyMsg('아래 링크를 열어 로그인한 뒤 발급된 인증 코드(또는 URL)를 붙여넣으세요.');
      } else if (res.session.error) {
        setAgyMsg(res.session.error);
      } else {
        setAgyMsg('AGY 로그인 URL을 생성하는 중입니다... 잠시만 기다려주세요.');
      }
    } catch (err) {
      setAgyMsg(err instanceof Error ? err.message : 'AGY 로그인 시작 실패');
    } finally {
      setAgyBusy(false);
    }
  };

  const handleSubmitAgyCode = async () => {
    if (!agyCode.trim()) return;
    setAgyBusy(true);
    setAgyMsg('');
    try {
      const res = await submitAgyLoginCodeApi(agyCode.trim());
      setAgyStatus(res.agyStatus);
      setAgyMsg(res.message);
      if (res.ok) {
        setAgyCode('');
        const models = await fetchAgyModelsApi().catch(() => []);
        setAgyModels(models);
      }
    } catch (err) {
      setAgyMsg(err instanceof Error ? err.message : '인증 코드 처리 실패');
    } finally {
      setAgyBusy(false);
    }
  };

  const handleLogoutAgy = async () => {
    setAgyBusy(true);
    try {
      const res = await logoutAgyApi();
      setAgyStatus(res.agyStatus);
      setAgySession(null);
      setAgyModels([]);
      setAgyMsg('로그아웃되었습니다.');
    } finally {
      setAgyBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] bg-white rounded-2xl shadow-2xl border border-[#d0d7de] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e5e7eb] flex items-center justify-between bg-[#f8f9fa]">
          <div className="flex items-center gap-2 font-bold text-sm text-[#1f2328]">
            <Server className="w-4 h-4 text-indigo-600" />
            LLM 프로바이더 및 Antigravity CLI (agy) 설정
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#e5e7eb] text-[#57606a] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* AGY Login Panel */}
          <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-600" />
                <h3 className="text-xs font-bold text-indigo-950">Antigravity CLI (agy) 서버 로그인</h3>
                {agyStatus && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      agyStatus.loggedIn
                        ? 'bg-emerald-100 text-emerald-800'
                        : agyStatus.installed
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {agyStatus.loggedIn ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <XCircle className="w-3 h-3" />
                    )}
                    {agyStatus.loggedIn
                      ? '로그인됨'
                      : agyStatus.installed
                        ? '로그인 필요'
                        : '미설치'}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={refreshAgy}
                disabled={agyBusy}
                className="px-2 py-1 rounded border border-indigo-200 bg-white hover:bg-indigo-50 text-[11px] text-indigo-700 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                상태 새로고침
              </button>
            </div>

            {agyStatus?.message && (
              <p className="text-[11px] text-[#57606a] whitespace-pre-wrap break-all">
                {agyStatus.message}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={agyBusy}
                onClick={handleStartAgyLogin}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {agyBusy ? '로그인 URL 불러오는 중...' : 'AGY 로그인 시작 (--no-browser)'}
              </button>
              {agyStatus?.loggedIn && (
                <button
                  type="button"
                  disabled={agyBusy}
                  onClick={handleLogoutAgy}
                  className="px-3 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  로그아웃
                </button>
              )}
            </div>

            {agySession?.loginUrl && (
              <div className="p-3 rounded-lg bg-white border border-indigo-200 space-y-2">
                <a
                  href={agySession.loginUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1 break-all"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  {agySession.loginUrl}
                </a>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={agyCode}
                    onChange={(e) => setAgyCode(e.target.value)}
                    placeholder="브라우저에서 받은 인증 코드 또는 리디렉션 URL 붙여넣기"
                    className="flex-1 px-2.5 py-1.5 text-xs border border-[#d0d7de] rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={agyBusy || !agyCode.trim()}
                    onClick={handleSubmitAgyCode}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    코드 제출
                  </button>
                </div>
              </div>
            )}

            {agySession?.error && (
              <p className="text-[11px] font-medium text-rose-600 whitespace-pre-wrap break-all">
                {agySession.error}
              </p>
            )}

            {agySession &&
              !agySession.loginUrl &&
              (agySession.status === 'starting' || agySession.status === 'pending') && (
                <div className="p-2.5 rounded-lg bg-white border border-indigo-200 text-[11px] text-indigo-800 space-y-1.5">
                  <div>AGY 로그인 URL을 생성하는 중입니다... (잠시만 기다려주세요)</div>
                  {agySession.rawOutput && (
                    <pre className="text-[10px] text-[#1f2328] whitespace-pre-wrap break-all max-h-36 overflow-y-auto">
                      {agySession.rawOutput}
                    </pre>
                  )}
                </div>
              )}

            {agyModels.length > 0 && (
              <div className="text-[11px] text-[#57606a]">
                <span className="font-semibold text-[#1f2328]">사용 가능 AGY 모델: </span>
                <span className="font-mono">{agyModels.slice(0, 8).join(', ')}</span>
              </div>
            )}

            {agyMsg && <p className="text-[11px] font-medium text-indigo-800">{agyMsg}</p>}
          </section>

          {/* Provider List */}
          <section className="space-y-2">
            <h3 className="text-xs font-bold text-[#1f2328]">등록된 LLM 프로바이더 ({providers.length})</h3>
            <div className="space-y-1.5">
              {providers.map((p) => {
                const tr = testResults[p.id];
                return (
                <div
                  key={p.id}
                  className="px-3 py-2 rounded-lg border border-[#d0d7de] bg-[#fafbfc] space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-semibold text-[#1f2328]">
                        <span>{p.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700 text-[10px] font-mono">
                          {p.kind}
                        </span>
                        {p.builtIn && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px]">
                            기본
                          </span>
                        )}
                        {p.kind === 'openai_compat' && (
                          <span
                            className={`text-[10px] ${
                              p.hasApiKey ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {p.hasApiKey ? 'API Key 저장됨' : 'Key 미입력(공용 키 폴백)'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#656d76] truncate font-mono">
                        모델: {p.defaultModel || '(CLI 기본)'} · 추론: {p.effort}
                        {p.baseUrl ? ` · ${p.baseUrl}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={tr?.busy}
                        onClick={() => void handleTestProvider(p.id)}
                        className="px-2 py-1 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 text-[11px] font-semibold cursor-pointer"
                      >
                        {tr?.busy ? '테스트 중...' : '연결 테스트'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(p)}
                        className="px-2 py-1 rounded border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] text-[11px] cursor-pointer"
                      >
                        편집
                      </button>
                      {!p.builtIn && (
                        <button
                          type="button"
                          onClick={() => handleDelete(p.id)}
                          className="p-1 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"
                          title="삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {tr && !tr.busy && (
                    <div
                      className={`text-[10px] font-mono break-all ${
                        tr.ok ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {tr.ok
                        ? `✓ 연결 성공 (${((tr.elapsedMs || 0) / 1000).toFixed(1)}s): ${tr.text}`
                        : `✕ 연결 실패 (${((tr.elapsedMs || 0) / 1000).toFixed(1)}s): ${tr.text}`}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </section>

          {/* Add / Edit Provider Form */}
          <form
            onSubmit={handleSave}
            className="rounded-xl border border-[#d0d7de] p-4 space-y-3 bg-white"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-[#1f2328] flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-blue-600" />
                {editingId ? `프로바이더 수정 (${editingId})` : '새 LLM 프로바이더 추가'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] text-[#656d76] hover:underline cursor-pointer"
                >
                  새로 추가로 전환
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-[#57606a]">표시 이름</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="예: OpenRouter Claude / Azure / 로컬 Ollama"
                  className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-[#57606a]">종류</span>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ProviderKind)}
                  className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg bg-white"
                >
                  <option value="openai_compat">OpenAI 호환 API (OpenAI/Azure/OpenRouter/Ollama)</option>
                  <option value="codex">Codex CLI (구독)</option>
                  <option value="agy">Antigravity CLI (agy)</option>
                </select>
              </label>

              {kind === 'openai_compat' && (
                <>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium text-[#57606a]">Base URL</span>
                    <input
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1"
                      className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg font-mono"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-medium text-[#57606a]">
                      API Key {editingId ? '(비워두면 기존 키 유지)' : ''}
                    </span>
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="sk-..."
                      className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg font-mono"
                    />
                  </label>
                </>
              )}

              <label className="space-y-1">
                <span className="font-medium text-[#57606a]">기본 모델</span>
                <input
                  value={defaultModel}
                  onChange={(e) => setDefaultModel(e.target.value)}
                  placeholder={kind === 'agy' ? '비워두면 CLI 기본값' : 'gpt-4.1-mini'}
                  className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-[#57606a]">추론 강도 (effort)</span>
                <select
                  value={effort}
                  onChange={(e) => setEffort(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg bg-white"
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                </select>
              </label>
            </div>

            {error && <p className="text-xs text-rose-600">{error}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {saving ? '저장 중...' : editingId ? '수정 저장' : '프로바이더 추가'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

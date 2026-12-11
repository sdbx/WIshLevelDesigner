import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  fetchAiSettings,
  logoutCodexApi,
  pollCodexDeviceLoginApi,
  saveAiSettings,
  startCodexBrowserLoginApi,
  startCodexDeviceLoginApi,
  submitCodexCallbackUrlApi,
} from '../../lib/api';
import type {
  AiSettings,
  BrowserLoginSession,
  CodexStatusInfo,
  DeviceAuthSession,
} from '../../types/workspace';

export const AiSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [settings, setSettings] = useState<AiSettings>({
    model: 'gpt-6.2-sol',
    reasoningEffort: 'medium',
    authMode: 'codex',
    hasApiKey: false,
  });
  const [codexStatus, setCodexStatus] = useState<CodexStatusInfo | null>(null);
  const [deviceSession, setDeviceSession] = useState<DeviceAuthSession | null>(null);
  const [browserSession, setBrowserSession] = useState<BrowserLoginSession | null>(null);
  const [callbackUrlInput, setCallbackUrlInput] = useState('');
  const [submittingCallback, setSubmittingCallback] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const refresh = async () => {
    try {
      const res = await fetchAiSettings();
      setSettings(res.settings);
      setCodexStatus(res.codexStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : '설정을 불러오지 못했습니다.');
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!deviceSession || (deviceSession.status !== 'pending' && deviceSession.status !== 'starting')) {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const res = await pollCodexDeviceLoginApi();
        if (res.session) setDeviceSession(res.session);
        setCodexStatus(res.codexStatus);
        if (res.codexStatus.loggedIn || res.session?.status === 'success') {
          window.clearInterval(timer);
          setNotice('Codex 구독 계정 로그인이 완료되었습니다!');
        }
      } catch {}
    }, 2000);
    return () => window.clearInterval(timer);
  }, [deviceSession?.id, deviceSession?.status]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await saveAiSettings({
        model: settings.model,
        reasoningEffort: settings.reasoningEffort,
        authMode: settings.authMode,
        ...(apiKeyInput.trim() ? { openaiApiKey: apiKeyInput.trim() } : {}),
      });
      setSettings(res.settings);
      setCodexStatus(res.codexStatus);
      setApiKeyInput('');
      setNotice('AI 설정이 저장되었습니다.');
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장 실패');
    } finally {
      setSaving(false);
    }
  };

  const handleStartDeviceLogin = async () => {
    setError('');
    setNotice('');
    setBrowserSession(null);
    try {
      const res = await startCodexDeviceLoginApi();
      setDeviceSession(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Device Auth 시작 실패');
    }
  };

  const handleStartBrowserLogin = async () => {
    setError('');
    setNotice('');
    setDeviceSession(null);
    setCallbackUrlInput('');
    try {
      const res = await startCodexBrowserLoginApi();
      setBrowserSession(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : '웹 로그인 시작 실패');
    }
  };

  const handleSubmitCallback = async () => {
    if (!callbackUrlInput.trim()) return;
    setSubmittingCallback(true);
    setError('');
    setNotice('');
    try {
      const res = await submitCodexCallbackUrlApi(callbackUrlInput.trim());
      setCodexStatus(res.codexStatus);
      setNotice(res.message);
      if (res.ok) {
        setBrowserSession(null);
        setCallbackUrlInput('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '콜백 URL 처리 실패');
    } finally {
      setSubmittingCallback(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4">
      <div className="bg-white border border-[#d0d7de] rounded-xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm text-[#1f2328]">
            <Bot className="w-4 h-4 text-blue-600" />
            AI &amp; Codex 구독 연동 설정
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg">
              {notice}
            </div>
          )}

          {/* Auth Mode */}
          <div>
            <label className="block font-semibold text-[#1f2328] mb-1.5">인증 방식</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, authMode: 'codex' }))}
                className={`px-3 py-2 rounded-lg border text-left cursor-pointer ${
                  settings.authMode === 'codex'
                    ? 'bg-blue-50 border-blue-500 text-blue-800 font-semibold'
                    : 'bg-white border-[#d0d7de] text-[#57606a]'
                }`}
              >
                Codex 구독 로그인
                <div className="text-[10px] font-normal opacity-80 mt-0.5">
                  서버에 1회 로그인 후 공유 사용
                </div>
              </button>
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, authMode: 'apikey' }))}
                className={`px-3 py-2 rounded-lg border text-left cursor-pointer ${
                  settings.authMode === 'apikey'
                    ? 'bg-blue-50 border-blue-500 text-blue-800 font-semibold'
                    : 'bg-white border-[#d0d7de] text-[#57606a]'
                }`}
              >
                OpenAI API Key
                <div className="text-[10px] font-normal opacity-80 mt-0.5">
                  직접 API 키 입력
                </div>
              </button>
            </div>
          </div>

          {settings.authMode === 'codex' ? (
            <div className="p-3.5 rounded-lg border border-[#d0d7de] bg-[#f8f9fa] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#1f2328]">서버 Codex CLI 상태</span>
                <button
                  type="button"
                  onClick={refresh}
                  className="text-[11px] text-[#57606a] hover:text-[#1f2328] flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  새로고침
                </button>
              </div>

              {codexStatus && (
                <div
                  className={`p-2 rounded border text-[11px] flex items-center justify-between ${
                    codexStatus.loggedIn
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    {codexStatus.loggedIn && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    {codexStatus.message}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleStartBrowserLogin}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  웹 로그인 (콜백 URL 붙여넣기)
                </button>
                <button
                  type="button"
                  onClick={handleStartDeviceLogin}
                  className="px-2.5 py-1.5 bg-white hover:bg-[#eaeef2] border border-[#d0d7de] text-[#1f2328] font-medium rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  Device Auth
                </button>
                {codexStatus?.loggedIn && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await logoutCodexApi();
                      setCodexStatus(res.codexStatus);
                    }}
                    className="px-2.5 py-1.5 bg-white hover:bg-red-50 border border-[#d0d7de] text-red-600 rounded-lg flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    로그아웃
                  </button>
                )}
              </div>

              {browserSession && (
                <div className="p-3 bg-white border border-blue-200 rounded-lg space-y-2.5">
                  <div className="text-[11px] text-[#1f2328] font-medium">
                    1) 아래 로그인 링크를 열어 OpenAI 계정으로 로그인하세요.
                  </div>
                  {browserSession.loginUrl ? (
                    <a
                      href={browserSession.loginUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline break-all"
                    >
                      {browserSession.loginUrl}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <div className="text-[11px] text-[#8c959f]">
                      {browserSession.error || '로그인 URL 생성 중...'}
                    </div>
                  )}

                  <div className="text-[11px] text-[#1f2328] font-medium pt-1">
                    2) 로그인 후 브라우저가 <code className="px-1 bg-[#f6f8fa] rounded">localhost:1455/auth/callback?...</code> 로 이동해 연결 오류 화면이 뜨면, <strong>주소창의 전체 URL</strong>을 복사해 아래에 붙여넣으세요:
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={callbackUrlInput}
                      onChange={(e) => setCallbackUrlInput(e.target.value)}
                      placeholder="http://localhost:1455/auth/callback?code=...&state=..."
                      className="flex-1 px-2.5 py-1.5 border border-[#d0d7de] rounded-lg font-mono text-[11px] focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      disabled={submittingCallback || !callbackUrlInput.trim()}
                      onClick={handleSubmitCallback}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer shrink-0"
                    >
                      {submittingCallback ? '처리 중...' : '로그인 완료'}
                    </button>
                  </div>
                  {browserSession.error && (
                    <div className="text-[11px] text-red-600 whitespace-pre-wrap">{browserSession.error}</div>
                  )}
                </div>
              )}

              {deviceSession && (deviceSession.verificationUrl || deviceSession.userCode) && (
                <div className="p-3 bg-white border border-blue-200 rounded-lg space-y-2">
                  <div className="text-[11px] text-[#57606a]">
                    아래 링크를 열어 로그인하고 인증 코드를 입력하세요 (자동 완료 감지 중):
                  </div>
                  {deviceSession.verificationUrl && (
                    <a
                      href={deviceSession.verificationUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline break-all"
                    >
                      {deviceSession.verificationUrl}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  )}
                  {deviceSession.userCode && (
                    <div className="flex items-center gap-2">
                      <code className="px-2.5 py-1 bg-[#f6f8fa] border border-[#d0d7de] rounded font-mono text-sm font-bold tracking-wider">
                        {deviceSession.userCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(deviceSession.userCode!);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1500);
                        }}
                        className="px-2 py-1 border border-[#d0d7de] rounded hover:bg-[#f6f8fa] flex items-center gap-1 cursor-pointer"
                      >
                        {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        {copied ? '복사됨' : '코드 복사'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {deviceSession?.error && (
                <div className="text-[11px] text-red-600 whitespace-pre-wrap">{deviceSession.error}</div>
              )}
            </div>
          ) : null}

          {/* Always allow setting OpenAI API Key (used for gpt-image-1 image generation or API mode) */}
          <div>
            <label className="block font-semibold text-[#1f2328] mb-1">
              OpenAI API Key{' '}
              <span className="font-normal text-[#656d76]">
                ({settings.authMode === 'codex' ? '고화질 PNG 이미지 생성 gpt-image-1용' : '텍스트 + 이미지 생성용'})
              </span>{' '}
              {settings.hasApiKey && <span className="text-emerald-600">(등록됨)</span>}
            </label>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={settings.hasApiKey ? '변경할 경우에만 새 키 입력' : 'sk-... (미등록 시 SVG 도식으로 폴백)'}
              className="w-full px-3 py-1.5 border border-[#d0d7de] rounded-lg font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Model & Reasoning Effort */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#1f2328] mb-1">모델</label>
              <input
                type="text"
                value={settings.model}
                onChange={(e) => setSettings((s) => ({ ...s, model: e.target.value }))}
                placeholder="gpt-6.2-sol"
                className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg font-mono focus:outline-none focus:border-blue-500"
              />
              <p className="text-[10px] text-[#8c959f] mt-0.5">기본: gpt-6.2-sol (최신 Sol)</p>
            </div>
            <div>
              <label className="block font-semibold text-[#1f2328] mb-1">Reasoning Effort</label>
              <select
                value={settings.reasoningEffort}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    reasoningEffort: e.target.value as AiSettings['reasoningEffort'],
                  }))
                }
                className="w-full px-2.5 py-1.5 border border-[#d0d7de] rounded-lg bg-white"
              >
                <option value="low">low (빠름)</option>
                <option value="medium">medium (기본 권장)</option>
                <option value="high">high (깊은 추론)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#e5e7eb]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 border border-[#d0d7de] rounded-lg text-[#57606a] hover:bg-[#f6f8fa] cursor-pointer"
            >
              닫기
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
            >
              {saving ? '저장 중...' : '설정 저장'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

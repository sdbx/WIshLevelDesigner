import React, { useState } from 'react';
import { Compass, KeyRound, LogIn, UserPlus } from 'lucide-react';
import { loginUser, registerWithInvite } from '../lib/api';
import type { AuthUser } from '../types/workspace';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser, token: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await loginUser(username, password);
        onAuthenticated(res.user, res.token);
      } else {
        const res = await registerWithInvite({
          username,
          password,
          displayName: displayName || username,
          inviteCode,
        });
        onAuthenticated(res.user, res.token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '인증에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8fa] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#d0d7de] rounded-xl shadow-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[#1f2328]">WishWalk</h1>
            <p className="text-xs text-[#656d76]">실시간 협업 게임 레벨 디자인 기획 시스템</p>
          </div>
        </div>

        <div className="flex border-b border-[#e5e7eb] text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              mode === 'register'
                ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                : 'border-transparent text-[#656d76] hover:text-[#1f2328]'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            초대코드로 가입
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              mode === 'login'
                ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                : 'border-transparent text-[#656d76] hover:text-[#1f2328]'
            }`}
          >
            <LogIn className="w-4 h-4" />
            로그인
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#1f2328] mb-1">아이디</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="영문/숫자 2~32자"
              required
              className="w-full px-3 py-2 text-sm border border-[#d0d7de] rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-[#1f2328] mb-1">
                표시 닉네임
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="동시편집 커서에 표시될 이름 (예: 김기획)"
                className="w-full px-3 py-2 text-sm border border-[#d0d7de] rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#1f2328] mb-1">비밀번호</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="4자 이상"
              required
              className="w-full px-3 py-2 text-sm border border-[#d0d7de] rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-[#1f2328] mb-1 flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                팀 초대코드
              </label>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="초대코드를 입력하세요 (기본: WISHWALK-2026)"
                required
                className="w-full px-3 py-2 text-sm font-mono border border-[#d0d7de] rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {loading
              ? '처리 중...'
              : mode === 'register'
                ? '계정 생성하고 워크스페이스 입장'
                : '워크스페이스 로그인'}
          </button>
        </form>
      </div>
    </div>
  );
};

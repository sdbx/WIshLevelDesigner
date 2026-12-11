import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Plus, X } from 'lucide-react';
import { createInviteCode, fetchInvites } from '../lib/api';
import type { InviteCodeInfo } from '../types/workspace';

export const InviteModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [invites, setInvites] = useState<InviteCodeInfo[]>([]);
  const [customCode, setCustomCode] = useState('');
  const [maxUses, setMaxUses] = useState(20);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchInvites()
      .then(setInvites)
      .catch((err) => setError(err instanceof Error ? err.message : '불러오기 실패'));
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const created = await createInviteCode(customCode.trim() || undefined, maxUses);
      setInvites((prev) => [created, ...prev]);
      setCustomCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '생성 실패');
    }
  };

  const handleCopy = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
      <div className="bg-white border border-[#d0d7de] rounded-xl shadow-xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e5e7eb] flex items-center justify-between bg-[#f9fafb]">
          <div className="flex items-center gap-2 font-semibold text-sm text-[#1f2328]">
            <KeyRound className="w-4 h-4 text-amber-600" />
            팀 초대코드 관리
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
              {error}
            </div>
          )}

          <form onSubmit={handleCreate} className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-[11px] font-medium text-[#656d76] mb-1">
                코드 (비우면 자동 생성)
              </label>
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="예: TEAM-ALPHA"
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#d0d7de] rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="w-24">
              <label className="block text-[11px] font-medium text-[#656d76] mb-1">
                사용 한도
              </label>
              <input
                type="number"
                min={1}
                value={maxUses}
                onChange={(e) => setMaxUses(Number(e.target.value) || 1)}
                className="w-full px-2.5 py-1.5 text-xs border border-[#d0d7de] rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              발급
            </button>
          </form>

          <div className="border border-[#e5e7eb] rounded-lg divide-y divide-[#e5e7eb] max-h-64 overflow-y-auto">
            {invites.map((inv) => (
              <div key={inv.code} className="px-3 py-2 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono font-semibold text-[#1f2328]">{inv.code}</span>
                  <span className="ml-2 text-[11px] text-[#656d76]">
                    사용 {inv.used_count} / {inv.max_uses}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(inv.code)}
                  className="px-2 py-1 rounded border border-[#d0d7de] hover:bg-[#f6f8fa] text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  {copiedCode === inv.code ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      복사됨
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      복사
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

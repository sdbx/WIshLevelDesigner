import React, { useEffect, useState } from 'react';
import { History, Plus, RotateCcw, X } from 'lucide-react';
import {
  createWorkspaceCheckpoint,
  fetchWorkspaceHistory,
  rollbackWorkspaceHistory,
} from '../../lib/api';
import type { HistorySnapshotItem } from '../../types/workspace';

const SOURCE_LABELS: Record<string, { label: string; cls: string }> = {
  'user-edit': { label: '자동 저장', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  manual: { label: '체크포인트', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  'ai-chat': { label: 'AI 챗봇 백업', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  'ai-pipeline': { label: 'AI 파이프라인 백업', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  'pre-rollback': { label: '롤백 전 백업', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
};

export const HistoryModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [items, setItems] = useState<HistorySnapshotItem[]>([]);
  const [summary, setSummary] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const list = await fetchWorkspaceHistory();
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '히스토리 불러오기 실패');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreateCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await createWorkspaceCheckpoint(summary.trim() || '수동 체크포인트');
      setSummary('');
      setNotice('현재 상태가 체크포인트로 저장되었습니다.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장 실패');
    }
  };

  const handleRollback = async (item: HistorySnapshotItem) => {
    if (
      !window.confirm(
        `"${item.summary}" 시점(${new Date(item.created_at).toLocaleString()})으로 되돌릴까요?\n(되돌리기 직전 현재 상태도 자동 백업됩니다.)`
      )
    ) {
      return;
    }
    setBusyId(item.id);
    setError('');
    setNotice('');
    try {
      const res = await rollbackWorkspaceHistory(item.id);
      setNotice(`"${res.restoredSummary}" 시점으로 롤백되었습니다.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '롤백 실패');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4">
      <div className="bg-white border border-[#d0d7de] rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-5 py-3.5 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-sm text-[#1f2328]">
            <History className="w-4 h-4 text-blue-600" />
            워크스페이스 히스토리 &amp; 롤백
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-[#e5e7eb] bg-white space-y-2.5 shrink-0">
          <form onSubmit={handleCreateCheckpoint} className="flex items-center gap-2">
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="체크포인트 메모 (예: 던전 1층 밸런스 수정 전)"
              className="flex-1 px-3 py-1.5 text-xs border border-[#d0d7de] rounded-lg focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              체크포인트 저장
            </button>
          </form>

          {error && (
            <div className="p-2 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-2 text-xs bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg">
              {notice}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#eaeef2]">
          {loading ? (
            <div className="p-8 text-center text-xs text-[#8c959f]">히스토리 불러오는 중...</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#8c959f]">
              아직 저장된 히스토리가 없습니다. 편집하거나 체크포인트를 저장하면 기록됩니다.
            </div>
          ) : (
            items.map((item) => {
              const badge = SOURCE_LABELS[item.source] || {
                label: item.source,
                cls: 'bg-gray-100 text-gray-700 border-gray-200',
              };
              return (
                <div
                  key={item.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#f9fafb]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-xs font-semibold text-[#1f2328] truncate">
                        {item.summary}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#656d76] mt-0.5">
                      작성자: {item.actor} · {new Date(item.created_at).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleRollback(item)}
                    className="px-2.5 py-1 rounded-lg border border-[#d0d7de] bg-white hover:bg-amber-50 hover:border-amber-300 text-xs font-medium text-[#1f2328] flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                    {busyId === item.id ? '복원 중...' : '이 시점으로 롤백'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Box, CheckCircle2, Map as MapIcon, Sparkles, X, Zap } from 'lucide-react';
import { exportCandidateApi } from '../../lib/levelgenApi';
import type { CandidateRecord } from '../../types/levelgen';

interface ExportCandidateModalProps {
  candidate: CandidateRecord | null;
  onClose: () => void;
  onExported: (res: { roomId: string; mapId: string; mapName: string }) => void;
  onOpenMapFile: (mapId: string, name: string) => void;
}

export const ExportCandidateModal: React.FC<ExportCandidateModalProps> = ({
  candidate,
  onClose,
  onExported,
  onOpenMapFile,
}) => {
  const [selItems, setSelItems] = useState<string[]>([]);
  const [selAttrs, setSelAttrs] = useState<string[]>([]);
  const [selActions, setSelActions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ roomId: string; mapId: string; mapName: string } | null>(null);

  useEffect(() => {
    if (!candidate) return;
    const p = candidate.design.proposedNewDb;
    setSelItems((p?.items || []).map((i) => i.name).filter(Boolean));
    setSelAttrs((p?.attributes || []).map((a) => a.name).filter(Boolean));
    setSelActions((p?.actions || []).map((a) => a.name).filter(Boolean));
    setError('');
    setDone(null);
  }, [candidate]);

  if (!candidate) return null;

  const proposed = candidate.design.proposedNewDb || {};
  const toggle = (list: string[], setList: (v: string[]) => void, name: string) => {
    setList(list.includes(name) ? list.filter((x) => x !== name) : [...list, name]);
  };

  const handleExport = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await exportCandidateApi(candidate.id, {
        selectedNewItems: selItems,
        selectedNewAttributes: selAttrs,
        selectedNewActions: selActions,
      });
      setDone(res);
      onExported(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '내보내기 실패');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-[#d0d7de] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#e5e7eb] flex items-center justify-between bg-[#f8f9fa]">
          <div className="flex items-center gap-2 font-bold text-sm text-[#1f2328]">
            <MapIcon className="w-4 h-4 text-emerald-600" />
            실제 레벨디자인 파일로 제작
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#e5e7eb] text-[#57606a] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {done ? (
            <div className="py-4 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <div className="font-bold text-sm text-[#1f2328]">
                &ldquo;{done.mapName}&rdquo; 파일과 방 DB가 생성되었습니다!
              </div>
              <p className="text-[#57606a]">
                히스토리 백업도 함께 저장되어 언제든 롤백할 수 있습니다.
              </p>
              <div className="flex justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onOpenMapFile(done.mapId, done.mapName);
                    onClose();
                  }}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  생성된 레벨디자인 맵 열기
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] cursor-pointer"
                >
                  닫기
                </button>
              </div>
            </div>
          ) : (
            <>
              <div>
                <div className="font-bold text-sm text-[#1f2328]">{candidate.title}</div>
                <p className="text-[#57606a] mt-0.5">{candidate.concept}</p>
              </div>

              <div className="space-y-3 max-h-72 overflow-y-auto">
                <div className="p-3 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] space-y-1.5">
                  <div className="font-bold text-amber-700 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    함께 등록할 신규 속성 ({(proposed.attributes || []).length})
                  </div>
                  {(proposed.attributes || []).length === 0 ? (
                    <p className="text-[#8c959f]">제안된 신규 속성 없음</p>
                  ) : (
                    (proposed.attributes || []).map((a) => (
                      <label key={a.name} className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selAttrs.includes(a.name)}
                          onChange={() => toggle(selAttrs, setSelAttrs, a.name)}
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="text-[#1f2328]">{a.name}</strong> ({a.type || 'tag'}) —{' '}
                          <span className="text-[#57606a]">{a.description}</span>
                        </span>
                      </label>
                    ))
                  )}
                </div>

                <div className="p-3 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] space-y-1.5">
                  <div className="font-bold text-blue-700 flex items-center gap-1">
                    <Box className="w-3.5 h-3.5" />
                    함께 등록할 신규 아이템 ({(proposed.items || []).length})
                  </div>
                  {(proposed.items || []).length === 0 ? (
                    <p className="text-[#8c959f]">제안된 신규 아이템 없음</p>
                  ) : (
                    (proposed.items || []).map((it) => (
                      <label key={it.name} className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selItems.includes(it.name)}
                          onChange={() => toggle(selItems, setSelItems, it.name)}
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="text-[#1f2328]">{it.name}</strong> (가치 {it.value ?? 0}) —{' '}
                          <span className="text-[#57606a]">{it.description}</span>
                        </span>
                      </label>
                    ))
                  )}
                </div>

                <div className="p-3 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] space-y-1.5">
                  <div className="font-bold text-emerald-700 flex items-center gap-1">
                    <Zap className="w-3.5 h-3.5" />
                    함께 등록할 신규 행위 ({(proposed.actions || []).length})
                  </div>
                  {(proposed.actions || []).length === 0 ? (
                    <p className="text-[#8c959f]">제안된 신규 행위 없음</p>
                  ) : (
                    (proposed.actions || []).map((ac) => (
                      <label key={ac.name} className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selActions.includes(ac.name)}
                          onChange={() => toggle(selActions, setSelActions, ac.name)}
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="text-[#1f2328]">{ac.name}</strong> ({ac.category || '퍼즐'}) —{' '}
                          <span className="text-[#57606a]">{ac.description}</span>
                        </span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              {error && <p className="text-rose-600 font-medium">{error}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f3f4f6] cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleExport}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {busy ? '생성 중...' : '실제 방 & 레벨디자인 맵으로 제작'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

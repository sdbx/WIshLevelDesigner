import React from 'react';
import { ArrowUpRight, Link2 } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { BacklinkRef, EntityType } from '../../types/workspace';

interface BacklinksListProps {
  type: EntityType;
  id: string;
  onNavigate?: (ref: BacklinkRef) => void;
}

const SOURCE_LABELS: Record<BacklinkRef['sourceType'], string> = {
  room: '방',
  item: '아이템',
  action: '행위',
  attribute: '속성',
  idea: '아이디어',
  levelmap: '레벨맵',
};

export const BacklinksList: React.FC<BacklinksListProps> = ({ type, id, onNavigate }) => {
  const { getBacklinks } = useWorkspace();
  const refs = getBacklinks(type, id);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f2328]">
        <Link2 className="w-3.5 h-3.5 text-[#656d76]" />
        <span>역링크 (참조 중인 곳)</span>
        <span className="px-1.5 py-0.2 rounded-full bg-[#eaeef2] text-[10px] text-[#57606a]">
          {refs.length}
        </span>
      </div>

      {refs.length === 0 ? (
        <div className="text-[11px] text-[#8c959f] bg-[#f6f8fa] border border-[#e5e7eb] rounded-lg px-3 py-2">
          아직 다른 방, DB, 문서에서 참조되지 않았습니다.
        </div>
      ) : (
        <div className="space-y-1">
          {refs.map((ref, idx) => (
            <button
              key={`${ref.sourceType}:${ref.sourceId}:${idx}`}
              type="button"
              onClick={() => onNavigate?.(ref)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg border border-[#e5e7eb] bg-[#f9fafb] hover:bg-blue-50/60 hover:border-blue-200 flex items-center justify-between gap-2 transition-colors cursor-pointer group"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.2 rounded bg-white border border-[#d0d7de] text-[10px] font-medium text-[#57606a]">
                    {SOURCE_LABELS[ref.sourceType]}
                  </span>
                  <span className="text-xs font-medium text-[#1f2328] truncate">
                    {ref.sourceName}
                  </span>
                </div>
                <div className="text-[11px] text-[#656d76] truncate mt-0.5">{ref.context}</div>
              </div>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#8c959f] group-hover:text-blue-600 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

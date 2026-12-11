import React, { useState } from 'react';
import { Box, DoorOpen, Sparkles, Zap } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { resolveMentionToken } from '../../lib/mentions';
import type { EntityType } from '../../types/workspace';
import { EntityHoverPreview } from './EntityHoverPreview';

export const ENTITY_META: Record<
  EntityType,
  { label: string; bg: string; text: string; border: string }
> = {
  item: {
    label: '아이템',
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
  },
  attr: {
    label: '속성',
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    border: 'border-amber-200',
  },
  action: {
    label: '행위',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
  },
  room: {
    label: '방',
    bg: 'bg-purple-50',
    text: 'text-purple-700',
    border: 'border-purple-200',
  },
};

export function EntityIcon({ type, className = 'w-3 h-3' }: { type: EntityType; className?: string }) {
  if (type === 'item') return <Box className={className} />;
  if (type === 'attr') return <Sparkles className={className} />;
  if (type === 'action') return <Zap className={className} />;
  return <DoorOpen className={className} />;
}

interface MentionTextProps {
  text: string;
  className?: string;
  onSelectEntity?: (type: EntityType, id: string) => void;
}

const TOKEN_SPLIT_REGEX = /(\[\[[^\]]+\]\])/g;
const TOKEN_MATCH_REGEX = /^\[\[([^\]]+)\]\]$/;

export const MentionText: React.FC<MentionTextProps> = ({
  text,
  className = '',
  onSelectEntity,
}) => {
  const { items, attributes, actions, rooms, getEntityName } = useWorkspace();
  const [hoverInfo, setHoverInfo] = useState<{
    type: EntityType;
    id: string;
    rect: DOMRect;
  } | null>(null);

  if (!text) {
    return <span className={`text-[#8c959f] ${className}`}>—</span>;
  }

  const parts = text.split(TOKEN_SPLIT_REGEX);
  const lookup = { items, attributes, actions, rooms };

  return (
    <span className={`whitespace-pre-wrap break-words ${className}`}>
      {parts.map((part, idx) => {
        const m = part.match(TOKEN_MATCH_REGEX);
        if (!m) {
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        }
        const resolved = resolveMentionToken(m[1], lookup);
        if (!resolved) {
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        }
        const { type, id } = resolved;
        const meta = ENTITY_META[type];
        const name = getEntityName(type, id);

        return (
          <button
            key={`${idx}-${id}`}
            type="button"
            onMouseEnter={(e) =>
              setHoverInfo({
                type,
                id,
                rect: e.currentTarget.getBoundingClientRect(),
              })
            }
            onMouseLeave={() => setHoverInfo(null)}
            onClick={(e) => {
              e.stopPropagation();
              setHoverInfo(null);
              onSelectEntity?.(type, id);
            }}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded text-[11px] font-medium border ${meta.bg} ${meta.text} ${meta.border} hover:brightness-95 cursor-pointer align-baseline`}
          >
            <EntityIcon type={type} className="w-2.5 h-2.5 shrink-0" />
            <span>{name}</span>
          </button>
        );
      })}
      {hoverInfo && (
        <EntityHoverPreview
          type={hoverInfo.type}
          id={hoverInfo.id}
          anchorRect={hoverInfo.rect}
        />
      )}
    </span>
  );
};

import React from 'react';
import { createPortal } from 'react-dom';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { EntityType } from '../../types/workspace';
import { ENTITY_META, EntityIcon } from './MentionText';

interface EntityHoverPreviewProps {
  type: EntityType;
  id: string;
  anchorRect: DOMRect | null;
}

function stripMentionTokens(text: string): string {
  return text.replace(/\[\[(?:item|attr|action|room):([^\]]+)\]\]/g, '@$1').trim();
}

export const EntityHoverPreview: React.FC<EntityHoverPreviewProps> = ({
  type,
  id,
  anchorRect,
}) => {
  const { items, attributes, actions, rooms } = useWorkspace();

  if (!anchorRect) return null;

  const meta = ENTITY_META[type] || ENTITY_META.item;
  let title = id;
  let subtitle = '';
  let description = '';
  let thumbUrl: string | undefined;

  if (type === 'item') {
    const item = items.find((i) => i.id === id);
    if (!item) return null;
    title = item.name;
    subtitle = `가치 ${item.value}${item.attributes?.length ? ` · 속성 ${item.attributes.length}개` : ''}`;
    description = stripMentionTokens(item.description || '');
    thumbUrl = item.images?.[0];
  } else if (type === 'attr') {
    const attr = attributes.find((a) => a.id === id);
    if (!attr) return null;
    title = attr.name;
    subtitle = `타입: ${attr.type}`;
    description = stripMentionTokens(attr.description || '');
  } else if (type === 'action') {
    const act = actions.find((a) => a.id === id);
    if (!act) return null;
    title = act.name;
    subtitle = act.category ? `분류: ${act.category}` : '행위 DB';
    description = stripMentionTokens(act.description || '');
  } else if (type === 'room') {
    const room = rooms.find((r) => r.id === id);
    if (!room) return null;
    title = room.name;
    subtitle = `아이템 ${room.itemIds?.length || 0} · 해법 ${room.solutions?.length || 0} · 문 ${room.doors?.length || 0}`;
    description = stripMentionTokens(room.description || '');
    thumbUrl = room.images?.[0];
  }

  const cardWidth = 280;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(12, Math.min(vw - cardWidth - 12, anchorRect.left));
  const showAbove = anchorRect.bottom + 190 > vh && anchorRect.top > 200;
  const top = showAbove ? Math.max(12, anchorRect.top - 8) : Math.min(vh - 12, anchorRect.bottom + 8);

  const card = (
    <div
      style={{
        position: 'fixed',
        left,
        top,
        width: cardWidth,
        transform: showAbove ? 'translateY(-100%)' : undefined,
        zIndex: 90,
      }}
      className="pointer-events-none rounded-xl border border-[#d0d7de] bg-white/98 backdrop-blur-sm shadow-xl p-2.5 text-left"
    >
      <div className="flex items-start gap-2.5">
        {thumbUrl && (
          <img
            src={thumbUrl}
            alt={title}
            className="w-16 h-16 rounded-lg object-cover border border-[#e5e7eb] shrink-0 bg-[#f6f8fa]"
          />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${meta.bg} ${meta.text} ${meta.border}`}
            >
              <EntityIcon type={type} className="w-2.5 h-2.5" />
              {meta.label}
            </span>
          </div>
          <div className="mt-1 text-xs font-bold text-[#1f2328] truncate">{title}</div>
          {subtitle && <div className="text-[10px] text-[#656d76] mt-0.5">{subtitle}</div>}
        </div>
      </div>
      {description && (
        <p className="mt-2 text-[11px] leading-relaxed text-[#424a53] line-clamp-3 border-t border-[#f1f3f5] pt-1.5">
          {description}
        </p>
      )}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(card, document.body);
  }
  return card;
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { EntityType } from '../../types/workspace';
import { ENTITY_META, EntityIcon } from './MentionText';

interface MentionEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  minHeight?: string;
  className?: string;
  onSelectEntity?: (type: EntityType, id: string) => void;
  onPasteImage?: (file: File) => Promise<void> | void;
  onSubmitOnEnter?: () => void;
  compact?: boolean;
}

interface SlashCandidate {
  type: EntityType;
  id: string;
  name: string;
  subtitle?: string;
}

const TOKEN_SPLIT_REGEX = /(\[\[(?:item|attr|action|room):[^\]]+\]\])/g;
const TOKEN_MATCH_REGEX = /^\[\[(item|attr|action|room):([^\]]+)\]\]$/;

const CHIP_STYLE_CLASSES: Record<EntityType, string> = {
  item: 'bg-blue-50 text-blue-700 border-blue-200',
  attr: 'bg-amber-50 text-amber-700 border-amber-200',
  action: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  room: 'bg-purple-50 text-purple-700 border-purple-200',
};

const PREFIX_MAP: Array<{ prefix: string; type: EntityType }> = [
  { prefix: 'item', type: 'item' },
  { prefix: '아이템', type: 'item' },
  { prefix: 'action', type: 'action' },
  { prefix: '행위', type: 'action' },
  { prefix: '행동', type: 'action' },
  { prefix: 'attr', type: 'attr' },
  { prefix: '속성', type: 'attr' },
  { prefix: 'room', type: 'room' },
  { prefix: '방', type: 'room' },
];

export const MentionEditor: React.FC<MentionEditorProps> = ({
  value,
  onChange,
  placeholder = '내용을 입력하세요... (/ 를 입력해 아이템·속성·행위·방 연결)',
  minHeight = '84px',
  className = '',
  onSelectEntity,
  onPasteImage,
  onSubmitOnEnter,
  compact = false,
}) => {
  const {
    items,
    attributes,
    actions,
    rooms,
    getEntityName,
    upsertItem,
    upsertAttribute,
    upsertAction,
    createRoom,
  } = useWorkspace();

  const editorRef = useRef<HTMLDivElement | null>(null);
  const isComposingRef = useRef(false);
  const lastSerializedRef = useRef<string>(value || '');

  const [slashState, setSlashState] = useState<{
    open: boolean;
    rawQuery: string;
    top: number;
    left: number;
    openUpwards: boolean;
    textNode: Text;
    slashOffset: number;
    caretOffset: number;
  } | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const buildChipElement = useCallback(
    (type: EntityType, id: string): HTMLSpanElement => {
      const span = document.createElement('span');
      span.contentEditable = 'false';
      span.dataset.mentionType = type;
      span.dataset.mentionId = id;
      const meta = ENTITY_META[type];
      const name = getEntityName(type, id);
      span.className = `mention-chip ${CHIP_STYLE_CLASSES[type]}`;
      span.title = `${meta.label}: ${name} (클릭하여 보기)`;
      span.textContent = `${meta.label}: ${name}`;
      return span;
    },
    [getEntityName]
  );

  const renderValueToDom = useCallback(
    (raw: string) => {
      const el = editorRef.current;
      if (!el) return;
      el.innerHTML = '';
      if (!raw) return;

      const parts = raw.split(TOKEN_SPLIT_REGEX);
      for (const part of parts) {
        if (!part) continue;
        const m = part.match(TOKEN_MATCH_REGEX);
        if (m) {
          el.appendChild(buildChipElement(m[1] as EntityType, m[2]));
        } else {
          el.appendChild(document.createTextNode(part));
        }
      }
    },
    [buildChipElement]
  );

  const serializeDom = useCallback((): string => {
    const el = editorRef.current;
    if (!el) return '';
    let out = '';

    const walk = (node: Node, isRootChild: boolean) => {
      if (node.nodeType === Node.TEXT_NODE) {
        out += node.textContent || '';
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const elem = node as HTMLElement;

      if (elem.dataset.mentionType && elem.dataset.mentionId) {
        out += `[[${elem.dataset.mentionType}:${elem.dataset.mentionId}]]`;
        return;
      }

      if (elem.tagName === 'BR') {
        out += '\n';
        return;
      }

      const isBlock = elem.tagName === 'DIV' || elem.tagName === 'P';
      if (isBlock && isRootChild && out.length > 0 && !out.endsWith('\n')) {
        out += '\n';
      }

      for (const child of Array.from(elem.childNodes)) {
        walk(child, false);
      }
    };

    for (const child of Array.from(el.childNodes)) {
      walk(child, true);
    }

    // Remove trailing single newline inserted by contentEditable browsers when empty
    if (out === '\n') return '';
    return out;
  }, []);

  // Sync incoming value when changed externally
  useEffect(() => {
    const normalized = value || '';
    if (normalized !== lastSerializedRef.current) {
      lastSerializedRef.current = normalized;
      renderValueToDom(normalized);
    }
  }, [value, renderValueToDom]);

  // Initial render
  useEffect(() => {
    lastSerializedRef.current = value || '';
    renderValueToDom(value || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep chip labels updated in-place when DB names change without resetting caret
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const chips = el.querySelectorAll<HTMLElement>('[data-mention-type][data-mention-id]');
    chips.forEach((chip) => {
      const type = chip.dataset.mentionType as EntityType;
      const id = chip.dataset.mentionId as string;
      const meta = ENTITY_META[type];
      const name = getEntityName(type, id);
      const nextText = `${meta.label}: ${name}`;
      if (chip.textContent !== nextText) {
        chip.textContent = nextText;
        chip.title = `${meta.label}: ${name} (클릭하여 보기)`;
      }
    });
  }, [items, attributes, actions, rooms, getEntityName]);

  const parsedSlash = useMemo(() => {
    if (!slashState) return { filterType: null as EntityType | null, search: '' };
    const raw = slashState.rawQuery.trimStart();
    for (const entry of PREFIX_MAP) {
      const lower = raw.toLowerCase();
      if (lower === entry.prefix || lower.startsWith(`${entry.prefix} `)) {
        return {
          filterType: entry.type,
          search: raw.slice(entry.prefix.length).trim(),
        };
      }
    }
    return { filterType: null as EntityType | null, search: raw.trim() };
  }, [slashState]);

  const candidates = useMemo<SlashCandidate[]>(() => {
    if (!slashState?.open) return [];
    const { filterType, search } = parsedSlash;
    const q = search.toLowerCase();
    const list: SlashCandidate[] = [];

    if (!filterType || filterType === 'item') {
      for (const item of items) {
        if (!q || item.name.toLowerCase().includes(q)) {
          list.push({ type: 'item', id: item.id, name: item.name, subtitle: `가치 ${item.value}` });
        }
      }
    }
    if (!filterType || filterType === 'attr') {
      for (const attr of attributes) {
        if (!q || attr.name.toLowerCase().includes(q)) {
          list.push({ type: 'attr', id: attr.id, name: attr.name, subtitle: attr.type });
        }
      }
    }
    if (!filterType || filterType === 'action') {
      for (const act of actions) {
        if (!q || act.name.toLowerCase().includes(q)) {
          list.push({ type: 'action', id: act.id, name: act.name, subtitle: act.category });
        }
      }
    }
    if (!filterType || filterType === 'room') {
      for (const room of rooms) {
        if (!q || room.name.toLowerCase().includes(q)) {
          list.push({
            type: 'room',
            id: room.id,
            name: room.name,
            subtitle: `아이템 ${room.itemIds.length} · 문 ${room.doors.length}`,
          });
        }
      }
    }
    return list.slice(0, 14);
  }, [slashState?.open, parsedSlash, items, attributes, actions, rooms]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [candidates.length, slashState?.rawQuery]);

  const checkSlashTrigger = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
      setSlashState(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE || !editorRef.current?.contains(node)) {
      setSlashState(null);
      return;
    }
    const textNode = node as Text;
    const offset = range.startOffset;
    const before = (textNode.textContent || '').slice(0, offset);
    const slashIdx = before.lastIndexOf('/');
    if (slashIdx === -1) {
      setSlashState(null);
      return;
    }
    const charBeforeSlash = slashIdx > 0 ? before[slashIdx - 1] : '';
    if (charBeforeSlash && !/\s/.test(charBeforeSlash)) {
      setSlashState(null);
      return;
    }
    const rawQuery = before.slice(slashIdx + 1);
    if (rawQuery.includes('\n')) {
      setSlashState(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const editorRect = editorRef.current.getBoundingClientRect();
    const openUpwards = editorRect.bottom + 260 > window.innerHeight;
    const top = (rect.bottom || editorRect.top + 24) - editorRect.top + 4;
    const left = Math.max(0, Math.min((rect.left || editorRect.left) - editorRect.left, 120));

    setSlashState({
      open: true,
      rawQuery,
      top,
      left,
      openUpwards,
      textNode,
      slashOffset: slashIdx,
      caretOffset: offset,
    });
  }, []);

  const commitChange = useCallback(() => {
    const next = serializeDom();
    lastSerializedRef.current = next;
    onChange(next);
  }, [serializeDom, onChange]);

  const insertMention = useCallback(
    (type: EntityType, id: string) => {
      if (!slashState) return;
      const { textNode, slashOffset, caretOffset } = slashState;
      const fullText = textNode.textContent || '';
      const beforeText = fullText.slice(0, slashOffset);
      const afterText = fullText.slice(caretOffset);

      const parent = textNode.parentNode;
      if (!parent) return;

      const beforeNode = document.createTextNode(beforeText);
      const chip = buildChipElement(type, id);
      const afterNode = document.createTextNode(afterText.startsWith(' ') ? afterText : ` ${afterText}`);

      parent.insertBefore(beforeNode, textNode);
      parent.insertBefore(chip, textNode);
      parent.insertBefore(afterNode, textNode);
      parent.removeChild(textNode);

      const sel = window.getSelection();
      if (sel) {
        const nextRange = document.createRange();
        nextRange.setStart(afterNode, afterText.startsWith(' ') ? 0 : 1);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }

      setSlashState(null);
      commitChange();
    },
    [slashState, buildChipElement, commitChange]
  );

  const handleQuickCreateAndInsert = useCallback(
    (type: EntityType, nameInput: string) => {
      const cleanName = nameInput.trim() || `새 ${ENTITY_META[type].label}`;
      if (type === 'item') {
        const id = `item-${uuidv4().slice(0, 8)}`;
        upsertItem({
          id,
          name: cleanName,
          value: 0,
          description: '',
          attributes: [],
          images: [],
          order: items.length,
        });
        insertMention('item', id);
      } else if (type === 'attr') {
        const id = `attr-${uuidv4().slice(0, 8)}`;
        upsertAttribute({
          id,
          name: cleanName,
          type: 'tag',
          color: '#d97706',
          description: '',
          order: attributes.length,
        });
        insertMention('attr', id);
      } else if (type === 'action') {
        const id = `act-${uuidv4().slice(0, 8)}`;
        upsertAction({
          id,
          name: cleanName,
          category: '일반',
          description: '',
          order: actions.length,
        });
        insertMention('action', id);
      } else if (type === 'room') {
        const room = createRoom({ name: cleanName });
        insertMention('room', room.id);
      }
    },
    [
      items.length,
      attributes.length,
      actions.length,
      upsertItem,
      upsertAttribute,
      upsertAction,
      createRoom,
      insertMention,
    ]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (slashState?.open) {
      const canQuickCreate = parsedSlash.search.trim().length > 0;
      const quickType: EntityType = parsedSlash.filterType || 'item';
      const totalItems = candidates.length + (canQuickCreate ? 1 : 0);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (totalItems > 0) setSelectedIndex((prev) => (prev + 1) % totalItems);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (totalItems > 0) setSelectedIndex((prev) => (prev - 1 + totalItems) % totalItems);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (selectedIndex < candidates.length) {
          const picked = candidates[selectedIndex];
          insertMention(picked.type, picked.id);
        } else if (canQuickCreate) {
          handleQuickCreateAndInsert(quickType, parsedSlash.search);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashState(null);
        return;
      }
    }

    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !isComposingRef.current &&
      onSubmitOnEnter
    ) {
      e.preventDefault();
      onSubmitOnEnter();
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    const clipItems = Array.from(e.clipboardData?.items || []);
    const imgItem = clipItems.find((ci) => ci.type.startsWith('image/'));
    if (imgItem && onPasteImage) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        await onPasteImage(file);
        return;
      }
    }

    // Paste plain text cleanly without foreign HTML
    const text = e.clipboardData?.getData('text/plain');
    if (text !== undefined) {
      e.preventDefault();
      document.execCommand('insertText', false, text);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const chip = target.closest<HTMLElement>('[data-mention-type][data-mention-id]');
    if (chip) {
      e.preventDefault();
      e.stopPropagation();
      const type = chip.dataset.mentionType as EntityType;
      const id = chip.dataset.mentionId as string;
      onSelectEntity?.(type, id);
      return;
    }
    checkSlashTrigger();
  };

  return (
    <div className={`relative ${className}`}>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        style={{ minHeight }}
        onInput={() => {
          if (isComposingRef.current) return;
          commitChange();
          checkSlashTrigger();
        }}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
          commitChange();
          checkSlashTrigger();
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={() => {
          if (!isComposingRef.current) checkSlashTrigger();
        }}
        onClick={handleClick}
        onPaste={handlePaste}
        onBlur={() => {
          setTimeout(() => setSlashState(null), 160);
        }}
        className={`mention-editor-content w-full rounded-lg border border-[#d0d7de] bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-[#1f2328] ${
          compact ? 'px-2.5 py-1.5 text-xs leading-relaxed' : 'px-3 py-2 text-sm leading-relaxed'
        }`}
      />

      {slashState?.open && (
        <div
          style={
            slashState.openUpwards
              ? { bottom: '100%', marginBottom: 6, left: slashState.left }
              : { top: slashState.top, left: slashState.left }
          }
          className="absolute z-50 w-72 max-h-64 overflow-y-auto bg-white border border-[#d0d7de] rounded-lg shadow-lg py-1.5"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold text-[#656d76] border-b border-[#f0f2f4] flex items-center justify-between">
            <span>
              {parsedSlash.filterType
                ? `${ENTITY_META[parsedSlash.filterType].label} 검색`
                : 'DB 객체 연결 (/아이템 /속성 /행위 /방)'}
            </span>
            <span className="text-[10px] text-[#8c959f]">↑↓ Enter</span>
          </div>

          {candidates.length === 0 && !parsedSlash.search.trim() && (
            <div className="px-3 py-3 text-xs text-[#8c959f] text-center">
              검색어를 입력하거나 `/아이템`, `/행위`, `/속성`, `/방`을 입력하세요.
            </div>
          )}

          {candidates.map((cand, idx) => {
            const meta = ENTITY_META[cand.type];
            const isActive = idx === selectedIndex;
            return (
              <button
                key={`${cand.type}:${cand.id}`}
                type="button"
                onClick={() => insertMention(cand.type, cand.id)}
                className={`w-full px-2.5 py-1.5 text-left flex items-center gap-2 text-xs cursor-pointer ${
                  isActive ? 'bg-blue-50 text-blue-900' : 'hover:bg-[#f6f8fa] text-[#1f2328]'
                }`}
              >
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${meta.bg} ${meta.text} ${meta.border}`}
                >
                  <EntityIcon type={cand.type} className="w-2.5 h-2.5" />
                  {meta.label}
                </span>
                <span className="font-medium truncate flex-1">{cand.name}</span>
                {cand.subtitle && (
                  <span className="text-[10px] text-[#8c959f] shrink-0">{cand.subtitle}</span>
                )}
              </button>
            );
          })}

          {parsedSlash.search.trim() && (
            <button
              type="button"
              onClick={() =>
                handleQuickCreateAndInsert(parsedSlash.filterType || 'item', parsedSlash.search)
              }
              className={`w-full px-2.5 py-1.5 text-left flex items-center gap-2 text-xs border-t border-[#f0f2f4] mt-1 cursor-pointer ${
                selectedIndex === candidates.length
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-blue-600 hover:bg-[#f6f8fa]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                새 {ENTITY_META[parsedSlash.filterType || 'item'].label} &ldquo;
                {parsedSlash.search.trim()}&rdquo; 만들기
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

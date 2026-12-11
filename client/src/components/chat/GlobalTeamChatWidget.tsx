import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GripVertical,
  Maximize2,
  MessageCircle,
  Minimize2,
  Minus,
  Send,
  Users,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { GLOBAL_CHAT_ID, useWorkspace } from '../../context/WorkspaceContext';
import type { AiChatMessage, EntityType } from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { MentionText } from '../editor/MentionText';

interface GlobalTeamChatWidgetProps {
  onSelectEntity: (type: EntityType, id: string) => void;
}

type ViewMode = 'minimized' | 'normal' | 'maximized';

const STORAGE_KEY = 'wishwalk_global_chat_pos';

function getFallbackDimensions(mode: ViewMode): { w: number; h: number } {
  if (typeof window === 'undefined') {
    return { w: 180, h: 40 };
  }
  if (mode === 'minimized') return { w: 180, h: 40 };
  if (mode === 'maximized') {
    return {
      w: Math.min(580, window.innerWidth * 0.92),
      h: Math.min(640, window.innerHeight * 0.84),
    };
  }
  return { w: 350, h: Math.min(430, window.innerHeight * 0.75) };
}

function loadInitialPosition(): { x: number; y: number } {
  const defaultPos =
    typeof window !== 'undefined'
      ? { x: 256, y: Math.max(16, window.innerHeight - 56) }
      : { x: 256, y: 600 };

  if (typeof window === 'undefined') return defaultPos;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultPos;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // ignore invalid stored position
  }
  return defaultPos;
}

export const GlobalTeamChatWidget: React.FC<GlobalTeamChatWidgetProps> = ({
  onSelectEntity,
}) => {
  const { user, peers, globalChatMessages, appendChatMessage } = useWorkspace();
  const [viewMode, setViewMode] = useState<ViewMode>('minimized');
  const [draft, setDraft] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [pos, setPos] = useState<{ x: number; y: number }>(loadInitialPosition);
  const [isDragging, setIsDragging] = useState(false);

  const lastSeenCountRef = useRef(globalChatMessages.length);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const widgetRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef(pos);
  posRef.current = pos;

  const onlineMembers = peers.filter((p) => p.user);

  const clampPos = useCallback(
    (x: number, y: number, mode: ViewMode): { x: number; y: number } => {
      if (typeof window === 'undefined') return { x, y };
      const rect = widgetRef.current?.getBoundingClientRect();
      const fallback = getFallbackDimensions(mode);
      const w = rect && rect.width > 0 ? rect.width : fallback.w;
      const h = rect && rect.height > 0 ? rect.height : fallback.h;
      const maxX = Math.max(8, window.innerWidth - w - 8);
      const maxY = Math.max(8, window.innerHeight - h - 8);
      return {
        x: Math.round(Math.min(Math.max(8, x), maxX)),
        y: Math.round(Math.min(Math.max(8, y), maxY)),
      };
    },
    []
  );

  // Re-clamp when viewMode changes or window resizes
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setPos((prev) => clampPos(prev.x, prev.y, viewMode));
    });
    const onResize = () => {
      setPos((prev) => clampPos(prev.x, prev.y, viewMode));
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [viewMode, clampPos]);

  useEffect(() => {
    if (viewMode === 'minimized') {
      const diff = globalChatMessages.length - lastSeenCountRef.current;
      if (diff > 0) {
        setUnreadCount((prev) => prev + diff);
      }
      lastSeenCountRef.current = globalChatMessages.length;
    } else {
      lastSeenCountRef.current = globalChatMessages.length;
      setUnreadCount(0);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
    }
  }, [globalChatMessages.length, viewMode]);

  const startDrag = useCallback(
    (e: React.PointerEvent, isMinimizedPill: boolean) => {
      if (e.button !== 0) return;
      if (!isMinimizedPill && (e.target as HTMLElement).closest('button')) {
        return;
      }
      e.preventDefault();

      const startX = e.clientX;
      const startY = e.clientY;
      const origX = posRef.current.x;
      const origY = posRef.current.y;
      let moved = false;

      const onPointerMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.hypot(dx, dy) > 4) {
          moved = true;
          setIsDragging(true);
        }
        if (moved) {
          const next = clampPos(origX + dx, origY + dy, viewMode);
          posRef.current = next;
          setPos(next);
        }
      };

      const onPointerUp = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        setIsDragging(false);

        if (moved) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(posRef.current));
          } catch {
            // ignore storage errors
          }
        } else if (isMinimizedPill) {
          setViewMode('normal');
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [clampPos, viewMode]
  );

  const handleSend = () => {
    const clean = draft.trim();
    if (!clean) return;
    const msg: AiChatMessage = {
      id: uuidv4(),
      role: 'user',
      content: clean,
      senderName: user.displayName,
      senderColor: user.color,
      createdAt: new Date().toISOString(),
    };
    appendChatMessage(GLOBAL_CHAT_ID, msg);
    setDraft('');
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
  };

  if (viewMode === 'minimized') {
    return (
      <div
        ref={widgetRef}
        role="button"
        tabIndex={0}
        onPointerDown={(e) => startDrag(e, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setViewMode('normal');
          }
        }}
        style={{ left: pos.x, top: pos.y }}
        className={`fixed z-50 px-3 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white shadow-xl border border-slate-700 flex items-center gap-1.5 text-xs font-semibold cursor-grab active:cursor-grabbing select-none touch-none ${
          isDragging ? '' : 'transition-transform hover:scale-105'
        }`}
        title="드래그하여 위치 이동 · 클릭하여 전체 팀 채팅 열기"
      >
        <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>전체 채팅</span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-slate-800 text-[10px] text-slate-300">
          <Users className="w-2.5 h-2.5 text-emerald-400" />
          {onlineMembers.length}
        </span>
        {unreadCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold animate-pulse">
            +{unreadCount}
          </span>
        )}
      </div>
    );
  }

  const sizeClass =
    viewMode === 'maximized'
      ? 'w-[580px] max-w-[92vw] h-[640px] max-h-[84vh]'
      : 'w-[350px] h-[430px] max-h-[75vh]';

  return (
    <div
      ref={widgetRef}
      style={{ left: pos.x, top: pos.y }}
      className={`fixed z-50 ${sizeClass} bg-white border border-[#d0d7de] rounded-2xl shadow-2xl flex flex-col overflow-hidden ${
        isDragging ? '' : 'transition-[width,height] duration-150'
      }`}
    >
      {/* Floating Header (Draggable) */}
      <div
        onPointerDown={(e) => startDrag(e, false)}
        className="px-3 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing select-none touch-none"
        title="드래그하여 위치 이동"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-xs font-bold truncate">전체 팀 채팅</span>
          <span className="px-1.5 py-0.5 rounded-full bg-slate-800 text-[10px] text-slate-300 flex items-center gap-1 shrink-0">
            <Users className="w-2.5 h-2.5 text-emerald-400" />
            {onlineMembers.length}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() =>
              setViewMode((m) => (m === 'maximized' ? 'normal' : 'maximized'))
            }
            className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title={viewMode === 'maximized' ? '기본 크기로' : '최대화'}
          >
            {viewMode === 'maximized' ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('minimized')}
            className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title="최소화"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#f8f9fa]">
        {globalChatMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#8c959f] px-4">
            <p className="font-semibold text-[#57606a] mb-1">전체 실시간 팀 채팅방</p>
            <p>팀원들과 바로 대화하거나 `/아이템`, `/방` 을 태그해 공유하세요.</p>
          </div>
        ) : (
          globalChatMessages.map((msg) => {
            const isMine = msg.senderName === user.displayName;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 mb-0.5 text-[10px] text-[#656d76]">
                  <span
                    className="w-2 h-2 rounded-full inline-block"
                    style={{ backgroundColor: msg.senderColor || '#2563eb' }}
                  />
                  <span className="font-semibold text-[#1f2328]">
                    {msg.senderName || '팀원'}
                  </span>
                  {msg.createdAt && (
                    <span>
                      {new Date(msg.createdAt).toLocaleTimeString('ko-KR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                </div>
                <div
                  className={`max-w-[88%] rounded-xl px-2.5 py-1.5 text-xs shadow-2xs ${
                    isMine
                      ? 'bg-blue-600 text-white'
                      : 'bg-white border border-[#e5e7eb] text-[#1f2328]'
                  }`}
                >
                  <MentionText
                    text={msg.content}
                    onSelectEntity={onSelectEntity}
                  />
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="p-2.5 border-t border-[#e5e7eb] bg-white shrink-0 space-y-1.5">
        <MentionEditor
          value={draft}
          onChange={setDraft}
          minHeight="42px"
          compact
          placeholder="메시지 입력 (/ 멘션 · Enter 전송 · Shift+Enter 줄바꿈)"
          onSelectEntity={onSelectEntity}
          onSubmitOnEnter={handleSend}
        />
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-[#8c959f]">
            전체 팀원 실시간 공유
          </span>
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={handleSend}
            className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[11px] font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3 h-3" />
            전송
          </button>
        </div>
      </div>
    </div>
  );
};

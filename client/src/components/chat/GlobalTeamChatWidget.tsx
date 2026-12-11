import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, MessageCircle, Minimize2, Minus, Send, Users } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { GLOBAL_CHAT_ID, useWorkspace } from '../../context/WorkspaceContext';
import type { AiChatMessage, EntityType } from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { MentionText } from '../editor/MentionText';

interface GlobalTeamChatWidgetProps {
  onSelectEntity: (type: EntityType, id: string) => void;
}

export const GlobalTeamChatWidget: React.FC<GlobalTeamChatWidgetProps> = ({
  onSelectEntity,
}) => {
  const { user, peers, globalChatMessages, appendChatMessage } = useWorkspace();
  const [viewMode, setViewMode] = useState<'minimized' | 'normal' | 'maximized'>('minimized');
  const [draft, setDraft] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const lastSeenCountRef = useRef(globalChatMessages.length);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const onlineMembers = peers.filter((p) => p.user);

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
      <button
        type="button"
        onClick={() => setViewMode('normal')}
        className="fixed bottom-3.5 left-[256px] z-50 px-3.5 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white shadow-xl border border-slate-700 flex items-center gap-2 text-xs font-semibold cursor-pointer transition-transform hover:scale-105"
        title="전체 팀 채팅 열기"
      >
        <MessageCircle className="w-4 h-4 text-emerald-400" />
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
      </button>
    );
  }

  const sizeClass =
    viewMode === 'maximized'
      ? 'w-[580px] max-w-[92vw] h-[640px] max-h-[84vh]'
      : 'w-[350px] h-[430px] max-h-[75vh]';

  return (
    <div
      className={`fixed bottom-3.5 left-[256px] z-50 ${sizeClass} bg-white border border-[#d0d7de] rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all`}
    >
      {/* Floating Header */}
      <div className="px-3.5 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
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

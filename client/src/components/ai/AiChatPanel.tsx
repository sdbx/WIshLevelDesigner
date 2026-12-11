import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Database,
  Globe,
  Loader2,
  RotateCcw,
  Send,
  Settings,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import { rollbackWorkspaceHistory, runAiChatApi } from '../../lib/api';
import type { AiChatMessage, EntityType } from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { MentionText } from '../editor/MentionText';

interface AiChatPanelProps {
  pageContext: Record<string, unknown> | null;
  onClose: () => void;
  onOpenSettings: () => void;
  onSelectEntity: (type: EntityType, id: string) => void;
}

const ChatRichBody: React.FC<{
  content: string;
  isUser: boolean;
  onSelectEntity: (type: EntityType, id: string) => void;
}> = ({ content, isUser, onSelectEntity }) => {
  // Split inline markdown bold/code and images while preserving [[type:id]] via MentionText
  const lines = content.split('\n');

  const renderInline = (line: string) => {
    // Handle **bold** and `code` tokens around MentionText segments
    const segments = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return segments.map((seg, i) => {
      if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
        return (
          <strong key={i} className="font-semibold">
            <MentionText text={seg.slice(2, -2)} onSelectEntity={onSelectEntity} />
          </strong>
        );
      }
      if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
        return (
          <code
            key={i}
            className={`px-1 py-0.5 rounded font-mono text-[11px] ${
              isUser ? 'bg-blue-700 text-blue-50' : 'bg-[#eaeef2] text-[#c7254e]'
            }`}
          >
            {seg.slice(1, -1)}
          </code>
        );
      }
      return <MentionText key={i} text={seg} onSelectEntity={onSelectEntity} />;
    });
  };

  return (
    <div className="space-y-1 text-xs leading-relaxed break-words">
      {lines.map((line, idx) => {
        const imgMd = line.trim().match(/^!\[[^\]]*\]\((\/uploads\/[^)]+)\)$/);
        const imgRaw = line.trim().match(/^(\/uploads\/[^\s]+\.(?:png|jpg|jpeg|gif|webp|svg))$/i);
        const imgUrl = imgMd?.[1] || imgRaw?.[1];
        if (imgUrl) {
          return (
            <img
              key={idx}
              src={imgUrl}
              alt="생성 이미지"
              className="rounded-lg border border-[#d0d7de] bg-white max-h-52 object-contain my-1"
            />
          );
        }

        if (line.startsWith('### ')) {
          return (
            <div key={idx} className="font-bold text-[13px] pt-1">
              {renderInline(line.slice(4))}
            </div>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <div key={idx} className="font-bold text-[14px] pt-1">
              {renderInline(line.slice(3))}
            </div>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <div key={idx} className="font-bold text-[15px] pt-1">
              {renderInline(line.slice(2))}
            </div>
          );
        }
        if (!line.trim()) {
          return <div key={idx} className="h-1.5" />;
        }
        return <div key={idx}>{renderInline(line)}</div>;
      })}
    </div>
  );
};

export const AiChatPanel: React.FC<AiChatPanelProps> = ({
  pageContext,
  onClose,
  onOpenSettings,
  onSelectEntity,
}) => {
  const { user } = useWorkspace();
  const storageKey = `wishwalk_ai_chat_${user.userId}`;

  const [messages, setMessages] = useState<AiChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { messages?: AiChatMessage[] };
        if (Array.isArray(parsed.messages)) return parsed.messages;
      }
    } catch {}
    return [];
  });
  const [prompt, setPrompt] = useState('');
  const [includePageContext, setIncludePageContext] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { includePageContext?: boolean };
        if (typeof parsed.includePageContext === 'boolean') return parsed.includePageContext;
      }
    } catch {}
    return true;
  });
  const [allowDbWrite, setAllowDbWrite] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { allowDbWrite?: boolean };
        if (typeof parsed.allowDbWrite === 'boolean') return parsed.allowDbWrite;
      }
    } catch {}
    return true;
  });
  const [allowWebSearch, setAllowWebSearch] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { allowWebSearch?: boolean };
        if (typeof parsed.allowWebSearch === 'boolean') return parsed.allowWebSearch;
      }
    } catch {}
    return false;
  });
  const [sending, setSending] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          messages: messages.slice(-60),
          includePageContext,
          allowDbWrite,
          allowWebSearch,
        })
      );
    } catch {}
  }, [storageKey, messages, includePageContext, allowDbWrite, allowWebSearch]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const handleSend = async () => {
    const clean = prompt.trim();
    if (!clean || sending) return;

    const userMsg: AiChatMessage = {
      id: uuidv4(),
      role: 'user',
      content: clean,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setPrompt('');
    setSending(true);

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const res = await runAiChatApi(
        {
          prompt: clean,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
          pageContext: includePageContext ? pageContext : null,
          allowDbWrite,
          allowWebSearch,
        },
        ac.signal
      );

      const assistantMsg: AiChatMessage = {
        id: uuidv4(),
        role: 'assistant',
        content: res.text,
        toolLogs: res.toolLogs,
        backupSnapshotId: res.backupSnapshotId,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      setMessages((prev) => [
        ...prev,
        {
          id: uuidv4(),
          role: 'assistant',
          content: isAborted
            ? '요청이 사용자에 의해 중단되었습니다.'
            : `오류: ${err instanceof Error ? err.message : '요청 실패'}`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      abortRef.current = null;
      setSending(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  const handleQuickRollback = async (snapshotId: string) => {
    if (!window.confirm('이 AI 작업 직전 상태로 워크스페이스를 되돌릴까요?')) return;
    setRollingBackId(snapshotId);
    try {
      await rollbackWorkspaceHistory(snapshotId);
      setMessages((prev) => [
        ...prev,
        {
          id: uuidv4(),
          role: 'assistant',
          content: '해당 AI 작업 직전 상태로 롤백을 완료했습니다.',
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      alert(err instanceof Error ? err.message : '롤백 실패');
    } finally {
      setRollingBackId(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-white border-l border-[#d0d7de]">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 font-semibold text-xs text-[#1f2328]">
          <Bot className="w-4 h-4 text-blue-600" />
          <span>AI 기획 어시스턴트</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenSettings}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
            title="AI / Codex 설정"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMessages([])}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
            title="대화 비우기"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
            title="챗봇 닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Options Bar */}
      <div className="px-3 py-2 border-b border-[#eaeef2] bg-[#fcfcfd] flex flex-wrap gap-1.5 text-[11px] shrink-0">
        <button
          type="button"
          onClick={() => setIncludePageContext((v) => !v)}
          className={`px-2 py-0.5 rounded-full border cursor-pointer ${
            includePageContext
              ? 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
              : 'bg-white border-[#d0d7de] text-[#656d76]'
          }`}
        >
          현재 페이지 포함
        </button>
        <button
          type="button"
          onClick={() => setAllowDbWrite((v) => !v)}
          className={`px-2 py-0.5 rounded-full border flex items-center gap-1 cursor-pointer ${
            allowDbWrite
              ? 'bg-emerald-50 border-emerald-300 text-emerald-700 font-medium'
              : 'bg-white border-[#d0d7de] text-[#656d76]'
          }`}
        >
          <Database className="w-3 h-3" />
          DB·문서 수정
        </button>
        <button
          type="button"
          onClick={() => setAllowWebSearch((v) => !v)}
          className={`px-2 py-0.5 rounded-full border flex items-center gap-1 cursor-pointer ${
            allowWebSearch
              ? 'bg-amber-50 border-amber-300 text-amber-800 font-medium'
              : 'bg-white border-[#d0d7de] text-[#656d76]'
          }`}
        >
          <Globe className="w-3 h-3" />
          외부 검색
        </button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {messages.length === 0 && (
          <div className="p-4 rounded-xl bg-[#f8f9fa] border border-[#e5e7eb] text-[#57606a] space-y-1.5">
            <p className="font-semibold text-[#1f2328]">무엇을 도와드릴까요?</p>
            <p>• DB 조회/생성/수정 및 아이템·방 예시 이미지 생성 첨부</p>
            <p>• 외부 검색 켜고 자료 조사 후 마크다운 아이디어 문서 작성</p>
            <p>
              • <code className="px-1 bg-white border rounded">/</code> 로 대상 지정 ·{' '}
              <code className="px-1 bg-white border rounded">Enter</code> 전송 ·{' '}
              <code className="px-1 bg-white border rounded">Shift+Enter</code> 줄바꿈
            </p>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-3 py-2 shadow-2xs ${
                  isUser
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#f6f8fa] border border-[#e5e7eb] text-[#1f2328]'
                }`}
              >
                <ChatRichBody
                  content={msg.content}
                  isUser={isUser}
                  onSelectEntity={onSelectEntity}
                />
              </div>

              {msg.toolLogs && msg.toolLogs.length > 0 && (
                <div className="mt-1.5 max-w-[92%] space-y-1">
                  {msg.toolLogs.map((log, idx) => (
                    <div
                      key={idx}
                      className="px-2 py-1 rounded bg-white border border-[#e5e7eb] text-[10px] text-[#57606a] flex items-center gap-1"
                    >
                      <Wrench className="w-2.5 h-2.5 text-blue-600 shrink-0" />
                      <span className="truncate">{log.summary}</span>
                    </div>
                  ))}
                </div>
              )}

              {msg.backupSnapshotId && (
                <button
                  type="button"
                  disabled={rollingBackId === msg.backupSnapshotId}
                  onClick={() => handleQuickRollback(msg.backupSnapshotId!)}
                  className="mt-1.5 px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  {rollingBackId === msg.backupSnapshotId ? '롤백 중...' : '이 작업 롤백'}
                </button>
              )}
            </div>
          );
        })}

        {sending && (
          <div className="flex items-center justify-between gap-2 text-xs text-[#656d76] px-2.5 py-2 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb]">
            <span className="flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              AI가 작업 중입니다...
            </span>
            <button
              type="button"
              onClick={handleStop}
              className="px-2 py-0.5 rounded bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              중단
            </button>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="p-3 border-t border-[#e5e7eb] bg-[#f9fafb] space-y-2 shrink-0">
        <MentionEditor
          value={prompt}
          onChange={setPrompt}
          minHeight="56px"
          compact
          placeholder="/ 로 DB 객체 지정 · Enter로 전송 (Shift+Enter 줄바꿈)"
          onSelectEntity={onSelectEntity}
          onSubmitOnEnter={handleSend}
        />
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-[#8c959f]">Enter 전송 · Shift+Enter 줄바꿈</span>
          {sending ? (
            <button
              type="button"
              onClick={handleStop}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              중단
            </button>
          ) : (
            <button
              type="button"
              disabled={!prompt.trim()}
              onClick={handleSend}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              전송
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

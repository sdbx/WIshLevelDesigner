import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Database,
  FilePlus,
  Globe,
  Loader2,
  MessageSquare,
  RefreshCw,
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
import {
  rollbackWorkspaceHistory,
  runAiChatApi,
  startSharedAiChatJobApi,
  stopSharedAiChatJobApi,
} from '../../lib/api';
import type { AiChatFileRecord, AiChatMessage, EntityType } from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { MentionText } from '../editor/MentionText';

interface AiChatPanelProps {
  chatFileId?: string;
  fullPage?: boolean;
  pageContext: Record<string, unknown> | null;
  onClose?: () => void;
  onOpenSettings: () => void;
  onSelectEntity: (type: EntityType, id: string) => void;
  onOpenChatFile?: (fileId: string, name: string) => void;
}

const ChatRichBody: React.FC<{
  content: string;
  isUser: boolean;
  onSelectEntity: (type: EntityType, id: string) => void;
}> = ({ content, isUser, onSelectEntity }) => {
  const lines = content.split('\n');

  const renderInline = (line: string) => {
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
              className="rounded-lg border border-[#d0d7de] bg-white max-h-56 object-contain my-1"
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
  chatFileId: propChatFileId,
  fullPage = false,
  pageContext,
  onClose,
  onOpenSettings,
  onSelectEntity,
  onOpenChatFile,
}) => {
  const {
    user,
    files,
    aiChats,
    upsertFile,
    appendChatMessage,
    clearChatMessages,
    updateAiChatSettings,
  } = useWorkspace();
  const storageKey = `wishwalk_ai_chat_${user.userId}`;

  const [selectedSidebarFileId, setSelectedSidebarFileId] = useState<string>('');
  const activeFileId = propChatFileId || selectedSidebarFileId || undefined;
  const activeFile = activeFileId ? files.find((f) => f.id === activeFileId) : undefined;
  const sharedChat: AiChatFileRecord | undefined = activeFileId
    ? aiChats[activeFileId] || {
        id: activeFileId,
        messages: [],
        allowDbWrite: true,
        allowWebSearch: false,
        includePageContext: true,
      }
    : undefined;

  const [localMessages, setLocalMessages] = useState<AiChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { messages?: AiChatMessage[] };
        if (Array.isArray(parsed.messages)) return parsed.messages;
      }
    } catch {}
    return [];
  });
  const [localIncludePageContext, setLocalIncludePageContext] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { includePageContext?: boolean };
        if (typeof parsed.includePageContext === 'boolean') return parsed.includePageContext;
      }
    } catch {}
    return true;
  });
  const [localAllowDbWrite, setLocalAllowDbWrite] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { allowDbWrite?: boolean };
        if (typeof parsed.allowDbWrite === 'boolean') return parsed.allowDbWrite;
      }
    } catch {}
    return true;
  });
  const [localAllowWebSearch, setLocalAllowWebSearch] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { allowWebSearch?: boolean };
        if (typeof parsed.allowWebSearch === 'boolean') return parsed.allowWebSearch;
      }
    } catch {}
    return false;
  });

  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const aiChatsRef = useRef(aiChats);
  aiChatsRef.current = aiChats;
  const localMessagesRef = useRef(localMessages);
  localMessagesRef.current = localMessages;

  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          messages: localMessages.slice(-60),
          includePageContext: localIncludePageContext,
          allowDbWrite: localAllowDbWrite,
          allowWebSearch: localAllowWebSearch,
        })
      );
    } catch {}
  }, [storageKey, localMessages, localIncludePageContext, localAllowDbWrite, localAllowWebSearch]);

  const messages = sharedChat ? sharedChat.messages || [] : localMessages;
  const isSharedRunning = Boolean(activeFileId && sharedChat?.isRunning);
  const isBusy = activeFileId ? isSharedRunning || sending : sending;

  useEffect(() => {
    const timer = setTimeout(
      () => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }),
      40
    );
    return () => clearTimeout(timer);
  }, [messages.length, isBusy]);

  const includePageContext = sharedChat
    ? sharedChat.includePageContext ?? true
    : localIncludePageContext;
  const allowDbWrite = sharedChat ? sharedChat.allowDbWrite ?? true : localAllowDbWrite;
  const allowWebSearch = sharedChat ? sharedChat.allowWebSearch ?? false : localAllowWebSearch;

  const setToggle = (
    key: 'includePageContext' | 'allowDbWrite' | 'allowWebSearch',
    nextVal: boolean
  ) => {
    if (activeFileId) {
      updateAiChatSettings(activeFileId, { [key]: nextVal });
    } else {
      if (key === 'includePageContext') setLocalIncludePageContext(nextVal);
      if (key === 'allowDbWrite') setLocalAllowDbWrite(nextVal);
      if (key === 'allowWebSearch') setLocalAllowWebSearch(nextVal);
    }
  };

  const appendMessageToActiveChat = (msg: AiChatMessage) => {
    if (activeFileId) {
      appendChatMessage(activeFileId, msg);
    } else {
      setLocalMessages((prev) => [...prev, msg]);
    }
  };

  const handleClearChat = () => {
    if (activeFileId) {
      if (!window.confirm('이 공유 AI 채팅 파일의 대화를 모두 비울까요?')) return;
      clearChatMessages(activeFileId);
    } else {
      setLocalMessages([]);
    }
  };

  const handleSaveAsSharedFile = () => {
    const defaultName = `AI 채팅 ${new Date().toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const name = window.prompt('저장할 공유 AI 채팅 파일 이름을 입력하세요:', defaultName);
    if (!name || !name.trim()) return;
    const newId = `file-aichat-${uuidv4().slice(0, 8)}`;
    upsertFile({
      id: newId,
      parentId: null,
      name: name.trim(),
      type: 'aichat',
      order: files.length,
      createdAt: new Date().toISOString(),
    });
    updateAiChatSettings(newId, {
      allowDbWrite,
      allowWebSearch,
      includePageContext,
    });
    for (const m of messages) {
      appendChatMessage(newId, m);
    }
    if (onOpenChatFile) {
      onOpenChatFile(newId, name.trim());
    } else {
      setSelectedSidebarFileId(newId);
    }
  };

  const handleStop = () => {
    if (activeFileId) {
      void stopSharedAiChatJobApi(activeFileId);
    } else {
      abortRef.current?.abort();
      abortRef.current = null;
    }
  };

  const dispatchAiPrompt = async (
    promptText: string,
    priorHistory: Array<{ role: 'user' | 'assistant'; content: string }>
  ) => {
    setSending(true);

    if (activeFileId) {
      try {
        await startSharedAiChatJobApi({
          chatId: activeFileId,
          prompt: promptText,
          history: priorHistory,
          pageContext: includePageContext ? pageContext : null,
          allowDbWrite,
          allowWebSearch,
        });
      } catch (err) {
        appendMessageToActiveChat({
          id: uuidv4(),
          role: 'assistant',
          content: `오류: ${err instanceof Error ? err.message : '요청 시작 실패'}`,
          createdAt: new Date().toISOString(),
        });
      } finally {
        setSending(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const res = await runAiChatApi(
        {
          prompt: promptText,
          history: priorHistory,
          pageContext: includePageContext ? pageContext : null,
          allowDbWrite,
          allowWebSearch,
        },
        ac.signal
      );

      appendMessageToActiveChat({
        id: uuidv4(),
        role: 'assistant',
        content: res.text,
        toolLogs: res.toolLogs,
        backupSnapshotId: res.backupSnapshotId,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      appendMessageToActiveChat({
        id: uuidv4(),
        role: 'assistant',
        content: isAborted
          ? '요청이 사용자에 의해 중단되었습니다.'
          : `오류: ${err instanceof Error ? err.message : '요청 실패'}`,
        createdAt: new Date().toISOString(),
      });
    } finally {
      abortRef.current = null;
      setSending(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  const handleSend = async () => {
    const clean = prompt.trim();
    if (!clean || isBusy) return;

    const priorMessages = activeFileId
      ? aiChatsRef.current[activeFileId]?.messages || []
      : localMessagesRef.current;

    const userMsg: AiChatMessage = {
      id: uuidv4(),
      role: 'user',
      content: clean,
      senderName: user.displayName,
      senderColor: user.color,
      createdAt: new Date().toISOString(),
    };

    appendMessageToActiveChat(userMsg);
    setPrompt('');
    await dispatchAiPrompt(
      clean,
      priorMessages.map((m) => ({ role: m.role, content: m.content }))
    );
  };

  const handleRetry = (assistantMsgIdx: number) => {
    if (isBusy) return;
    let userIdx = -1;
    for (let i = assistantMsgIdx - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;

    const priorHistory = messages
      .slice(0, userIdx)
      .filter(
        (m) =>
          !m.content.startsWith('오류:') &&
          m.content !== '요청이 사용자에 의해 중단되었습니다.'
      )
      .map((m) => ({ role: m.role, content: m.content }));

    void dispatchAiPrompt(messages[userIdx].content, priorHistory);
  };

  const handleQuickRollback = async (snapshotId: string) => {
    if (!window.confirm('이 AI 작업 직전 상태로 워크스페이스를 되돌릴까요?')) return;
    setRollingBackId(snapshotId);
    try {
      await rollbackWorkspaceHistory(snapshotId);
      appendMessageToActiveChat({
        id: uuidv4(),
        role: 'assistant',
        content: '해당 AI 작업 직전 상태로 롤백을 완료했습니다.',
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : '롤백 실패');
    } finally {
      setRollingBackId(null);
    }
  };

  const chatFiles = files.filter((f) => f.type === 'aichat');

  return (
    <div
      className={`h-full flex flex-col bg-white ${
        fullPage ? '' : 'border-l border-[#d0d7de]'
      }`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[#e5e7eb] bg-[#f9fafb] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 font-semibold text-xs text-[#1f2328] min-w-0">
          {activeFileId ? (
            <MessageSquare className="w-4 h-4 text-indigo-600 shrink-0" />
          ) : (
            <Bot className="w-4 h-4 text-blue-600 shrink-0" />
          )}
          {fullPage && activeFile ? (
            <input
              type="text"
              value={activeFile.name}
              onChange={(e) => upsertFile({ ...activeFile, name: e.target.value })}
              className="font-bold text-xs bg-transparent border border-transparent hover:border-[#d0d7de] focus:border-blue-500 focus:bg-white rounded px-1.5 py-0.5 min-w-0"
            />
          ) : (
            <span className="truncate">
              {activeFile ? `공유 채팅: ${activeFile.name}` : 'AI 기획 어시스턴트'}
            </span>
          )}
          {activeFileId && (
            <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] shrink-0">
              팀 실시간 연동
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!activeFileId && (
            <button
              type="button"
              onClick={handleSaveAsSharedFile}
              className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
              title="현재 대화를 팀과 공유하는 AI 채팅 파일로 저장"
            >
              <FilePlus className="w-3 h-3" />
              파일로 저장
            </button>
          )}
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
            onClick={handleClearChat}
            className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
            title="대화 비우기"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-[#eaeef2] text-[#656d76] cursor-pointer"
              title="챗봇 닫기"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Shared Chat Selector (in sidebar mode) + Options Bar */}
      <div className="px-3 py-2 border-b border-[#eaeef2] bg-[#fcfcfd] space-y-1.5 text-[11px] shrink-0">
        {!propChatFileId && (
          <div className="flex items-center gap-1.5">
            <select
              value={selectedSidebarFileId}
              onChange={(e) => setSelectedSidebarFileId(e.target.value)}
              className="flex-1 px-2 py-1 text-[11px] bg-white border border-[#d0d7de] rounded-md"
            >
              <option value="">개인 AI 채팅 (내 브라우저 저장)</option>
              {chatFiles.map((cf) => (
                <option key={cf.id} value={cf.id}>
                  공유 파일: {cf.name}
                </option>
              ))}
            </select>
            {selectedSidebarFileId && activeFile && onOpenChatFile && (
              <button
                type="button"
                onClick={() => onOpenChatFile(activeFile.id, activeFile.name)}
                className="px-2 py-1 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] text-[10px] cursor-pointer shrink-0"
              >
                탭으로 열기
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setToggle('includePageContext', !includePageContext)}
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
            onClick={() => setToggle('allowDbWrite', !allowDbWrite)}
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
            onClick={() => setToggle('allowWebSearch', !allowWebSearch)}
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
      </div>

      {/* Messages */}
      <div
        className={`flex-1 overflow-y-auto p-3 space-y-3 text-xs ${
          fullPage ? 'max-w-4xl w-full mx-auto px-6 py-5' : ''
        }`}
      >
        {messages.length === 0 && (
          <div className="p-4 rounded-xl bg-[#f8f9fa] border border-[#e5e7eb] text-[#57606a] space-y-1.5">
            <p className="font-semibold text-[#1f2328]">
              {activeFileId
                ? '공유 AI 채팅방입니다. 팀원들과 같은 대화 맥락을 실시간으로 이어갈 수 있습니다.'
                : '무엇을 도와드릴까요?'}
            </p>
            <p>• DB 조회/생성/수정 및 아이템·방 예시 이미지 생성 첨부</p>
            <p>• 외부 검색 켜고 자료 조사 후 마크다운 문서 작성</p>
            <p>
              • <code className="px-1 bg-white border rounded">/</code> 로 대상 지정 ·{' '}
              <code className="px-1 bg-white border rounded">Enter</code> 전송 ·{' '}
              <code className="px-1 bg-white border rounded">Shift+Enter</code> 줄바꿈
            </p>
          </div>
        )}

        {messages.map((msg, msgIdx) => {
          const isUser = msg.role === 'user';
          const isRetryableError =
            !isUser &&
            (msg.content.startsWith('오류:') ||
              msg.content === '요청이 사용자에 의해 중단되었습니다.') &&
            messages.slice(0, msgIdx).some((m) => m.role === 'user');
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              {isUser && msg.senderName && (
                <span className="text-[10px] text-[#656d76] mb-0.5 px-1 flex items-center gap-1">
                  <span
                    style={{ backgroundColor: msg.senderColor || '#2563eb' }}
                    className="w-2 h-2 rounded-full inline-block"
                  />
                  {msg.senderName}
                </span>
              )}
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

              {isRetryableError && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleRetry(msgIdx)}
                  className="mt-1.5 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 disabled:opacity-50 border border-blue-200 text-blue-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  다시 시도
                </button>
              )}
            </div>
          );
        })}

        {isBusy && (
          <div className="flex items-center justify-between gap-2 text-xs text-[#656d76] px-2.5 py-2 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb]">
            <span className="flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              {sharedChat?.runningBy
                ? `${sharedChat.runningBy}님의 요청을 AI가 백그라운드에서 처리 중입니다...`
                : 'AI가 작업 중입니다...'}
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
      <div className="p-3 border-t border-[#e5e7eb] bg-[#f9fafb] shrink-0">
        <div className={`${fullPage ? 'max-w-4xl mx-auto' : ''} space-y-2`}>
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
            <span className="text-[10px] text-[#8c959f]">
              {activeFileId ? '공유 파일에 실시간 저장됨' : 'Enter 전송 · Shift+Enter 줄바꿈'}
            </span>
            {isBusy ? (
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
    </div>
  );
};

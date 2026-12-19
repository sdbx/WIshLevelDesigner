import { v4 as uuidv4 } from 'uuid';
import { runAiAgent } from './aiService.js';
import { getLiveDoc } from './yjsServer.js';

const activeChatJobs = new Map<string, AbortController>();

function setChatRunningState(chatId: string, running: boolean, actorLabel?: string): void {
  const doc = getLiveDoc();
  const aiChatsMap = doc.getMap('aiChats');
  const existing =
    (aiChatsMap.get(chatId) as Record<string, unknown> | undefined) || { id: chatId };

  doc.transact(() => {
    aiChatsMap.set(chatId, {
      ...existing,
      id: chatId,
      isRunning: running,
      runningBy: running ? actorLabel || 'member' : undefined,
      runningStartedAt: running ? new Date().toISOString() : undefined,
    });
  }, 'ai-chat-runner');
}

export function startSharedChatJob(params: {
  chatId: string;
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  pageContext?: Record<string, unknown> | null;
  allowDbWrite: boolean;
  allowWebSearch: boolean;
  actorLabel: string;
}): { chatId: string } {
  const { chatId } = params;
  if (activeChatJobs.has(chatId)) {
    throw new Error('이미 이 공유 채팅에서 AI가 응답을 생성 중입니다.');
  }

  const ac = new AbortController();
  activeChatJobs.set(chatId, ac);
  setChatRunningState(chatId, true, params.actorLabel);

  void (async () => {
    try {
      const result = await runAiAgent({
        prompt: params.prompt,
        chatHistory: params.history,
        pageContext: params.pageContext || null,
        allowDbWrite: params.allowDbWrite,
        allowWebSearch: params.allowWebSearch,
        outputMode: 'text',
        actorLabel: params.actorLabel,
        sourceTag: 'ai-chat',
        signal: ac.signal,
      });

      const doc = getLiveDoc();
      const msgMap = doc.getMap('chatMessages');
      const aiChatsMap = doc.getMap('aiChats');
      const existing =
        (aiChatsMap.get(chatId) as Record<string, unknown> | undefined) || { id: chatId };
      const msgId = uuidv4();

      doc.transact(() => {
        msgMap.set(`${chatId}::${msgId}`, {
          id: msgId,
          chatId,
          role: 'assistant',
          content: result.text,
          toolLogs: result.toolLogs,
          backupSnapshotId: result.backupSnapshotId,
          createdAt: new Date().toISOString(),
        });
        aiChatsMap.set(chatId, {
          ...existing,
          id: chatId,
          isRunning: false,
          runningBy: undefined,
          runningStartedAt: undefined,
        });
      }, 'ai-chat-runner');
    } catch (err) {
      const doc = getLiveDoc();
      const msgMap = doc.getMap('chatMessages');
      const aiChatsMap = doc.getMap('aiChats');
      const existing =
        (aiChatsMap.get(chatId) as Record<string, unknown> | undefined) || { id: chatId };
      const msgId = uuidv4();
      const content = ac.signal.aborted
        ? '요청이 사용자에 의해 중단되었습니다.'
        : `오류: ${err instanceof Error ? err.message : 'AI 챗봇 실행 중 오류가 발생했습니다.'}`;

      doc.transact(() => {
        msgMap.set(`${chatId}::${msgId}`, {
          id: msgId,
          chatId,
          role: 'assistant',
          content,
          createdAt: new Date().toISOString(),
        });
        aiChatsMap.set(chatId, {
          ...existing,
          id: chatId,
          isRunning: false,
          runningBy: undefined,
          runningStartedAt: undefined,
        });
      }, 'ai-chat-runner');
    } finally {
      activeChatJobs.delete(chatId);
    }
  })();

  return { chatId };
}

export function stopSharedChatJob(chatId: string): { stopped: boolean } {
  const ac = activeChatJobs.get(chatId);
  if (ac) {
    ac.abort();
    return { stopped: true };
  }
  setChatRunningState(chatId, false);
  return { stopped: false };
}

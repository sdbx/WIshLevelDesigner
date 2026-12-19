import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from './auth.js';
import {
  getAiSettings,
  getCodexLoginStatus,
  getDeviceAuthSession,
  logoutCodex,
  runAiAgent,
  startCodexBrowserLogin,
  startCodexDeviceLogin,
  submitCodexCallbackUrl,
  updateAiSettings,
  type AiAuthMode,
  type ReasoningEffort,
} from './aiService.js';
import {
  startPipelineJob,
  stopPipelineJob,
  type PipelineContainerType,
  type PipelineRunMode,
} from './pipelineRunner.js';
import { startSharedChatJob, stopSharedChatJob } from './chatRunner.js';

export const aiRouter = Router();

aiRouter.get('/settings', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  const settings = getAiSettings();
  const codexStatus = await getCodexLoginStatus();
  res.json({ settings, codexStatus });
});

aiRouter.post('/settings', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const settings = updateAiSettings({
    model: req.body?.model,
    reasoningEffort: req.body?.reasoningEffort as ReasoningEffort | undefined,
    authMode: req.body?.authMode as AiAuthMode | undefined,
    openaiApiKey: req.body?.openaiApiKey,
  });
  const codexStatus = await getCodexLoginStatus();
  res.json({ settings, codexStatus });
});

aiRouter.post('/codex/device-login', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  const session = await startCodexDeviceLogin();
  res.json({ session });
});

aiRouter.get('/codex/device-login/status', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  const session = getDeviceAuthSession();
  const codexStatus = await getCodexLoginStatus();
  res.json({ session, codexStatus });
});

aiRouter.post('/codex/logout', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  await logoutCodex();
  const codexStatus = await getCodexLoginStatus();
  res.json({ codexStatus });
});

aiRouter.post('/codex/browser-login', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  const session = await startCodexBrowserLogin();
  res.json({ session });
});

aiRouter.post('/codex/browser-login/callback', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const callbackUrl = String(req.body?.callbackUrl || '');
    const result = await submitCodexCallbackUrl(callbackUrl);
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '콜백 URL 처리에 실패했습니다.',
    });
  }
});

aiRouter.post('/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });

  try {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      res.status(400).json({ error: '질문이나 지시사항을 입력해주세요.' });
      return;
    }

    const actorLabel = req.user?.displayName || req.user?.username || 'member';
    const result = await runAiAgent({
      prompt,
      chatHistory: Array.isArray(req.body?.history) ? req.body.history : [],
      pageContext: req.body?.pageContext || null,
      allowDbWrite: Boolean(req.body?.allowDbWrite),
      allowWebSearch: Boolean(req.body?.allowWebSearch),
      outputMode: 'text',
      actorLabel,
      sourceTag: 'ai-chat',
      signal: ac.signal,
    });

    if (!res.writableEnded) res.json(result);
  } catch (err) {
    if (res.writableEnded) return;
    res.status(ac.signal.aborted ? 499 : 500).json({
      error: err instanceof Error ? err.message : 'AI 챗봇 실행 중 오류가 발생했습니다.',
    });
  }
});

aiRouter.post('/chat/start', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const chatId = String(req.body?.chatId || '').trim();
    const prompt = String(req.body?.prompt || '').trim();
    if (!chatId) {
      res.status(400).json({ error: '공유 채팅 파일 ID가 필요합니다.' });
      return;
    }
    if (!prompt) {
      res.status(400).json({ error: '질문이나 지시사항을 입력해주세요.' });
      return;
    }

    const actorLabel = req.user?.displayName || req.user?.username || 'member';
    const result = startSharedChatJob({
      chatId,
      prompt,
      history: Array.isArray(req.body?.history) ? req.body.history : [],
      pageContext: req.body?.pageContext || null,
      allowDbWrite: Boolean(req.body?.allowDbWrite),
      allowWebSearch: Boolean(req.body?.allowWebSearch),
      actorLabel,
    });
    res.status(202).json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '공유 AI 채팅 작업 시작 실패',
    });
  }
});

aiRouter.post('/chat/stop', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const chatId = String(req.body?.chatId || '').trim();
  if (!chatId) {
    res.status(400).json({ error: '공유 채팅 파일 ID가 필요합니다.' });
    return;
  }
  const result = stopSharedChatJob(chatId);
  res.json({ ok: true, ...result });
});

aiRouter.post('/pipeline/run-node', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });

  try {
    const prompt = String(req.body?.prompt || '').trim();
    const upstreamInputs = Array.isArray(req.body?.upstreamInputs) ? req.body.upstreamInputs : [];
    const outputMode = req.body?.outputMode === 'image' ? 'image' : 'text';

    if (!prompt && upstreamInputs.length === 0) {
      res.status(400).json({ error: '프롬프트 또는 연결된 입력이 필요합니다.' });
      return;
    }

    const actorLabel = req.user?.displayName || req.user?.username || 'member';
    const result = await runAiAgent({
      prompt: prompt || '전달된 입력 내용을 정리해 출력하세요.',
      inputs: upstreamInputs,
      pageContext: req.body?.pageContext || null,
      allowDbWrite: Boolean(req.body?.allowDbWrite),
      allowWebSearch: Boolean(req.body?.allowWebSearch),
      outputMode,
      actorLabel,
      sourceTag: 'ai-pipeline',
      signal: ac.signal,
    });

    if (!res.writableEnded) res.json(result);
  } catch (err) {
    if (res.writableEnded) return;
    res.status(ac.signal.aborted ? 499 : 500).json({
      error: err instanceof Error ? err.message : 'AI 파이프라인 노드 실행 중 오류가 발생했습니다.',
    });
  }
});

aiRouter.post('/pipeline/start', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const containerType: PipelineContainerType =
      req.body?.containerType === 'pipeline' ? 'pipeline' : 'levelmap';
    const containerId = String(req.body?.containerId || '').trim();
    const modeRaw = String(req.body?.mode || 'all');
    const mode: PipelineRunMode =
      modeRaw === 'only-this' || modeRaw === 'up-to-here' ? modeRaw : 'all';
    const targetNodeId = req.body?.targetNodeId ? String(req.body.targetNodeId) : undefined;

    if (!containerId) {
      res.status(400).json({ error: '대상 보드/파이프라인 ID가 필요합니다.' });
      return;
    }

    const actorLabel = req.user?.displayName || req.user?.username || 'member';
    const result = startPipelineJob({
      containerType,
      containerId,
      mode,
      targetNodeId,
      actorLabel,
    });
    res.status(202).json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'AI 파이프라인 작업 시작 실패',
    });
  }
});

aiRouter.post('/pipeline/stop', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const containerType: PipelineContainerType =
    req.body?.containerType === 'pipeline' ? 'pipeline' : 'levelmap';
  const containerId = String(req.body?.containerId || '').trim();
  if (!containerId) {
    res.status(400).json({ error: '대상 보드/파이프라인 ID가 필요합니다.' });
    return;
  }
  const result = stopPipelineJob(containerType, containerId);
  res.json({ ok: true, ...result });
});

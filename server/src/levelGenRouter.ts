import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from './auth.js';
import {
  DEFAULT_CRITIC_PROMPT,
  DEFAULT_DESIGNER_PROMPT,
  DEFAULT_GM_PROMPT,
  DEFAULT_SOLVER_PROMPT,
  addCandidateComment,
  deleteCandidateComment,
  deleteGeneration,
  deleteSession,
  evolveGenerationPrompts,
  exportCandidateToWorkspace,
  getGenerationLogs,
  listCandidates,
  listGenerations,
  listSessions,
  resumeGenerationBatch,
  startGenerationBatch,
  stopGenerationBatch,
  updateCandidate,
} from './levelGenRunner.js';
import {
  deleteProvider,
  getAgyLoginSession,
  getAgyLoginStatus,
  listAgyModels,
  listModelsForProvider,
  listProviders,
  logoutAgy,
  startAgyLogin,
  submitAgyLoginCode,
  testProviderConnection,
  upsertProvider,
  type ProviderKind,
} from './llmProvider.js';

export const levelGenRouter = Router();

levelGenRouter.get('/defaults', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    designerPrompt: DEFAULT_DESIGNER_PROMPT,
    solverPrompt: DEFAULT_SOLVER_PROMPT,
    criticPrompt: DEFAULT_CRITIC_PROMPT,
    gmPrompt: DEFAULT_GM_PROMPT,
  });
});

// LLM Providers
levelGenRouter.get('/providers', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ providers: listProviders() });
});

levelGenRouter.post('/providers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const kindRaw = String(req.body?.kind || 'openai_compat');
    const kind: ProviderKind =
      kindRaw === 'codex' || kindRaw === 'agy' ? kindRaw : 'openai_compat';
    const provider = upsertProvider({
      id: req.body?.id ? String(req.body.id) : undefined,
      name: String(req.body?.name || ''),
      kind,
      baseUrl: req.body?.baseUrl !== undefined ? String(req.body.baseUrl) : undefined,
      apiKey: req.body?.apiKey !== undefined ? String(req.body.apiKey) : undefined,
      clearApiKey: Boolean(req.body?.clearApiKey),
      defaultModel: req.body?.defaultModel !== undefined ? String(req.body.defaultModel) : undefined,
      effort: req.body?.effort !== undefined ? String(req.body.effort) : undefined,
    });
    res.json({ provider });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '프로바이더 저장 실패' });
  }
});

levelGenRouter.delete('/providers/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = deleteProvider(String(req.params.id || ''));
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '프로바이더 삭제 실패' });
  }
});

levelGenRouter.post('/providers/:id/test', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const result = await testProviderConnection(String(req.params.id || ''));
  res.json(result);
});

levelGenRouter.get('/providers/:id/models', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const models = await listModelsForProvider(String(req.params.id || ''));
  res.json({ models });
});

// Antigravity CLI (agy) Auth
levelGenRouter.get('/agy/status', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  const agyStatus = await getAgyLoginStatus();
  res.json({ agyStatus, session: getAgyLoginSession() });
});

levelGenRouter.post('/agy/login', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await startAgyLogin();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'AGY 로그인 시작 실패' });
  }
});

levelGenRouter.post('/agy/login/code', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await submitAgyLoginCode(String(req.body?.code || ''));
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'AGY 코드 제출 실패' });
  }
});

levelGenRouter.post('/agy/logout', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  const agyStatus = await logoutAgy();
  res.json({ agyStatus });
});

levelGenRouter.get('/agy/models', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  const models = await listAgyModels();
  res.json({ models });
});

// Sessions
levelGenRouter.get('/sessions', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ sessions: listSessions() });
});

levelGenRouter.delete('/sessions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(deleteSession(String(req.params.id || '')));
});

// Generations
levelGenRouter.get('/generations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const sessionId = req.query?.sessionId ? String(req.query.sessionId) : undefined;
  res.json({ generations: listGenerations(sessionId) });
});

levelGenRouter.post('/generations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const createdBy = req.user?.displayName || req.user?.username || 'member';
    const result = startGenerationBatch({
      sessionId: req.body?.sessionId ? String(req.body.sessionId) : undefined,
      sessionName: req.body?.sessionName ? String(req.body.sessionName) : undefined,
      mode: req.body?.mode === 'refine' ? 'refine' : 'fresh',
      roundNote: req.body?.roundNote ? String(req.body.roundNote) : '',
      targetCount: Number(req.body?.targetCount || 10),
      concurrency: Number(req.body?.concurrency || 2),
      designerPrompt: String(req.body?.designerPrompt || DEFAULT_DESIGNER_PROMPT),
      solverPrompt: String(req.body?.solverPrompt || DEFAULT_SOLVER_PROMPT),
      criticPrompt: String(req.body?.criticPrompt || DEFAULT_CRITIC_PROMPT),
      gmPrompt: String(req.body?.gmPrompt || DEFAULT_GM_PROMPT),
      designerProviderId: String(req.body?.designerProviderId || 'codex-default'),
      designerModel: String(req.body?.designerModel || ''),
      solverProviderId: String(req.body?.solverProviderId || 'codex-default'),
      solverModel: String(req.body?.solverModel || ''),
      criticProviderId: String(req.body?.criticProviderId || 'codex-default'),
      criticModel: String(req.body?.criticModel || ''),
      evolverProviderId: String(req.body?.evolverProviderId || ''),
      evolverModel: String(req.body?.evolverModel || ''),
      gmProviderId: String(req.body?.gmProviderId || ''),
      gmModel: String(req.body?.gmModel || ''),
      designerPool: Array.isArray(req.body?.designerPool) ? req.body.designerPool : undefined,
      solverPool: Array.isArray(req.body?.solverPool) ? req.body.solverPool : undefined,
      criticPool: Array.isArray(req.body?.criticPool) ? req.body.criticPool : undefined,
      docIds: Array.isArray(req.body?.docIds) ? req.body.docIds.map(String) : undefined,
      parentGenerationId: req.body?.parentGenerationId ? String(req.body.parentGenerationId) : null,
      evolutionNotes: String(req.body?.evolutionNotes || ''),
      createdBy,
    });
    res.status(202).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '세대 양산 시작 실패' });
  }
});

levelGenRouter.post('/generations/:id/stop', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = stopGenerationBatch(String(req.params.id || ''));
  res.json(result);
});

levelGenRouter.post('/generations/:id/resume', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = resumeGenerationBatch(String(req.params.id || ''), '사용자 수동 이어하기');
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '이어하기 실패' });
  }
});

levelGenRouter.get('/generations/:id/logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ logs: getGenerationLogs(String(req.params.id || '')) });
});

levelGenRouter.delete('/generations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = deleteGeneration(String(req.params.id || ''));
  res.json(result);
});

levelGenRouter.post('/generations/:id/evolve', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await evolveGenerationPrompts({
      generationId: String(req.params.id || ''),
      designerFeedback: String(req.body?.designerFeedback || ''),
      solverFeedback: String(req.body?.solverFeedback || ''),
      criticFeedback: String(req.body?.criticFeedback || ''),
      evolverProviderId: req.body?.evolverProviderId ? String(req.body.evolverProviderId) : undefined,
      evolverModel: req.body?.evolverModel ? String(req.body.evolverModel) : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '프롬프트 진화 실패' });
  }
});

// Candidates & Comments
levelGenRouter.get('/generations/:id/candidates', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ candidates: listCandidates(String(req.params.id || '')) });
});

levelGenRouter.patch('/candidates/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const candidate = updateCandidate(String(req.params.id || ''), {
      decision: req.body?.decision,
      hallOfFame: req.body?.hallOfFame,
      hallCategory: req.body?.hallCategory,
      humanSummary: req.body?.humanSummary,
      critic: req.body?.critic,
    });
    res.json({ candidate });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '후보 수정 실패' });
  }
});

levelGenRouter.post('/candidates/:id/comments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const paneRaw = String(req.body?.pane || 'problem');
    const pane = paneRaw === 'solver' || paneRaw === 'critic' ? paneRaw : 'problem';
    const quote = String(req.body?.quote || '');
    const commentText = String(req.body?.comment || '').trim();
    if (!commentText) {
      res.status(400).json({ error: '댓글 내용을 입력해주세요.' });
      return;
    }
    const comment = addCandidateComment({
      candidateId: String(req.params.id || ''),
      pane,
      quote,
      comment: commentText,
      author: req.user?.displayName || req.user?.username || 'member',
    });
    res.json({ comment });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '댓글 저장 실패' });
  }
});

levelGenRouter.delete('/comments/:commentId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(deleteCandidateComment(String(req.params.commentId || '')));
});

levelGenRouter.post('/candidates/:id/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = exportCandidateToWorkspace({
      candidateId: String(req.params.id || ''),
      selectedNewItems: Array.isArray(req.body?.selectedNewItems) ? req.body.selectedNewItems : [],
      selectedNewAttributes: Array.isArray(req.body?.selectedNewAttributes)
        ? req.body.selectedNewAttributes
        : [],
      selectedNewActions: Array.isArray(req.body?.selectedNewActions)
        ? req.body.selectedNewActions
        : [],
      actorLabel: req.user?.displayName || req.user?.username || 'member',
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '레벨디자인 파일 내보내기 실패' });
  }
});

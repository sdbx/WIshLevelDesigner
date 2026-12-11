import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from './auth.js';
import { db, type HistoryRow } from './db.js';
import { insertHistoryRow, restoreDocFromState } from './yjsServer.js';

export function createHistorySnapshot(actor: string, source: string, summary: string): string {
  return insertHistoryRow(actor, source, summary);
}

export const historyRouter = Router();

historyRouter.get('/', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      'SELECT id, actor, source, summary, created_at FROM workspace_history ORDER BY created_at DESC LIMIT 80'
    )
    .all() as unknown as Array<Omit<HistoryRow, 'state'>>;

  res.json({ history: rows });
});

historyRouter.post('/checkpoint', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const summary = String(req.body?.summary || '수동 체크포인트').trim() || '수동 체크포인트';
  const actor = req.user?.displayName || req.user?.username || 'member';
  const id = createHistorySnapshot(actor, 'manual', summary);
  res.status(201).json({ id, actor, source: 'manual', summary });
});

historyRouter.post('/:id/rollback', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const targetId = String(req.params.id || '');
  const row = db
    .prepare('SELECT * FROM workspace_history WHERE id = ?')
    .get(targetId) as unknown as HistoryRow | undefined;

  if (!row) {
    res.status(404).json({ error: '해당 히스토리 스냅샷을 찾을 수 없습니다.' });
    return;
  }

  const actor = req.user?.displayName || req.user?.username || 'member';
  const preBackupId = createHistorySnapshot(
    actor,
    'pre-rollback',
    `롤백 전 자동 백업 (복원 대상: ${row.summary})`
  );

  restoreDocFromState(new Uint8Array(row.state));

  res.json({
    ok: true,
    restoredId: row.id,
    restoredSummary: row.summary,
    preBackupId,
  });
});

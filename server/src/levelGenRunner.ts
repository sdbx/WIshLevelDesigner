import { v4 as uuidv4 } from 'uuid';
import { db } from './db.js';
import { createHistorySnapshot } from './history.js';
import { callProviderLlm, extractJsonObject } from './llmProvider.js';
import {
  getLiveDoc,
  getWorkspaceSnapshotJson,
  writeLevelMapEntitiesFromRecord,
} from './yjsServer.js';

export const DEFAULT_DESIGNER_PROMPT = `당신은 WishWalk의 대담한 수석 레벨 디자이너입니다.
무난하고 안전한 70점짜리 퍼즐보다, 실패 위험이 있더라도 플레이어의 뒤통수를 치는 95점짜리 독창적 아이디어를 시도하세요. (양치기 파이프라인이므로 저점은 평가기가 걸러냅니다. 당신의 역할은 오직 고점 극대화입니다.)

창작 레시피:
1. **핵심 역설 착상**: 상식적으로 불가능하거나 모순처럼 보이는 장면·딜레마 하나를 먼저 떠올리세요.
2. **"아하!" 전환 설계**: 게임의 핵심 시스템(소원, 관계·규칙 변형, 공간 연결)을 의외의 각도로 비틀어 그 모순이 한 번에 뒤집히는 결정적 깨달음을 만드세요.
3. **최소 공간과 선명한 대비**: 발상이 가장 강렬하게 드러나는 최소한의 방, 오브젝트, 행동 전후의 대비만 남기세요.

기존 DB를 창의적으로 재해석해 쓰되, 핵심 아이디어를 살리는 데 꼭 필요한 신규 요소는 \`proposedNewDb\`에 자유롭게 제안하세요.`;

export const DEFAULT_SOLVER_PROMPT = `당신은 이 레벨에 처음 진입한 실제 플레이어(독립 검증용 풀이기)입니다.
제작자의 의도된 해법은 주어지지 않습니다. 오직 눈앞의 레벨 서술, 관찰 가능한 단서, 구역/방, 사용 가능한 아이템·속성·행위만 보고 순차적으로 [관찰 → 가설 → 행동 → 결과]를 기록하세요.

플레이 원칙:
- 제작자 의도를 미리 짐작하지 말고, 실제 플레이어가 납득하고 떠올릴 수 있는 행동만 시도하세요.
- 근거가 부족해 찍어야 하는 지점, 자연스럽게 다음 가설이 이어지지 않는 지점, 반대로 너무 뻔해서 발견의 쾌감이 없는 지점을 \`frictionPoints\`에 솔직하게 적으세요.`;

export const DEFAULT_CRITIC_PROMPT = `당신은 WishWalk의 냉철한 레벨디자인 리뷰어(평가기)이자 저점 필터링 전담 심사관입니다.
제작기의 과감한 시도를 보호하되, 무난하고 지루한 설계나 실제 구현이 불가능한 결함은 엄격하게 걸러내세요. 레벨 설계, 제작자 의도, 독립 풀이기의 사고 과정을 교차 대조해 점수(0~100)와 구체적인 개선 포인트를 도출하세요.

심사 기준:
1. **고점 잠재력 ("아하!" 충격과 독창성)**: 안전하고 뻔한 70점짜리 퍼즐보다, 발상의 전환이 강렬하고 게임 핵심 재미(소원/관계 비틀기)가 살아있는 레벨을 높게 평가하세요.
2. **저점 필터링 (엄격 QA)**: 세계관/엔진 규칙 위반, 소프트락, 우회 해법으로 기믹이 무력화되는 누수, DB 누락·불일치·장식용 미사용 요소, 구현 불가능한 묘사를 철저히 잡아 감점하세요.
3. **공정성과 발견 경험**: 풀이기가 억지 추측 없이 단서만으로 스스로 깨달을 수 있는지, 지나치게 직설적인 스포일러나 불친절한 찍기 구간이 없는지 판별하세요.
- 문제/강점 카테고리를 1~4개의 짧은 한국어 태그로 요약하고 개별 비평 항목을 작성하세요.`;

const CREATIVE_LENSES = [
  '원인과 결과의 순서 뒤집기: 결과처럼 보이는 상태를 먼저 바꾸면 원인이 따라오는 구조',
  '목표와 장애물의 동일시: 플레이어가 피하거나 없애려던 대상이 곧 해법의 핵심이 되는 구조',
  '역할 교환: 관찰자와 대상, 열쇠와 잠금, 출발점과 목적지의 관계를 뒤바꾸는 발상',
  '소원의 부작용 활용: 원하던 효과의 "대가"나 "예상 못한 부작용"을 의도적으로 이용하는 발상',
  '기준점 이동: 같은 오브젝트가 아니라 그것을 바라보는 기준/소유/소속을 옮기는 발상',
  '비대칭 규칙: 한쪽 방향으로만 작동하는 규칙의 모순을 꿰뚫는 설계',
  '결핍을 자원으로 쓰기: 무언가를 얻는 대신 비우거나 잃거나 없애야 열리는 역발상',
  '오해 유도 후 반전: 처음 세운 합리적 가설이 깔끔하게 깨지며 진짜 규칙이 드러나는 구조',
  '중첩된 스케일: 작은 방 안의 관계 변화가 더 큰 공간 전체의 관계에 반영되는 구조',
  '자기 참조: 규칙을 적용하는 행위 자체가 그 규칙의 대상이 되는 재귀적 퍼즐',
  '제약의 전염: 한 대상이 가진 상태나 금기를 다른 대상으로 옮기며 돌파하는 구조',
  '기억과 흔적: 지금 눈앞에 없는 이전 상태의 흔적을 매개로 관계를 다시 묶는 설계',
  '과잉 충족의 딜레마: 조건을 만족시키는 것 자체가 오히려 길을 막아 조건의 의미를 다시 묻는 구조',
  '경계 흐리기: 서로 분리되어 있다고 믿었던 두 구역·대상의 경계를 하나로 취급하는 발상',
  '거짓된 선택지 통합: 둘 중 하나만 고를 수 있어 보이는 딜레마에서 제3의 관계를 만들어내는 구조',
  '최소 개입의 미학: 오브젝트 2~3개와 단일 소원 변주만으로 강렬한 깨달음을 주는 극단적 압축 설계',
];

export interface ProviderSlot {
  providerId: string;
  model?: string;
}

interface SessionRow {
  id: string;
  name: string;
  created_by: string;
  created_at: string;
}

export interface SessionRecord {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  generationCount: number;
  latestGenNumber: number;
}

interface GenerationRow {
  id: string;
  session_id?: string;
  mode?: string;
  number: number;
  status: string;
  target_count: number;
  completed_count: number;
  passed_count: number;
  failed_count: number;
  concurrency: number;
  designer_prompt: string;
  solver_prompt: string;
  critic_prompt: string;
  designer_provider_id: string;
  designer_model: string;
  solver_provider_id: string;
  solver_model: string;
  critic_provider_id: string;
  critic_model: string;
  evolver_provider_id: string;
  evolver_model: string;
  designer_pool_json?: string;
  solver_pool_json?: string;
  critic_pool_json?: string;
  doc_ids_json?: string;
  parent_generation_id: string | null;
  evolution_notes: string;
  created_by: string;
  created_at: string;
}

interface CandidateRow {
  id: string;
  generation_id: string;
  idx: number;
  status: string;
  title: string;
  concept: string;
  design_json: string;
  solver_json: string;
  critic_json: string;
  score: number;
  passed_stage1: number;
  categories_json: string;
  decision: string;
  hall_of_fame: number;
  hall_category: string;
  human_summary: string;
  parent_candidate_id?: string | null;
  lineage_id?: string;
  prev_score?: number | null;
  change_note?: string;
  exported_room_id: string | null;
  exported_map_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface CommentRow {
  id: string;
  candidate_id: string;
  pane: string;
  quote: string;
  comment: string;
  author: string;
  created_at: string;
}

export interface GenerationLogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error';
  candIdx?: number;
  stage?: string;
  message: string;
}

const activeGenerations = new Map<string, AbortController>();
const generationLogs = new Map<string, GenerationLogEntry[]>();

function appendGenLog(
  genId: string,
  level: 'info' | 'warn' | 'error',
  message: string,
  candIdx?: number,
  stage?: string
): void {
  const list = generationLogs.get(genId) || [];
  list.push({
    ts: new Date().toISOString(),
    level,
    candIdx,
    stage,
    message,
  });
  if (list.length > 250) {
    list.splice(0, list.length - 250);
  }
  generationLogs.set(genId, list);
}

export function getGenerationLogs(genId: string): GenerationLogEntry[] {
  return generationLogs.get(genId) || [];
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export function clearStaleGenerations(): void {
  const now = new Date().toISOString();
  const affectedRows = db
    .prepare(
      `SELECT DISTINCT generation_id FROM level_gen_candidates WHERE status = 'running'`
    )
    .all() as unknown as Array<{ generation_id: string }>;

  db.prepare(
    `UPDATE level_gen_generations SET status = 'stopped' WHERE status = 'running'`
  ).run();
  db.prepare(
    `UPDATE level_gen_candidates
     SET status = 'failed',
         error_message = '서버 재시작/배포로 인해 중단되었습니다. 새 세대를 시작해주세요.',
         updated_at = ?
     WHERE status = 'running'`
  ).run(now);

  for (const row of affectedRows) {
    refreshGenerationCounters(row.generation_id);
  }
}

export function listSessions(): SessionRecord[] {
  const rows = db
    .prepare('SELECT * FROM level_gen_sessions ORDER BY created_at DESC')
    .all() as unknown as SessionRow[];

  const statRows = db
    .prepare(
      `SELECT session_id, COUNT(*) AS cnt, MAX(number) AS max_num
       FROM level_gen_generations
       GROUP BY session_id`
    )
    .all() as unknown as Array<{ session_id: string; cnt: number; max_num: number | null }>;
  const statMap = new Map(statRows.map((s) => [s.session_id, s]));

  return rows.map((r) => {
    const st = statMap.get(r.id);
    return {
      id: r.id,
      name: r.name,
      createdBy: r.created_by,
      createdAt: r.created_at,
      generationCount: st?.cnt || 0,
      latestGenNumber: st?.max_num || 0,
    };
  });
}

export function createSession(name: string, createdBy: string): SessionRecord {
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM level_gen_sessions')
    .get() as { cnt: number };
  const id = `lgs-${uuidv4().slice(0, 8)}`;
  const cleanName = (name || '').trim() || `세션 #${(countRow?.cnt || 0) + 1}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO level_gen_sessions (id, name, created_by, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(id, cleanName, createdBy || 'member', now);
  return {
    id,
    name: cleanName,
    createdBy: createdBy || 'member',
    createdAt: now,
    generationCount: 0,
    latestGenNumber: 0,
  };
}

export function deleteSession(sessionId: string): { deleted: boolean } {
  const genRows = db
    .prepare('SELECT id FROM level_gen_generations WHERE session_id = ?')
    .all(sessionId) as unknown as Array<{ id: string }>;
  for (const g of genRows) {
    deleteGeneration(g.id);
  }
  db.prepare('DELETE FROM level_gen_sessions WHERE id = ?').run(sessionId);
  return { deleted: true };
}

export function listGenerations(sessionId?: string) {
  const rows = sessionId
    ? (db
        .prepare(
          'SELECT * FROM level_gen_generations WHERE session_id = ? ORDER BY number DESC, created_at DESC'
        )
        .all(sessionId) as unknown as GenerationRow[])
    : (db
        .prepare('SELECT * FROM level_gen_generations ORDER BY created_at DESC, number DESC')
        .all() as unknown as GenerationRow[]);

  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id || '',
    mode: r.mode === 'refine' ? ('refine' as const) : ('fresh' as const),
    number: r.number,
    status: activeGenerations.has(r.id) ? 'running' : r.status,
    targetCount: r.target_count,
    completedCount: r.completed_count,
    passedCount: r.passed_count,
    failedCount: r.failed_count,
    concurrency: r.concurrency,
    designerPrompt: r.designer_prompt,
    solverPrompt: r.solver_prompt,
    criticPrompt: r.critic_prompt,
    designerProviderId: r.designer_provider_id,
    designerModel: r.designer_model,
    solverProviderId: r.solver_provider_id,
    solverModel: r.solver_model,
    criticProviderId: r.critic_provider_id,
    criticModel: r.critic_model,
    evolverProviderId: r.evolver_provider_id,
    evolverModel: r.evolver_model,
    designerPool: safeParseJson<ProviderSlot[]>(r.designer_pool_json || '[]', []),
    solverPool: safeParseJson<ProviderSlot[]>(r.solver_pool_json || '[]', []),
    criticPool: safeParseJson<ProviderSlot[]>(r.critic_pool_json || '[]', []),
    docIds: safeParseJson<string[]>(r.doc_ids_json || '[]', []),
    parentGenerationId: r.parent_generation_id,
    evolutionNotes: r.evolution_notes,
    createdBy: r.created_by,
    createdAt: r.created_at,
  }));
}

export function listCandidates(generationId: string) {
  const rows = db
    .prepare(
      'SELECT * FROM level_gen_candidates WHERE generation_id = ? ORDER BY score DESC, idx ASC'
    )
    .all(generationId) as unknown as CandidateRow[];

  const commentRows = db
    .prepare(
      `SELECT c.* FROM level_gen_comments c
       INNER JOIN level_gen_candidates lc ON lc.id = c.candidate_id
       WHERE lc.generation_id = ?
       ORDER BY c.created_at ASC`
    )
    .all(generationId) as unknown as CommentRow[];

  const commentMap = new Map<string, CommentRow[]>();
  for (const cm of commentRows) {
    const arr = commentMap.get(cm.candidate_id) || [];
    arr.push(cm);
    commentMap.set(cm.candidate_id, arr);
  }

  return rows.map((r) => ({
    id: r.id,
    generationId: r.generation_id,
    idx: r.idx,
    status: r.status,
    title: r.title,
    concept: r.concept,
    design: safeParseJson<Record<string, unknown>>(r.design_json, {}),
    solver: safeParseJson<Record<string, unknown>>(r.solver_json, {}),
    critic: safeParseJson<Record<string, unknown>>(r.critic_json, {}),
    score: r.score,
    passedStage1: Boolean(r.passed_stage1),
    categories: safeParseJson<string[]>(r.categories_json, []),
    decision: r.decision === 'discarded' ? 'discarded' : 'accepted',
    hallOfFame: Boolean(r.hall_of_fame),
    hallCategory: r.hall_category || '',
    humanSummary: r.human_summary || '',
    parentCandidateId: r.parent_candidate_id || null,
    lineageId: r.lineage_id || r.id,
    prevScore: r.prev_score !== undefined && r.prev_score !== null ? Number(r.prev_score) : null,
    changeNote: r.change_note || '',
    exportedRoomId: r.exported_room_id,
    exportedMapId: r.exported_map_id,
    errorMessage: r.error_message,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    comments: (commentMap.get(r.id) || []).map((c) => ({
      id: c.id,
      candidateId: c.candidate_id,
      pane: c.pane,
      quote: c.quote,
      comment: c.comment,
      author: c.author,
      createdAt: c.created_at,
    })),
  }));
}

function stripHtmlForPrompt(raw: string, lookupName: (type: string, id: string) => string): string {
  if (!raw) return '';
  return raw
    .replace(/<span\b[^>]*data-entity-type=["']([^"']+)["'][^>]*data-entity-id=["']([^"']+)["'][^>]*>\s*<\/span>/gi, (_m, t: string, id: string) => lookupName(t, id))
    .replace(/\[\[(item|attr|action|room):([^\]]+)\]\]/g, (_m, t: string, id: string) => lookupName(t, id))
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildWorkspaceDbBrief(docIds?: string[]): string {
  const snap = getWorkspaceSnapshotJson();
  const fmt = (col: string, fields: (v: Record<string, unknown>) => string) => {
    const vals = Object.values(snap[col] || {}) as Array<Record<string, unknown>>;
    if (vals.length === 0) return '(없음)';
    return vals
      .slice(0, 60)
      .map((v) => `- ${fields(v)}`)
      .join('\n');
  };

  const lookupName = (type: string, id: string): string => {
    const col = type === 'attr' ? 'attributes' : type === 'action' ? 'actions' : type === 'room' ? 'rooms' : 'items';
    const rec = snap[col]?.[id] as Record<string, unknown> | undefined;
    return rec?.name ? String(rec.name) : id;
  };

  const parts = [
    '[현재 등록된 속성 DB]',
    fmt('attributes', (a) => `[${a.id}] ${a.name} (${a.type}): ${String(a.description || '').slice(0, 80)}`),
    '',
    '[현재 등록된 아이템 DB]',
    fmt('items', (it) => `[${it.id}] ${it.name} (가치 ${it.value}): ${String(it.description || '').slice(0, 100)}`),
    '',
    '[현재 등록된 행위 DB]',
    fmt('actions', (ac) => `[${ac.id}] ${ac.name} (${ac.category}): ${String(ac.description || '').slice(0, 100)}`),
    '',
    '[현재 등록된 방 DB (참고용)]',
    fmt('rooms', (rm) => `[${rm.id}] ${rm.name}: ${String(rm.description || '').slice(0, 80)}`),
  ];

  if (docIds && docIds.length > 0) {
    const docsMap = snap.ideaDocs || {};
    const filesMap = snap.files || {};
    const docSections: string[] = [];
    for (const dId of docIds) {
      const rec = docsMap[dId] as { content?: string } | undefined;
      if (!rec?.content) continue;
      const fileRec = filesMap[dId] as { name?: string } | undefined;
      const cleaned = stripHtmlForPrompt(String(rec.content), lookupName).slice(0, 3500);
      if (cleaned) {
        docSections.push(`### 문서: ${fileRec?.name || dId}\n${cleaned}`);
      }
    }
    if (docSections.length > 0) {
      parts.push('', '[참고 컨셉 / 아이디어 문서]', docSections.join('\n\n'));
    }
  }

  return parts.join('\n');
}

function refreshGenerationCounters(genId: string): void {
  const stats = db
    .prepare(
      `SELECT
         COUNT(*) AS done_cnt,
         SUM(CASE WHEN passed_stage1 = 1 THEN 1 ELSE 0 END) AS pass_cnt,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS fail_cnt
       FROM level_gen_candidates
       WHERE generation_id = ? AND status IN ('done', 'failed')`
    )
    .get(genId) as { done_cnt: number; pass_cnt: number | null; fail_cnt: number | null };

  db.prepare(
    `UPDATE level_gen_generations
     SET completed_count = ?, passed_count = ?, failed_count = ?
     WHERE id = ?`
  ).run(stats.done_cnt || 0, stats.pass_cnt || 0, stats.fail_cnt || 0, genId);
}

async function runSingleCandidatePipeline(
  gen: GenerationRow,
  idx: number,
  dbBrief: string,
  signal: AbortSignal
): Promise<void> {
  const candId = `cand-${uuidv4().slice(0, 10)}`;
  const now = new Date().toISOString();
  let currentStage = '1/3 제작기';

  const pickSlot = (poolJson: string | undefined, fbId: string, fbModel: string): ProviderSlot => {
    const pool = safeParseJson<ProviderSlot[]>(poolJson || '[]', []).filter((s) => s?.providerId);
    if (pool.length > 0) {
      return pool[(idx - 1) % pool.length];
    }
    return { providerId: fbId, model: fbModel };
  };

  const designerSlot = pickSlot(gen.designer_pool_json, gen.designer_provider_id, gen.designer_model);
  const solverSlot = pickSlot(gen.solver_pool_json, gen.solver_provider_id, gen.solver_model);
  const criticSlot = pickSlot(gen.critic_pool_json, gen.critic_provider_id, gen.critic_model);

  const slotLabel = (s: ProviderSlot) => `${s.providerId}${s.model ? ` (${s.model})` : ''}`;

  db.prepare(
    `INSERT INTO level_gen_candidates
     (id, generation_id, idx, status, title, concept, lineage_id, created_at, updated_at)
     VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?)`
  ).run(
    candId,
    gen.id,
    idx,
    `후보 #${idx} · [1/3] 제작기 실행 중...`,
    `프로바이더: ${slotLabel(designerSlot)}`,
    candId,
    now,
    now
  );

  try {
    // Stage 1: Designer (Prose / Narrative based)
    const designerSys = [
      gen.designer_prompt,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify({
        title: '레벨/퍼즐 제목',
        concept: '한 줄 핵심 컨셉',
        narrative: '레벨디자인 전체 서술 (공간 묘사, 분위기, 배치된 오브젝트와 기믹, 플레이어 동선 및 상호작용 흐름을 자연스럽게 서술)',
        clues: ['플레이어가 관찰할 수 있는 핵심 단서 1', '단서 2'],
        roomsSummary: [{ name: '구역/방 이름', role: '역할 (예: 진입/단서/결승)', description: '서술 요약' }],
        usedExistingDb: {
          items: ['기존 아이템 이름 또는 ID'],
          attributes: ['기존 속성 이름 또는 ID'],
          actions: ['기존 행위 이름 또는 ID'],
          rooms: ['참고/연결 방 이름'],
        },
        proposedNewDb: {
          items: [{ name: '신규 아이템명', value: 20, description: '설명' }],
          attributes: [{ name: '신규 속성명', type: 'tag', description: '설명' }],
          actions: [{ name: '신규 행위명', category: '퍼즐', description: '설명' }],
          rooms: [{ name: '신규 방/구역명', description: '설명' }],
        },
        intendedSolution: {
          summary: '의도된 해법 요약',
          steps: ['1단계...', '2단계...'],
        },
      }),
    ].join('\n');

    const creativeLens = CREATIVE_LENSES[(idx - 1 + gen.number * 5) % CREATIVE_LENSES.length];
    const designerUser = [
      dbBrief,
      '',
      `세대: Gen ${gen.number} / 후보 번호: #${idx}`,
      `[이번 후보의 창의적 렌즈 (영감용 — 자유롭게 비틀거나 무시해도 됨)]`,
      creativeLens,
      '',
      '무난하고 안전한 해법보다 강렬한 "아하!" 순간이 있는 새로운 서술형 레벨디자인 1건을 JSON으로 작성하세요.',
    ].join('\n');

    appendGenLog(gen.id, 'info', `제작기(Designer) 호출 시작 — ${slotLabel(designerSlot)}`, idx, '1/3 제작기');
    const designerRaw = await callProviderLlm({
      providerId: designerSlot.providerId,
      modelOverride: designerSlot.model || undefined,
      temperature: 0.95,
      systemPrompt: designerSys,
      userPrompt: designerUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '1/3 제작기'),
    });
    const designObj: Record<string, unknown> = extractJsonObject(designerRaw) || {
      title: `후보 #${idx}`,
      concept: designerRaw.slice(0, 120),
      narrative: designerRaw,
      clues: [],
      roomsSummary: [],
      usedExistingDb: { items: [], attributes: [], actions: [], rooms: [] },
      proposedNewDb: { items: [], attributes: [], actions: [], rooms: [] },
      intendedSolution: { summary: '(파싱 실패)', steps: [] },
    };
    designObj._meta = {
      designer: slotLabel(designerSlot),
      solver: slotLabel(solverSlot),
      critic: slotLabel(criticSlot),
    };

    // Persist Stage 1 immediately so Pane 1 is visible while Solver runs
    currentStage = '2/3 풀이기';
    db.prepare(
      `UPDATE level_gen_candidates
       SET title = ?,
           concept = ?,
           design_json = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      String(designObj.title || `후보 #${idx}`),
      `[2/3 풀이기 실행 중] ${String(designObj.concept || '')}`,
      JSON.stringify(designObj),
      new Date().toISOString(),
      candId
    );

    // Stage 2: Independent Solver (WITHOUT intendedSolution!)
    const problemWithoutSolution = {
      title: designObj.title,
      concept: designObj.concept,
      narrative: designObj.narrative || designObj.roomDescription || '',
      clues: designObj.clues || [],
      roomsSummary: designObj.roomsSummary || [],
      availableExistingDb: designObj.usedExistingDb || {},
      availableNewObjects: designObj.proposedNewDb || {},
    };

    const solverSys = [
      gen.solver_prompt,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify({
        canSolveNaturally: true,
        naturalnessReason: '자연스럽게 풀 수 있는지/왜 어색한지 근거',
        steps: [
          {
            stepNumber: 1,
            observedCue: '방에서 본 단서',
            thoughtProcess: '플레이어가 한 생각/가설',
            actionTaken: '취한 행동',
            result: '행동의 결과',
          },
        ],
        finalSolution: '최종 도출한 풀이',
        frictionPoints: ['막히거나 어색했던 지점'],
      }),
    ].join('\n');

    const solverUser = [
      dbBrief,
      '',
      '[검증할 문제 상황 (의도된 해법은 숨겨져 있음)]',
      JSON.stringify(problemWithoutSolution, null, 2),
    ].join('\n');

    appendGenLog(gen.id, 'info', `독립 풀이기(Solver) 호출 시작 — ${slotLabel(solverSlot)}`, idx, '2/3 풀이기');
    const solverRaw = await callProviderLlm({
      providerId: solverSlot.providerId,
      modelOverride: solverSlot.model || undefined,
      temperature: 0.35,
      systemPrompt: solverSys,
      userPrompt: solverUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '2/3 풀이기'),
    });
    const solverObj = extractJsonObject(solverRaw) || {
      canSolveNaturally: false,
      naturalnessReason: '풀이기 JSON 파싱 실패',
      steps: [],
      finalSolution: solverRaw,
      frictionPoints: ['응답 형식이 JSON이 아닙니다.'],
    };

    // Persist Stage 2 immediately so Pane 2 is visible while Critic runs
    currentStage = '3/3 평가기';
    db.prepare(
      `UPDATE level_gen_candidates
       SET concept = ?,
           solver_json = ?,
           passed_stage1 = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      `[3/3 평가기 실행 중] ${String(designObj.concept || '')}`,
      JSON.stringify(solverObj),
      Boolean(solverObj.canSolveNaturally) ? 1 : 0,
      new Date().toISOString(),
      candId
    );

    // Stage 3: Critic
    const criticSys = [
      gen.critic_prompt,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify({
        score: 72,
        summary: '전체 평가 요약 (2~3문장)',
        categories: ['1차원적 풀이', '단서 부족'],
        critiques: [
          {
            id: 'c1',
            category: '사고 깊이',
            severity: 'major',
            title: '짧은 문제 제목',
            detail: '문제 설명과 개선 방향',
          },
        ],
      }),
    ].join('\n');

    const criticUser = [
      '[레벨디자인 전체 (의도된 해법 포함)]',
      JSON.stringify(designObj, null, 2),
      '',
      '[독립 풀이기 사고 과정 및 결과]',
      JSON.stringify(solverObj, null, 2),
    ].join('\n');

    appendGenLog(gen.id, 'info', `평가기(Critic) 호출 시작 — ${slotLabel(criticSlot)}`, idx, '3/3 평가기');
    const criticRaw = await callProviderLlm({
      providerId: criticSlot.providerId,
      modelOverride: criticSlot.model || undefined,
      temperature: 0.4,
      systemPrompt: criticSys,
      userPrompt: criticUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '3/3 평가기'),
    });
    const criticObj = extractJsonObject(criticRaw) || {
      score: 50,
      summary: criticRaw.slice(0, 300),
      categories: ['파싱 확인 필요'],
      critiques: [],
    };

    const rawCritiques = Array.isArray(criticObj.critiques) ? criticObj.critiques : [];
    const normalizedCritiques = rawCritiques.map((c, ci) => {
      const rec = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      return {
        id: String(rec.id || `c${ci + 1}`),
        category: String(rec.category || '일반'),
        severity: String(rec.severity || 'minor'),
        title: String(rec.title || `피드백 #${ci + 1}`),
        detail: String(rec.detail || ''),
        vote: null as 'up' | 'down' | null,
        humanReply: '',
      };
    });
    criticObj.critiques = normalizedCritiques;

    const score = Math.max(0, Math.min(100, Number(criticObj.score) || 0));
    const passed = Boolean(solverObj.canSolveNaturally) ? 1 : 0;
    const categories = Array.isArray(criticObj.categories)
      ? criticObj.categories.map((x) => String(x)).filter(Boolean)
      : [];

    db.prepare(
      `UPDATE level_gen_candidates
       SET status = 'done',
           title = ?,
           concept = ?,
           design_json = ?,
           solver_json = ?,
           critic_json = ?,
           score = ?,
           passed_stage1 = ?,
           categories_json = ?,
           error_message = NULL,
           updated_at = ?
       WHERE id = ?`
    ).run(
      String(designObj.title || `후보 #${idx}`),
      String(designObj.concept || ''),
      JSON.stringify(designObj),
      JSON.stringify(solverObj),
      JSON.stringify(criticObj),
      score,
      passed,
      JSON.stringify(categories),
      new Date().toISOString(),
      candId
    );
    appendGenLog(gen.id, 'info', `후보 완료 (${score}점, ${passed ? '1차 통과' : '1차 보류'})`, idx, '완료');
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    appendGenLog(gen.id, 'error', errMsg, idx, currentStage);
    db.prepare(
      `UPDATE level_gen_candidates
       SET status = 'failed',
           title = ?,
           error_message = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(`후보 #${idx} (${currentStage} 실패)`, `[${currentStage} 오류] ${errMsg}`, new Date().toISOString(), candId);
  } finally {
    refreshGenerationCounters(gen.id);
  }
}

async function runRefineCandidatePipeline(
  gen: GenerationRow,
  parentCand: ReturnType<typeof listCandidates>[number],
  slotCursor: number,
  dbBrief: string,
  roundNote: string,
  signal: AbortSignal
): Promise<void> {
  const candId = `cand-${uuidv4().slice(0, 10)}`;
  const idx = parentCand.idx;
  const now = new Date().toISOString();
  let currentStage = '1/3 개선 제작기';

  const pickSlot = (poolJson: string | undefined, fbId: string, fbModel: string): ProviderSlot => {
    const pool = safeParseJson<ProviderSlot[]>(poolJson || '[]', []).filter((s) => s?.providerId);
    if (pool.length > 0) {
      return pool[slotCursor % pool.length];
    }
    return { providerId: fbId, model: fbModel };
  };

  const designerSlot = pickSlot(gen.designer_pool_json, gen.designer_provider_id, gen.designer_model);
  const solverSlot = pickSlot(gen.solver_pool_json, gen.solver_provider_id, gen.solver_model);
  const criticSlot = pickSlot(gen.critic_pool_json, gen.critic_provider_id, gen.critic_model);
  const slotLabel = (s: ProviderSlot) => `${s.providerId}${s.model ? ` (${s.model})` : ''}`;

  db.prepare(
    `INSERT INTO level_gen_candidates
     (id, generation_id, idx, status, title, concept, parent_candidate_id, lineage_id, prev_score, change_note, created_at, updated_at)
     VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?, '', ?, ?)`
  ).run(
    candId,
    gen.id,
    idx,
    `${parentCand.title} · [1/3] 개선 중...`,
    `프로바이더: ${slotLabel(designerSlot)}`,
    parentCand.id,
    parentCand.lineageId || parentCand.id,
    parentCand.score,
    now,
    now
  );

  try {
    // Stage 1: Refinement Designer
    const prevCritiques = Array.isArray(parentCand.critic.critiques)
      ? (parentCand.critic.critiques as Array<Record<string, unknown>>)
      : [];
    const acceptedCritiques = prevCritiques
      .filter((cr) => cr.vote !== 'down')
      .map((cr) => {
        const voteTag = cr.vote === 'up' ? '[사람 👍적절] ' : '';
        const reply = String(cr.humanReply || '').trim();
        return `- ${voteTag}[${cr.severity || 'minor'}/${cr.category || '일반'}] ${cr.title}: ${cr.detail}${reply ? ` (사람 답변: ${reply})` : ''}`;
      });
    const rejectedCritiques = prevCritiques
      .filter((cr) => cr.vote === 'down')
      .map((cr) => `- [사람 👎부적절 — 무시/반영금지] ${cr.title}: ${String(cr.humanReply || '')}`);
    const humanComments = (parentCand.comments || []).map(
      (cm) => `- [${cm.pane} 인라인] "${cm.quote.slice(0, 100)}" -> ${cm.comment}`
    );

    const designerSys = [
      gen.designer_prompt,
      '',
      '당신은 지금 **기존 초안의 핵심 재미와 아이디어를 살리면서, 풀이기·평가기·사람 피드백으로 발견된 결함만 수술적으로 개선**하는 단계입니다.',
      '- 최우선 순위는 **사람의 피드백**(종합 메모, 인라인 댓글, 👍/👎, 대댓글, 라운드 공통 지시)입니다.',
      '- 사람이 👎(부적절) 표시한 비평은 무시하세요.',
      '- 좋은 핵심 아이디어와 독창성은 버리지 말고 유지하면서, 막힌 단서·논리 허점·DB 정합성·지루한 부분을 구체적으로 개선하세요.',
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify({
        changeNote: '이전 버전 대비 핵심 변경점 요약 (1~3문장)',
        title: '레벨/퍼즐 제목',
        concept: '한 줄 핵심 컨셉',
        narrative: '개선된 레벨디자인 전체 서술',
        clues: ['핵심 단서 1', '단서 2'],
        roomsSummary: [{ name: '구역/방 이름', role: '역할', description: '서술 요약' }],
        usedExistingDb: {
          items: ['기존 아이템 이름 또는 ID'],
          attributes: ['기존 속성 이름 또는 ID'],
          actions: ['기존 행위 이름 또는 ID'],
          rooms: ['참고/연결 방 이름'],
        },
        proposedNewDb: {
          items: [{ name: '신규 아이템명', value: 20, description: '설명' }],
          attributes: [{ name: '신규 속성명', type: 'tag', description: '설명' }],
          actions: [{ name: '신규 행위명', category: '퍼즐', description: '설명' }],
          rooms: [{ name: '신규 방/구역명', description: '설명' }],
        },
        intendedSolution: {
          summary: '의도된 해법 요약',
          steps: ['1단계...', '2단계...'],
        },
      }),
    ].join('\n');

    const designerUser = [
      dbBrief,
      '',
      `[이전 버전 설계 (점수: ${parentCand.score}점 / 1차 통과: ${parentCand.passedStage1 ? '통과' : '보류'})]`,
      JSON.stringify(parentCand.design, null, 2),
      '',
      '[이전 버전 독립 풀이기 결과]',
      JSON.stringify(
        {
          canSolveNaturally: parentCand.solver.canSolveNaturally,
          naturalnessReason: parentCand.solver.naturalnessReason,
          finalSolution: parentCand.solver.finalSolution,
          frictionPoints: parentCand.solver.frictionPoints,
        },
        null,
        2
      ),
      '',
      '[이전 버전 평가기 총평]',
      `요약: ${String(parentCand.critic.summary || '(없음)')}`,
      `카테고리: ${(parentCand.categories || []).join(', ') || '(없음)'}`,
      acceptedCritiques.length > 0 ? acceptedCritiques.join('\n') : '(개별 비평 없음)',
      rejectedCritiques.length > 0 ? `\n[무시할 부적절 비평]\n${rejectedCritiques.join('\n')}` : '',
      '',
      '[사람 피드백 — 최우선 반영]',
      roundNote.trim() ? `- 이번 라운드 공통 지시: ${roundNote.trim()}` : '',
      parentCand.humanSummary.trim()
        ? `- 종합 피드백: ${parentCand.humanSummary.trim()}`
        : '- 종합 피드백: (없음)',
      humanComments.length > 0 ? humanComments.join('\n') : '- 인라인 댓글: (없음)',
      '',
      '위 피드백을 반영해 개선된 레벨디자인 JSON을 작성하세요. `changeNote`에 무엇을 왜 고쳤는지 요약하세요.',
    ]
      .filter((line) => line !== '')
      .join('\n');

    appendGenLog(
      gen.id,
      'info',
      `개선 제작기 호출 시작 (이전 ${parentCand.score}점) — ${slotLabel(designerSlot)}`,
      idx,
      '1/3 개선 제작기'
    );
    const designerRaw = await callProviderLlm({
      providerId: designerSlot.providerId,
      modelOverride: designerSlot.model || undefined,
      temperature: 0.75,
      systemPrompt: designerSys,
      userPrompt: designerUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '1/3 개선 제작기'),
    });
    const designObj: Record<string, unknown> = extractJsonObject(designerRaw) || {
      title: parentCand.title,
      concept: designerRaw.slice(0, 120),
      narrative: designerRaw,
      clues: [],
      roomsSummary: [],
      usedExistingDb: { items: [], attributes: [], actions: [], rooms: [] },
      proposedNewDb: { items: [], attributes: [], actions: [], rooms: [] },
      intendedSolution: { summary: '(파싱 실패)', steps: [] },
      changeNote: '응답 JSON 파싱 실패',
    };
    const changeNote = String(designObj.changeNote || '').trim();
    designObj._meta = {
      designer: slotLabel(designerSlot),
      solver: slotLabel(solverSlot),
      critic: slotLabel(criticSlot),
    };

    currentStage = '2/3 풀이기';
    db.prepare(
      `UPDATE level_gen_candidates
       SET title = ?, concept = ?, design_json = ?, change_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      String(designObj.title || parentCand.title),
      `[2/3 풀이기 실행 중] ${String(designObj.concept || '')}`,
      JSON.stringify(designObj),
      changeNote,
      new Date().toISOString(),
      candId
    );

    // Stage 2: Blind Solver
    const problemWithoutSolution = {
      title: designObj.title,
      concept: designObj.concept,
      narrative: designObj.narrative || designObj.roomDescription || '',
      clues: designObj.clues || [],
      roomsSummary: designObj.roomsSummary || [],
      availableExistingDb: designObj.usedExistingDb || {},
      availableNewObjects: designObj.proposedNewDb || {},
    };

    const solverSys = [
      gen.solver_prompt,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify({
        canSolveNaturally: true,
        naturalnessReason: '자연스럽게 풀 수 있는지/왜 어색한지 근거',
        steps: [
          {
            stepNumber: 1,
            observedCue: '방에서 본 단서',
            thoughtProcess: '플레이어가 한 생각/가설',
            actionTaken: '취한 행동',
            result: '행동의 결과',
          },
        ],
        finalSolution: '최종 도출한 풀이',
        frictionPoints: ['막히거나 어색했던 지점'],
      }),
    ].join('\n');

    const solverUser = [
      dbBrief,
      '',
      '[검증할 문제 상황 (의도된 해법은 숨겨져 있음)]',
      JSON.stringify(problemWithoutSolution, null, 2),
    ].join('\n');

    appendGenLog(gen.id, 'info', `독립 풀이기(Solver) 호출 시작 — ${slotLabel(solverSlot)}`, idx, '2/3 풀이기');
    const solverRaw = await callProviderLlm({
      providerId: solverSlot.providerId,
      modelOverride: solverSlot.model || undefined,
      temperature: 0.35,
      systemPrompt: solverSys,
      userPrompt: solverUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '2/3 풀이기'),
    });
    const solverObj = extractJsonObject(solverRaw) || {
      canSolveNaturally: false,
      naturalnessReason: '풀이기 JSON 파싱 실패',
      steps: [],
      finalSolution: solverRaw,
      frictionPoints: ['응답 형식이 JSON이 아닙니다.'],
    };

    currentStage = '3/3 평가기';
    db.prepare(
      `UPDATE level_gen_candidates
       SET concept = ?, solver_json = ?, passed_stage1 = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      `[3/3 평가기 실행 중] ${String(designObj.concept || '')}`,
      JSON.stringify(solverObj),
      Boolean(solverObj.canSolveNaturally) ? 1 : 0,
      new Date().toISOString(),
      candId
    );

    // Stage 3: Critic
    const criticSys = [
      gen.critic_prompt,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify({
        score: 72,
        summary: '전체 평가 요약 (2~3문장)',
        categories: ['1차원적 풀이', '단서 부족'],
        critiques: [
          {
            id: 'c1',
            category: '사고 깊이',
            severity: 'major',
            title: '짧은 문제 제목',
            detail: '문제 설명과 개선 방향',
          },
        ],
      }),
    ].join('\n');

    const criticUser = [
      '[레벨디자인 전체 (의도된 해법 포함)]',
      JSON.stringify(designObj, null, 2),
      '',
      '[독립 풀이기 사고 과정 및 결과]',
      JSON.stringify(solverObj, null, 2),
    ].join('\n');

    appendGenLog(gen.id, 'info', `평가기(Critic) 호출 시작 — ${slotLabel(criticSlot)}`, idx, '3/3 평가기');
    const criticRaw = await callProviderLlm({
      providerId: criticSlot.providerId,
      modelOverride: criticSlot.model || undefined,
      temperature: 0.4,
      systemPrompt: criticSys,
      userPrompt: criticUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '3/3 평가기'),
    });
    const criticObj = extractJsonObject(criticRaw) || {
      score: 50,
      summary: criticRaw.slice(0, 300),
      categories: ['파싱 확인 필요'],
      critiques: [],
    };
    const rawCritiques = Array.isArray(criticObj.critiques) ? criticObj.critiques : [];
    criticObj.critiques = rawCritiques.map((c, ci) => {
      const rec = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      return {
        id: String(rec.id || `c${ci + 1}`),
        category: String(rec.category || '일반'),
        severity: String(rec.severity || 'minor'),
        title: String(rec.title || `피드백 #${ci + 1}`),
        detail: String(rec.detail || ''),
        vote: null as 'up' | 'down' | null,
        humanReply: '',
      };
    });

    const score = Math.max(0, Math.min(100, Number(criticObj.score) || 0));
    const passed = Boolean(solverObj.canSolveNaturally) ? 1 : 0;
    const categories = Array.isArray(criticObj.categories)
      ? criticObj.categories.map((x) => String(x)).filter(Boolean)
      : [];

    db.prepare(
      `UPDATE level_gen_candidates
       SET status = 'done',
           title = ?,
           concept = ?,
           design_json = ?,
           solver_json = ?,
           critic_json = ?,
           score = ?,
           passed_stage1 = ?,
           categories_json = ?,
           change_note = ?,
           error_message = NULL,
           updated_at = ?
       WHERE id = ?`
    ).run(
      String(designObj.title || parentCand.title),
      String(designObj.concept || ''),
      JSON.stringify(designObj),
      JSON.stringify(solverObj),
      JSON.stringify(criticObj),
      score,
      passed,
      JSON.stringify(categories),
      changeNote,
      new Date().toISOString(),
      candId
    );
    appendGenLog(
      gen.id,
      'info',
      `개선 완료 (${parentCand.score}점 → ${score}점, ${passed ? '1차 통과' : '1차 보류'})`,
      idx,
      '완료'
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    appendGenLog(gen.id, 'error', errMsg, idx, currentStage);
    db.prepare(
      `UPDATE level_gen_candidates
       SET status = 'failed',
           title = ?,
           error_message = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(`후보 #${idx} (${currentStage} 실패)`, `[${currentStage} 오류] ${errMsg}`, new Date().toISOString(), candId);
  } finally {
    refreshGenerationCounters(gen.id);
  }
}

export function startGenerationBatch(params: {
  sessionId?: string;
  sessionName?: string;
  mode?: 'fresh' | 'refine';
  roundNote?: string;
  targetCount: number;
  concurrency: number;
  designerPrompt: string;
  solverPrompt: string;
  criticPrompt: string;
  designerProviderId: string;
  designerModel?: string;
  solverProviderId: string;
  solverModel?: string;
  criticProviderId: string;
  criticModel?: string;
  evolverProviderId?: string;
  evolverModel?: string;
  designerPool?: ProviderSlot[];
  solverPool?: ProviderSlot[];
  criticPool?: ProviderSlot[];
  docIds?: string[];
  parentGenerationId?: string | null;
  evolutionNotes?: string;
  createdBy: string;
}) {
  const mode: 'fresh' | 'refine' = params.mode === 'refine' ? 'refine' : 'fresh';
  const parentGenId = params.parentGenerationId || null;

  let sessionId = (params.sessionId || '').trim();
  let session: SessionRecord | undefined;
  if (!sessionId && parentGenId) {
    const parentRow = db
      .prepare('SELECT session_id FROM level_gen_generations WHERE id = ?')
      .get(parentGenId) as { session_id?: string } | undefined;
    if (parentRow?.session_id) sessionId = parentRow.session_id;
  }
  if (!sessionId) {
    session = createSession(params.sessionName || '', params.createdBy || 'member');
    sessionId = session.id;
  } else {
    session = listSessions().find((s) => s.id === sessionId);
    if (!session) {
      session = createSession(params.sessionName || '', params.createdBy || 'member');
      sessionId = session.id;
    }
  }

  let survivors: ReturnType<typeof listCandidates> = [];
  if (mode === 'refine') {
    if (!parentGenId) {
      throw new Error('개선할 이전 세대가 지정되지 않았습니다.');
    }
    survivors = listCandidates(parentGenId)
      .filter((c) => c.status === 'done' && c.decision === 'accepted')
      .sort((a, b) => a.idx - b.idx);
    if (survivors.length === 0) {
      throw new Error('개선할 생존 후보가 없습니다. (탈락/폐기된 후보는 제외됩니다)');
    }
  }

  const maxRow = db
    .prepare('SELECT MAX(number) AS max_num FROM level_gen_generations WHERE session_id = ?')
    .get(sessionId) as { max_num: number | null };
  const nextNumber = (maxRow?.max_num || 0) + 1;
  const genId = `gen-${uuidv4().slice(0, 8)}`;
  const targetCount =
    mode === 'refine'
      ? survivors.length
      : Math.max(1, Math.min(200, Math.floor(params.targetCount || 10)));
  const concurrency = Math.max(1, Math.min(8, Math.floor(params.concurrency || 2)));
  const now = new Date().toISOString();

  const dPool = (params.designerPool || []).filter((s) => s?.providerId);
  const sPool = (params.solverPool || []).filter((s) => s?.providerId);
  const cPool = (params.criticPool || []).filter((s) => s?.providerId);
  const dLead = dPool[0] || { providerId: params.designerProviderId || 'codex-default', model: params.designerModel || '' };
  const sLead = sPool[0] || { providerId: params.solverProviderId || 'codex-default', model: params.solverModel || '' };
  const cLead = cPool[0] || { providerId: params.criticProviderId || 'codex-default', model: params.criticModel || '' };
  const docIds = (params.docIds || []).filter(Boolean);

  db.prepare(
    `INSERT INTO level_gen_generations (
      id, session_id, mode, number, status, target_count, completed_count, passed_count, failed_count, concurrency,
      designer_prompt, solver_prompt, critic_prompt,
      designer_provider_id, designer_model,
      solver_provider_id, solver_model,
      critic_provider_id, critic_model,
      evolver_provider_id, evolver_model,
      designer_pool_json, solver_pool_json, critic_pool_json, doc_ids_json,
      parent_generation_id, evolution_notes, created_by, created_at
    ) VALUES (?, ?, ?, ?, 'running', ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    genId,
    sessionId,
    mode,
    nextNumber,
    targetCount,
    concurrency,
    params.designerPrompt.trim() || DEFAULT_DESIGNER_PROMPT,
    params.solverPrompt.trim() || DEFAULT_SOLVER_PROMPT,
    params.criticPrompt.trim() || DEFAULT_CRITIC_PROMPT,
    dLead.providerId,
    (dLead.model || '').trim(),
    sLead.providerId,
    (sLead.model || '').trim(),
    cLead.providerId,
    (cLead.model || '').trim(),
    params.evolverProviderId || cLead.providerId || 'codex-default',
    (params.evolverModel || cLead.model || '').trim(),
    JSON.stringify(dPool),
    JSON.stringify(sPool),
    JSON.stringify(cPool),
    JSON.stringify(docIds),
    parentGenId,
    (params.evolutionNotes || '').trim(),
    params.createdBy || 'member',
    now
  );

  const genRow = db
    .prepare('SELECT * FROM level_gen_generations WHERE id = ?')
    .get(genId) as unknown as GenerationRow;

  const ac = new AbortController();
  activeGenerations.set(genId, ac);
  const dbBrief = buildWorkspaceDbBrief(docIds);
  const roundNote = (params.roundNote || '').trim();
  appendGenLog(
    genId,
    'info',
    mode === 'refine'
      ? `[${session.name}] Gen ${nextNumber} 개선 라운드 시작 (생존 ${targetCount}건, 동시 실행 ${concurrency})`
      : `[${session.name}] Gen ${nextNumber} 초안 배치 시작 (총 ${targetCount}건, 동시 실행 ${concurrency}, 참고 문서 ${docIds.length}건)`
  );

  void (async () => {
    let cursor = 0;
    const worker = async () => {
      while (!ac.signal.aborted) {
        const currentPos = cursor++;
        if (currentPos >= targetCount) break;
        if (mode === 'refine') {
          await runRefineCandidatePipeline(
            genRow,
            survivors[currentPos],
            currentPos,
            dbBrief,
            roundNote,
            ac.signal
          );
        } else {
          await runSingleCandidatePipeline(genRow, currentPos + 1, dbBrief, ac.signal);
        }
      }
    };

    try {
      const workers = Array.from({ length: Math.min(concurrency, targetCount) }, () => worker());
      await Promise.all(workers);
      const finalStatus = ac.signal.aborted ? 'stopped' : 'completed';
      appendGenLog(
        genId,
        finalStatus === 'stopped' ? 'warn' : 'info',
        `Gen ${nextNumber} 배치 ${finalStatus === 'stopped' ? '중단됨' : '완료'}`
      );
      db.prepare('UPDATE level_gen_generations SET status = ? WHERE id = ?').run(
        finalStatus,
        genId
      );
    } finally {
      activeGenerations.delete(genId);
      refreshGenerationCounters(genId);
    }
  })();

  const generation = listGenerations().find((g) => g.id === genId)!;
  return {
    generation,
    session: listSessions().find((s) => s.id === sessionId) || session,
  };
}

export function stopGenerationBatch(genId: string): { stopped: boolean } {
  const ac = activeGenerations.get(genId);
  const now = new Date().toISOString();
  if (ac) {
    ac.abort();
  }
  appendGenLog(genId, 'warn', '사용자에 의해 배치 실행이 중단되었습니다.');
  db.prepare(`UPDATE level_gen_generations SET status = 'stopped' WHERE id = ?`).run(genId);
  db.prepare(
    `UPDATE level_gen_candidates
     SET status = 'failed',
         error_message = '사용자에 의해 중단되었습니다.',
         updated_at = ?
     WHERE generation_id = ? AND status = 'running'`
  ).run(now, genId);
  refreshGenerationCounters(genId);
  return { stopped: Boolean(ac) };
}

export function deleteGeneration(genId: string): { deleted: boolean } {
  stopGenerationBatch(genId);
  db.prepare(
    `DELETE FROM level_gen_comments WHERE candidate_id IN (SELECT id FROM level_gen_candidates WHERE generation_id = ?)`
  ).run(genId);
  db.prepare('DELETE FROM level_gen_candidates WHERE generation_id = ?').run(genId);
  db.prepare('DELETE FROM level_gen_generations WHERE id = ?').run(genId);
  return { deleted: true };
}

export function updateCandidate(
  candidateId: string,
  patch: {
    decision?: 'accepted' | 'discarded';
    hallOfFame?: boolean;
    hallCategory?: string;
    humanSummary?: string;
    critic?: Record<string, unknown>;
  }
) {
  const row = db
    .prepare('SELECT * FROM level_gen_candidates WHERE id = ?')
    .get(candidateId) as unknown as CandidateRow | undefined;
  if (!row) {
    throw new Error('후보 레벨디자인을 찾을 수 없습니다.');
  }

  const nextDecision =
    patch.decision === 'discarded'
      ? 'discarded'
      : patch.decision === 'accepted'
        ? 'accepted'
        : row.decision;
  const nextHof =
    patch.hallOfFame !== undefined ? (patch.hallOfFame ? 1 : 0) : row.hall_of_fame;
  const nextHofCat =
    patch.hallCategory !== undefined ? String(patch.hallCategory).trim() : row.hall_category;
  const nextSummary =
    patch.humanSummary !== undefined ? String(patch.humanSummary) : row.human_summary;
  const nextCriticJson =
    patch.critic !== undefined ? JSON.stringify(patch.critic) : row.critic_json;

  db.prepare(
    `UPDATE level_gen_candidates
     SET decision = ?, hall_of_fame = ?, hall_category = ?, human_summary = ?, critic_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextDecision, nextHof, nextHofCat, nextSummary, nextCriticJson, new Date().toISOString(), candidateId);

  return listCandidates(row.generation_id).find((c) => c.id === candidateId)!;
}

export function addCandidateComment(params: {
  candidateId: string;
  pane: 'problem' | 'solver' | 'critic';
  quote: string;
  comment: string;
  author: string;
}) {
  const id = `lgcm-${uuidv4().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO level_gen_comments (id, candidate_id, pane, quote, comment, author, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, params.candidateId, params.pane, params.quote.trim(), params.comment.trim(), params.author, now);
  return {
    id,
    candidateId: params.candidateId,
    pane: params.pane,
    quote: params.quote.trim(),
    comment: params.comment.trim(),
    author: params.author,
    createdAt: now,
  };
}

export function deleteCandidateComment(commentId: string): { deleted: boolean } {
  db.prepare('DELETE FROM level_gen_comments WHERE id = ?').run(commentId);
  return { deleted: true };
}

export async function evolveGenerationPrompts(params: {
  generationId: string;
  designerFeedback: string;
  solverFeedback: string;
  criticFeedback: string;
  evolverProviderId?: string;
  evolverModel?: string;
}) {
  const gen = db
    .prepare('SELECT * FROM level_gen_generations WHERE id = ?')
    .get(params.generationId) as unknown as GenerationRow | undefined;
  if (!gen) throw new Error('대상 세대를 찾을 수 없습니다.');

  const candidates = listCandidates(gen.id).filter((c) => c.status === 'done');
  const categoryCount = new Map<string, number>();
  let totalComments = 0;
  let totalHumanSummaries = 0;
  let upVotes = 0;
  let downVotes = 0;
  let passedCount = 0;
  let scoreSum = 0;
  let minScore = candidates.length > 0 ? Number.POSITIVE_INFINITY : 0;
  let maxScore = candidates.length > 0 ? Number.NEGATIVE_INFINITY : 0;
  const hofList: string[] = [];
  const discardedNotes: string[] = [];
  const inlineSamples: string[] = [];
  const critiqueFeedbackSamples: string[] = [];
  const autoCritiqueCandidates: Array<{
    rank: number;
    text: string;
  }> = [];
  const solverFrictions: string[] = [];

  const severityRank = (sev: unknown): number => {
    const s = String(sev || '').toLowerCase();
    if (s === 'critical') return 3;
    if (s === 'major') return 2;
    if (s === 'minor') return 1;
    return 0;
  };

  for (const c of candidates) {
    const score = Number.isFinite(Number(c.score)) ? Number(c.score) : 0;
    scoreSum += score;
    if (score < minScore) minScore = score;
    if (score > maxScore) maxScore = score;
    if (c.passedStage1) passedCount++;

    for (const cat of c.categories) {
      categoryCount.set(cat, (categoryCount.get(cat) || 0) + 1);
    }
    if (c.humanSummary.trim()) {
      totalHumanSummaries++;
      if (c.decision === 'discarded') {
        discardedNotes.push(`[폐기] ${c.title}: ${c.humanSummary.trim()}`);
      } else {
        inlineSamples.push(`[종합] ${c.title}: ${c.humanSummary.trim()}`);
      }
    }
    if (c.hallOfFame) {
      hofList.push(`[우수작${c.hallCategory ? `/${c.hallCategory}` : ''}] ${c.title} (${score}점): ${c.concept}`);
    }
    for (const cm of c.comments) {
      totalComments++;
      inlineSamples.push(`[${cm.pane} 인라인] ${c.title} / "${cm.quote.slice(0, 60)}" -> ${cm.comment}`);
    }

    const critiques = Array.isArray(c.critic.critiques)
      ? (c.critic.critiques as Array<Record<string, unknown>>)
      : [];
    for (const cr of critiques) {
      const title = String(cr.title || '').trim();
      const detail = String(cr.detail || '').trim();
      const category = String(cr.category || '일반').trim();
      const severity = String(cr.severity || 'minor').trim();

      if (cr.vote === 'up') upVotes++;
      if (cr.vote === 'down') downVotes++;
      if (cr.vote === 'up' || cr.vote === 'down' || String(cr.humanReply || '').trim()) {
        const detailSnippet = detail ? ` (${detail.slice(0, 120)})` : '';
        critiqueFeedbackSamples.push(
          `[${cr.vote === 'up' ? '👍적절' : cr.vote === 'down' ? '👎부적절' : '대댓글'}] ${title}${detailSnippet} -> 사람답변: ${String(cr.humanReply || '(없음)')}`
        );
      }

      if (cr.vote !== 'down' && (title || detail)) {
        const boost = cr.vote === 'up' ? 10 : 0;
        const voteTag = cr.vote === 'up' ? '👍 ' : '';
        autoCritiqueCandidates.push({
          rank: boost + severityRank(severity),
          text: `${voteTag}[${severity}/${category}] (${c.title}, ${score}점) ${title}: ${detail.slice(0, 180)}`,
        });
      }
    }

    const frictions = Array.isArray(c.solver.frictionPoints)
      ? (c.solver.frictionPoints as unknown[])
      : [];
    for (const fp of frictions) {
      const text = String(fp || '').trim();
      if (text) {
        solverFrictions.push(`[${c.title} / ${c.passedStage1 ? '통과' : '실패'}] ${text.slice(0, 180)}`);
      }
    }
    if (!c.passedStage1) {
      const reason = String(c.solver.naturalnessReason || '').trim();
      if (reason) {
        solverFrictions.push(`[${c.title} / 풀이 실패 사유] ${reason.slice(0, 180)}`);
      }
    }
  }

  const avgScore = candidates.length > 0 ? Math.round((scoreSum / candidates.length) * 10) / 10 : 0;
  const passRate = candidates.length > 0 ? Math.round((passedCount / candidates.length) * 100) : 0;

  const topPerformers = candidates
    .filter((c) => c.decision !== 'discarded')
    .slice()
    .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))
    .slice(0, 5)
    .map((c) => {
      const summary = String(c.critic.summary || '').trim().slice(0, 220) || '(요약 없음)';
      return `- ${c.title} (${c.score}점 / 풀이:${c.passedStage1 ? '통과' : '실패'}) | 컨셉: ${String(c.concept || '').slice(0, 100)} | 평가: ${summary}`;
    });

  const lowPerformers = candidates
    .slice()
    .sort((a, b) => {
      const passDiff = (a.passedStage1 ? 1 : 0) - (b.passedStage1 ? 1 : 0);
      if (passDiff !== 0) return passDiff;
      return Number(a.score || 0) - Number(b.score || 0);
    })
    .slice(0, 6)
    .map((c) => {
      const cats = c.categories.length > 0 ? c.categories.join(', ') : '(없음)';
      const summary = String(c.critic.summary || '').trim().slice(0, 180) || '(요약 없음)';
      const solverReason = String(c.solver.naturalnessReason || '').trim().slice(0, 180);
      return `- ${c.title} (${c.score}점 / 풀이:${c.passedStage1 ? '통과' : '실패'}) | 분류: ${cats} | 평가: ${summary}${solverReason ? ` | 풀이기: ${solverReason}` : ''}`;
    });

  const autoCritiques = autoCritiqueCandidates
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 18)
    .map((item) => item.text);

  const topCategories = Array.from(categoryCount.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));

  const evolverSys = `당신은 **고점 극대화(High-Ceiling / High-Variance) 양치기 파이프라인**의 프롬프트 리팩터링 설계자입니다.
다음 세대(Gen ${gen.number + 1})를 위해 제작기(Designer), 풀이기(Solver), 평가기(Critic) 3개의 시스템 프롬프트를 **역할별로 철저히 분리**하여 다시 작성하세요.

[핵심 철학 — 저점은 평가기가 거르고, 제작기는 고점만 노린다]
양치기에서 수많은 저점 후보가 나오는 것은 정상이며 비용이 거의 들지 않습니다. 진짜 치명적인 실패는 제작기에 금지 조항과 QA 체크리스트를 잔뜩 넣어 **평균만 높고 95점짜리 대박이 안 나오는 안전한 70점짜리 퍼즐**만 양산하는 것입니다.

[역할별 진화 규칙 — 절대 섞지 말 것]
1. **사람의 피드백 최우선**: 총괄 지시, 인라인 댓글, 종합 메모, 우수작, 폐기 사유, 👍/👎, 대댓글을 LLM 자동 평가보다 최우선으로 반영하세요.
2. **제작기(Designer) — 고점 극대화 전용 (약 450~850자, 짧고 긍정적인 창작 레시피)**:
   - 이전 제작기 프롬프트에 쌓여 있던 **QA 체크리스트(소프트락, DB 미사용 태그, 우회 해법 등)와 "~ 금지 / ~ 배제 / ~ 하지 마세요" 목록을 과감히 걷어내세요.** (부정 명령어와 실패 소재 명사는 분홍 코끼리 효과를 일으켜 창의성을 죽입니다.)
   - 실패한 특정 소품·소재·숫자·클리셰 이름을 **절대 언급하지 마세요.** (긍정 방향과 구조로만 안내)
   - 제작기에 남길 수 있는 절대 제약은 **사람이 명시한 세계관·엔진 불변 규칙 최대 2~3줄**뿐입니다.
   - 대신 **우수작과 상위권 후보에서 진짜 먹힌 구조적 패턴 1~2개**와 **다음 세대에서 과감하게 실험할 새로운 발상 축**만 긍정문으로 선명하게 작성하세요.
   - "무난한 70점보다 실패 위험이 있어도 95점짜리 '아하!' 충격을 시도하라"는 대담한 창작 태도를 유지하세요.
3. **풀이기(Solver) — 순수 플레이어 시뮬레이터 유지 (약 350~650자)**:
   - 평가 기준, 세계관 검수, 클리셰 단속 문구를 **절대 넣지 마세요.**
   - 의도된 해법을 모르는 실제 플레이어로서 [관찰 → 가설 → 행동 → 결과]를 솔직하게 시뮬레이션하고, 찍어야 하거나 막히는 지점만 정확히 드러내게 유지하세요.
4. **평가기(Critic) — 저점 필터링 및 고점 발굴 전담 (약 700~1,300자)**:
   - 이번 세대에서 반복된 **모든 구조적 결함, 세계관·엔진 규칙 위반, 소프트락, DB 정합성 문제, 우회 해법 누수, 진부하고 안전한 설계 패턴**은 **오직 평가기 프롬프트에만** 집중 배치하세요.
   - 사람이 👎 표시한 평가 패턴(특정 소재 자체를 무조건 감점, 상투적 멘트 등)은 명시적으로 교정하고, 무난한 70점보다 대담하고 독창적인 고점 후보가 확실히 높은 점수를 받도록 변별력을 강화하세요.

반드시 순수 JSON 객체 하나만 출력하세요:
{"designerPrompt":"...","solverPrompt":"...","criticPrompt":"...","changeSummary":"핵심 변경점 요약 (3~6줄)"}`;

  const evolverUser = [
    `[현재 세대 Gen ${gen.number} 프롬프트]`,
    `### 제작기 프롬프트\n${gen.designer_prompt}`,
    `### 풀이기 프롬프트\n${gen.solver_prompt}`,
    `### 평가기 프롬프트\n${gen.critic_prompt}`,
    '',
    '[사람 총괄 지시 (1순위 최우선)]',
    `- 제작기 지시: ${params.designerFeedback || '(없음)'}`,
    `- 풀이기 지시: ${params.solverFeedback || '(없음)'}`,
    `- 평가기 지시: ${params.criticFeedback || '(없음)'}`,
    '',
    `[통계] 총 후보 ${candidates.length}건, 평균 점수 ${avgScore}점 (최저 ${minScore} / 최고 ${maxScore}), 풀이기 통과율 ${passRate}% (${passedCount}/${candidates.length}), 인라인 댓글 ${totalComments}건, 종합 메모 ${totalHumanSummaries}건, LLM 피드백 👍${upVotes} / 👎${downVotes}`,
    `[최다 문제 카테고리] ${topCategories.map((t) => `${t.name}(${t.count})`).join(', ') || '(없음)'}`,
    '',
    '[우수작 예시]',
    hofList.slice(0, 12).join('\n') || '(없음)',
    '',
    '[폐기 사유]',
    discardedNotes.slice(0, 15).join('\n') || '(없음)',
    '',
    '[사람 인라인/종합 피드백 샘플]',
    inlineSamples.slice(0, 20).join('\n') || '(없음)',
    '',
    '[LLM 피드백에 대한 사람 판정 및 대댓글]',
    critiqueFeedbackSamples.slice(0, 20).join('\n') || '(없음)',
    '',
    '[상위권 후보 평가 요약 (강화할 패턴)]',
    topPerformers.join('\n') || '(없음)',
    '',
    '[하위권 / 풀이 실패 후보 평가 요약 (개선 대상)]',
    lowPerformers.join('\n') || '(없음)',
    '',
    '[LLM 자동 비평 핵심 지적 (👎 제외, 심각도순)]',
    autoCritiques.join('\n') || '(없음)',
    '',
    '[풀이기(Solver) 막힌 지점 및 실패 사유]',
    solverFrictions.slice(0, 15).join('\n') || '(없음)',
  ].join('\n');

  const raw = await callProviderLlm({
    providerId: params.evolverProviderId || gen.evolver_provider_id || 'codex-default',
    modelOverride: params.evolverModel || gen.evolver_model || undefined,
    timeoutMs: 300000,
    systemPrompt: evolverSys,
    userPrompt: evolverUser,
  });

  const parsed = extractJsonObject(raw) || {};
  return {
    designerPrompt: String(parsed.designerPrompt || gen.designer_prompt),
    solverPrompt: String(parsed.solverPrompt || gen.solver_prompt),
    criticPrompt: String(parsed.criticPrompt || gen.critic_prompt),
    changeSummary: String(parsed.changeSummary || raw.slice(0, 400)),
    stats: {
      candidateCount: candidates.length,
      totalComments,
      totalHumanSummaries,
      upVotes,
      downVotes,
      hallOfFameCount: hofList.length,
      topCategories,
      avgScore,
      passRate,
      autoCritiqueCount: autoCritiques.length,
      solverFrictionCount: solverFrictions.length,
    },
  };
}

export function exportCandidateToWorkspace(params: {
  candidateId: string;
  selectedNewItems: string[];
  selectedNewAttributes: string[];
  selectedNewActions: string[];
  actorLabel: string;
}) {
  const row = db
    .prepare('SELECT * FROM level_gen_candidates WHERE id = ?')
    .get(params.candidateId) as unknown as CandidateRow | undefined;
  if (!row) throw new Error('내보낼 후보 레벨디자인을 찾을 수 없습니다.');

  const design = safeParseJson<Record<string, unknown>>(row.design_json, {});
  const proposed = (design.proposedNewDb || {}) as {
    items?: Array<{ name?: string; value?: number; description?: string }>;
    attributes?: Array<{ name?: string; type?: string; description?: string }>;
    actions?: Array<{ name?: string; category?: string; description?: string }>;
  };
  const used = (design.usedExistingDb || {}) as {
    items?: string[];
    attributes?: string[];
    actions?: string[];
  };
  const rawDoors = Array.isArray(design.doors)
    ? (design.doors as Array<{ label?: string; side?: string; gridX?: number; gridY?: number }>)
    : [];
  const rawNotes = Array.isArray(design.gridNotes)
    ? (design.gridNotes as Array<{ gridX?: number; gridY?: number; label?: string; detail?: string }>)
    : [];
  const intended = (design.intendedSolution || {}) as { summary?: string; steps?: string[] };

  const doc = getLiveDoc();
  createHistorySnapshot(params.actorLabel, 'levelgen-export', `양산 레벨디자인 내보내기: ${row.title}`);

  const attrsMap = doc.getMap('attributes');
  const itemsMap = doc.getMap('items');
  const actionsMap = doc.getMap('actions');
  const roomsMap = doc.getMap('rooms');
  const filesMap = doc.getMap('files');

  const findByIdOrName = (ymap: ReturnType<typeof doc.getMap>, ref: string): string | null => {
    const clean = ref.trim();
    if (!clean) return null;
    if (ymap.has(clean)) return clean;
    let found: string | null = null;
    const lower = clean.toLowerCase();
    ymap.forEach((v, k) => {
      if (found) return;
      const rec = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
      if (String(rec.name || '').trim().toLowerCase() === lower) found = k;
    });
    return found;
  };

  const roomId = `room-${uuidv4().slice(0, 8)}`;
  const mapId = `file-levelmap-${uuidv4().slice(0, 8)}`;
  const mapName = `${row.title || 'AI 레벨디자인'} (양산)`;

  doc.transact(() => {
    const itemIds: string[] = [];
    const actionIds: string[] = [];

    // Existing DB refs
    for (const ref of used.items || []) {
      const id = findByIdOrName(itemsMap, String(ref));
      if (id && !itemIds.includes(id)) itemIds.push(id);
    }
    for (const ref of used.actions || []) {
      const id = findByIdOrName(actionsMap, String(ref));
      if (id && !actionIds.includes(id)) actionIds.push(id);
    }

    // Selected proposed new attributes
    const selAttrs = new Set(params.selectedNewAttributes);
    for (const a of proposed.attributes || []) {
      const name = String(a.name || '').trim();
      if (!name || !selAttrs.has(name)) continue;
      if (findByIdOrName(attrsMap, name)) continue;
      const attrId = `attr-${uuidv4().slice(0, 8)}`;
      attrsMap.set(attrId, {
        id: attrId,
        name,
        type: a.type === 'number' || a.type === 'text' ? a.type : 'tag',
        color: '#d97706',
        description: String(a.description || ''),
        order: attrsMap.size,
      });
    }

    // Selected proposed new items
    const selItems = new Set(params.selectedNewItems);
    for (const it of proposed.items || []) {
      const name = String(it.name || '').trim();
      if (!name || !selItems.has(name)) continue;
      const existingId = findByIdOrName(itemsMap, name);
      if (existingId) {
        if (!itemIds.includes(existingId)) itemIds.push(existingId);
        continue;
      }
      const itemId = `item-${uuidv4().slice(0, 8)}`;
      itemsMap.set(itemId, {
        id: itemId,
        name,
        value: Number(it.value) || 0,
        description: String(it.description || ''),
        attributes: [],
        images: [],
        order: itemsMap.size,
      });
      itemIds.push(itemId);
    }

    // Selected proposed new actions
    const selActions = new Set(params.selectedNewActions);
    for (const ac of proposed.actions || []) {
      const name = String(ac.name || '').trim();
      if (!name || !selActions.has(name)) continue;
      const existingId = findByIdOrName(actionsMap, name);
      if (existingId) {
        if (!actionIds.includes(existingId)) actionIds.push(existingId);
        continue;
      }
      const actionId = `act-${uuidv4().slice(0, 8)}`;
      actionsMap.set(actionId, {
        id: actionId,
        name,
        category: String(ac.category || '퍼즐'),
        description: String(ac.description || ''),
        order: actionsMap.size,
      });
      actionIds.push(actionId);
    }

    const clamp11 = (n: unknown, fb: number) => {
      const v = Math.round(Number(n));
      if (!Number.isFinite(v)) return fb;
      return Math.max(0, Math.min(10, v));
    };

    const doors =
      rawDoors.length > 0
        ? rawDoors.slice(0, 8).map((d, di) => {
            const side =
              d.side === 'top' || d.side === 'right' || d.side === 'bottom' || d.side === 'left'
                ? d.side
                : di === 0
                  ? 'bottom'
                  : 'top';
            return {
              id: `door-${uuidv4().slice(0, 6)}`,
              label: String(d.label || `문 ${di + 1}`),
              gridX: clamp11(d.gridX, 5),
              gridY: clamp11(d.gridY, side === 'top' ? 0 : side === 'bottom' ? 10 : 5),
              side,
            };
          })
        : [
            { id: `door-${uuidv4().slice(0, 6)}`, label: '입구', gridX: 5, gridY: 10, side: 'bottom' },
            { id: `door-${uuidv4().slice(0, 6)}`, label: '출구', gridX: 5, gridY: 0, side: 'top' },
          ];

    const annotations = rawNotes.slice(0, 12).map((nt) => ({
      id: `ann-${uuidv4().slice(0, 6)}`,
      type: 'text',
      x: clamp11(nt.gridX, 5) * 32,
      y: clamp11(nt.gridY, 5) * 32,
      width: 140,
      height: 54,
      content: `${nt.label || '메모'}: ${nt.detail || ''}`.trim(),
      bgColor: '#fef9c3',
    }));

    const itemMentions = itemIds.map((id) => `[[item:${id}]]`).join(', ');
    const actionMentions = actionIds.map((id) => `[[action:${id}]]`).join(', ');
    const cluesList = Array.isArray(design.clues)
      ? (design.clues as unknown[]).map((c) => `- ${String(c)}`)
      : [];
    const roomsSummaryList = Array.isArray(design.roomsSummary)
      ? (design.roomsSummary as Array<{ name?: string; role?: string; description?: string }>).map(
          (rm) => `- ${rm.name || '구역'}${rm.role ? ` (${rm.role})` : ''}: ${rm.description || ''}`
        )
      : [];
    const descLines = [
      String(design.narrative || design.roomDescription || design.concept || ''),
      cluesList.length > 0 ? `\n[관찰 가능한 단서]\n${cluesList.join('\n')}` : '',
      roomsSummaryList.length > 0 ? `\n[구성 구역/방]\n${roomsSummaryList.join('\n')}` : '',
      itemMentions ? `\n배치 아이템: ${itemMentions}` : '',
      actionMentions ? `주요 행동: ${actionMentions}` : '',
    ].filter(Boolean);

    roomsMap.set(roomId, {
      id: roomId,
      name: row.title || 'AI 생성 방',
      description: descLines.join('\n'),
      itemIds,
      solutions: [
        {
          id: `sol-${uuidv4().slice(0, 6)}`,
          title: '의도된 해법 1',
          actionIds,
          itemIds,
          note: [
            intended.summary || '',
            ...(Array.isArray(intended.steps) ? intended.steps : []),
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ],
      doors,
      annotations,
      images: [],
      order: roomsMap.size,
    });

    filesMap.set(mapId, {
      id: mapId,
      parentId: null,
      name: mapName,
      type: 'levelmap',
      order: filesMap.size,
      createdAt: new Date().toISOString(),
    });

    writeLevelMapEntitiesFromRecord(doc, {
      id: mapId,
      nodes: [{ id: `node-${uuidv4().slice(0, 8)}`, roomId, x: 240, y: 180 }],
      edges: [],
      annotations: [
        {
          id: `mann-${uuidv4().slice(0, 6)}`,
          type: 'text',
          x: 240,
          y: 40,
          width: 340,
          height: 90,
          content: `[양산 채택작] ${row.title}\n${row.concept}`,
          bgColor: '#eef2ff',
        },
      ],
      pipelineNodes: [],
      pipelineEdges: [],
    });
  }, 'levelgen-export');

  db.prepare(
    `UPDATE level_gen_candidates
     SET exported_room_id = ?, exported_map_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(roomId, mapId, new Date().toISOString(), row.id);

  return { roomId, mapId, mapName };
}

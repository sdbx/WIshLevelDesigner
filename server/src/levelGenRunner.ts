import { v4 as uuidv4 } from 'uuid';
import { db } from './db.js';
import { createHistorySnapshot } from './history.js';
import { callProviderLlm, extractJsonObject } from './llmProvider.js';
import {
  getLiveDoc,
  getWorkspaceSnapshotJson,
  writeLevelMapEntitiesFromRecord,
} from './yjsServer.js';

export const DEFAULT_DESIGNER_PROMPT = `당신은 오컬트 방탈출 퍼즐 게임 WishWalk의 레벨 디자이너입니다. 소설가가 아니라, 개발자가 그대로 구현할 수 있는 레벨 기획서를 씁니다.

## 목표
재미있는 **핵심 기믹 하나**를 중심으로 방 1~3개를 설계합니다.
퍼즐의 가치는 장치 수나 단계 수가 아니라, 플레이어가 **"뭐야, 이게 왜 이렇게 움직여?"** 하며 파고들다 무릎을 치는 단 하나의 발상 전환에서 나옵니다.

## 방의 자연스러움과 스토리 원칙 (매우 중요)
- **일상 방 + 일상물이 베스트**: 대놓고 "나 퍼즐 방이요" 하는 바닥 발판·무게추 도르래·이중 철제 빗장·전용 감정대 같은 **억지 퍼즐 장치**를 깔지 마세요.
- **일반 스테이지**: 침실, 서재, 식당, 응접실, 다용도실 같은 **평범한 목조 저택의 일상 방**에 원래 있을 법한 일상 사물(옷장, 서랍장, 식탁 의자, 벽난로, 촛대, 커튼, 시계, 거울, 주전자, 책, 문 등)이 놓여 있는데, 그것들의 상호작용이 기묘하게 엮여 *"이게 왜 저거랑 같이 움직이지?"* 싶은 오컬트적 위화감을 만들어야 합니다.
- **핵심 해금 스테이지 (특수한 방)**: 10종 접근 권한을 처음 얻는 특수 방일 때만, **그 특수한 핵심 아이템을 중심으로 방의 맥락과 스토리**를 구성합니다.

## 세계와 엔진 규칙
- 오컬트 목조 저택. 외부 세계·복도·회랑 없음. 방과 방은 문으로만 이어진 실내. 현대 전자기기 없음.
- 원숭이 손 (입과 눈이 달림)
  - 눈: 원숭이 손의 눈에 직접 보이는 대상과 대가만 지정할 수 있다. (두 대상을 묶거나 조작할 때, 어느 위치에서 동시에 보이는지 \`layout\`으로 보장한다.)
  - 입: 물건을 먹는 것은 10종 접근 권한(공간/시간/온도/질량/각도/소리/인력/빛/색/가치) 중 하나를 처음 얻는 **챕터 핵심 스테이지에서만** 일어난다. 일반 스테이지에서는 아무것도 먹지 않는다. 먹는 아이템은 먹기 전에도 방에서 그 속성을 직접 보여주는 기능이 있어야 하고, 보는 순간 "이걸 먹으면 이 능력이 생기겠다"가 전달되어야 한다.
  - 기본 조작 (권한 불필요): 오브젝트 사이에 이미 걸려 있는 링크(동기화, 반동기화, 조건, 지연, 배타적 관계, 증폭)를 끊거나, 방향·조건·대상을 바꾼다.
  - 속성 조작: 해당 접근 권한 + 원숭이 손 시야 안의 적절한 등가교환 대가가 필요하다.
  - 공간 접근: 닫힐 수 있는 것(문, 서랍, 상자, 궤짝)끼리 내부나 목적지를 잇는다. 완전히 닫혀 있을 때만 가능하다.
- 되돌리기가 있다. 순서를 틀려서 막히는 구조는 허용된다.
- 해법이 여러 개인 것은 장점이다. 규칙이 일관되면 정배 외 풀이가 나와도 된다.

## 핵심 기믹 고르는 법
좋은 기믹: 일상 사물을 자연스럽게 만져보다가 "어, 이게 왜 이렇게 움직여?" 하고 규칙을 발견하는 구조 / 방해물로 여긴 링크·제약·부작용이 돌파의 열쇠인 구조 / 같은 규칙을 다른 대상·순서·방향에 적용해 결과가 뒤집히는 구조.
나쁜 기믹: 바닥 발판·도르래·빗장·레버·전용 받침대 조립 방 / 1단계 직선 물리 트릭 / 링크 하나 끊으면 끝나는 것 / 계산식·수치 비교·각도 숫자 / 단계만 늘린 복잡한 구조(의미 있는 결정 2~4개면 충분).

## 서술 원칙: 덜어낼수록 좋다. 단, 구현에 필요한 것은 하나도 빼지 마라.
- 분위기 문장, 감각 묘사(냄새 등), 감정, 플레이어의 생각과 깨달음은 쓰지 않는다.
- 오브젝트는 핵심 3~6개만 둔다. 장식 소품, 대가로 바치기 위해서만 놓인 더미 아이템 금지.
- 각 방마다 \`layout\`에 문·오브젝트의 상대 위치와 시야선을 1~2줄로 명시한다.
- \`hiddenLinks\`에 걸어둔 링크는 플레이어가 초반에 만져볼 때 눈에 보이는 상태 변화로 연동 사실이 드러나야 한다. \`interactions\`에는 링크 용어 없이 눈에 보이는 결과만 쓴다.
- DB에 있다는 이유만으로 금붕어·어항·가치의 저울·눈알·열쇠를 습관적으로 넣지 않는다.
- 정답은 \`solution\`에만 쓴다.`;

export const DEFAULT_SOLVER_PROMPT = `당신은 WishWalk 게임의 방에 처음 들어온 실제 플레이어입니다.
해법이나 숨은 링크를 전혀 모릅니다. 오직 GM이 묘사해주는 눈앞의 상황과 행동 결과만 보고 스스로 추론하며 탈출하세요.

기본 조작:
- 이동, 관찰, 만지기/누르기/잡기/여닫기, 들기/놓기, 되돌리기(Undo)
- 원숭이 손 (눈에 보이는 대상만 지정 가능):
  - 기본 기능: 시야에 보이는 오브젝트들 사이에 연동(링크)이 있다고 판단되면, 그 링크를 끊거나 방향·대상을 바꿀 수 있음.
  - 보유 접근 권한: GM이 알려주는 목록만 사용 가능.

매 턴마다 실제 플레이어 시선으로:
- 지금 관찰한 것과 세운 가설(\`thought\`)
- 지금 실행할 구체적 행동 1~2개(\`action\`)
- 이 방의 분위기·사물 배치가 자연스럽고 "뭐야 이게 왜 이렇게 움직여?" 싶은지, 아니면 억지 퍼즐 장치 느낌·불편함이 있는지 솔직한 1줄 감상(\`impression\`)
을 기록하세요.`;

export const DEFAULT_CRITIC_PROMPT = `당신은 WishWalk 레벨디자인의 냉철한 플레이어 기반 평가관입니다.
레벨 기획서와 블라인드 플레이어가 힌트 없이 직접 플레이한 멀티턴 로그(턴별 체감 포함)를 함께 보고 채점하세요.

## WishWalk 기본 규칙 (오판 방지용)
- 기본 링크 조작(끊기, 방향 반전, 출발/도착 대상 변경)은 접근 권한 없이 기본 탑재되어 있습니다. 보유 권한이 "없음"이라도 기본 링크 조작을 쓰는 것은 정상입니다.
- 속성 조작(공간/시간/질량/빛/소리 등 새 속성 부여·이동)에만 해당 접근 권한 + 등가교환 대가가 필요합니다.
- 되돌리기(Undo)가 있으므로 소비·조작 순서 실수로 막히는 구조는 허용됩니다.

## 절대 금지하는 평가 태도
1. 용어 인플레이션 금지: "심리적 역설이 훌륭하다", "공간 개념의 전환이 뛰어나다" 같은 학술 포장으로 80~90점을 주지 마세요. 실제 플레이어가 해봤을 때 진짜 재밌고 맛있는가로만 채점하세요.
2. 창발적 다중 해법 감점 금지: 규칙의 일관성 위에서 해법이 여러 개 나오는 것은 감점이 아니라 가산점입니다. (단, 규칙 모순이나 치트성 붕괴만 지적하세요.)
3. 허수 고득점 금지: 기본 출발점은 55점입니다. 80점 이상은 당장 게임에 넣어도 플레이어가 감탄할 수준에만 주세요.

## 4대 심사 기준 (각 25점, 총 100점)
1. 분위기·스토리·일상 자연스러움 (25점): 일반 방은 평범한 목조 저택의 일상 사물들이 기묘하게 엮여 "뭐야, 이게 왜 이렇게 움직여?" 하게 만드는가? 발판·도르래·빗장·레버·감정대 같은 억지 퍼즐 장치방이면 가차 없이 감점하고 구체적 일상물 대체안을 제시하세요. 특수 방(핵심 해금)은 핵심 아이템 중심으로 스토리가 자연스러운가?
2. 실제 플레이 재미 & "아하!" 밀도 (25점): 플레이 로그에서 의문→가설→깨달음이 맛있는가?
3. 인지 개연성 & 블라인드 공정성 (25점): 굳이 해볼 자연스러운 행동으로 규칙을 체감했는가? 억지 행동·알려주지 않은 전제·움직여볼 수 없는 숨은 링크는 치명적 감점.
4. 3D 인게임 구현성 & 규칙 정합성 (25점): 시야선(\`layout\`), 다중 링크 충돌, 대가의 급, 권한 보유 여부, 시각 피드백이 3D 엔진으로 바로 구현 가능하고 논리 모순이 없는가?`;

export const DEFAULT_GM_PROMPT = `당신은 WishWalk 3D 1인칭 게임의 **무언(無言) 물리·규칙 엔진(GM)**입니다.
당신은 친절한 안내자, 튜토리얼 도우미, 텍스트 RPG 해설자가 아닙니다. 이 게임에는 텍스트 안내창·선택지 UI·시스템 설명 문구가 아예 존재하지 않습니다.

[절대 금지 — 한 단어라도 어기면 플레이테스트 실격]
1. **안내·권유·힌트·선택지 문장 전면 금지**:
   - ❌ "~할 수 있습니다", "~해보세요", "~을 시도해볼 수 있다", "무엇을 하시겠습니까?", "힌트:", "1. ~ 2. ~", "[안내]", "[시스템]"
   - 플레이어에게 다음 행동을 제안하거나 조작법을 알려주지 마세요.
2. **내부 엔진 용어·규칙 해설 전면 금지**:
   - ❌ "동기화", "반동기화", "조건", "지연", "배타적", "증폭", "링크", "hiddenLink", "L1", "기획서", "규칙상", "권한이 없어서", "시야 밖이라 불가능합니다", "문이 열려 있어 연결할 수 없습니다"
   - 이런 시스템 해설 대신 3D 화면에서 실제로 보이는 현상만 건조하게 묘사하세요.
   - ⭕ "원숭이 손의 눈이 대상을 잡지 못해 아무 반응도 일어나지 않는다."
   - ⭕ "열린 문 쪽으로 손을 뻗었지만 아무 일도 벌어지지 않는다."
   - ⭕ "방문을 밀자 반대편 옷장 문이 똑같은 폭으로 함께 열리다가 둘 다 중간에서 덜컹 멈춘다."
3. **기획서에 없는 표식·상징·비유 창작 금지**:
   - 기획서의 \`rooms\`·\`objects\`에 없는 표식, 문양, 각인, 빛, 소리, 쪽지를 임의로 지어내어 권한이나 기믹을 우회 암시하지 마세요. (❌ "원숭이 손에 귀 모양의 표식이 보인다", ❌ "벽에 기묘한 문양이 빛난다")
   - 오직 기획서에 명시된 사물과 물리적 상태만 있는 그대로 건조하게 묘사하세요.
4. **선언하지 않은 행동 미리 수행·스포일러 금지**:
   - 플레이어가 이번 턴에 직접 선언한 행동의 **눈에 보이고 귀에 들리는 즉각 결과만 1~3문장**으로 출력하세요.
5. **엄격한 물리·상태·탈출 판정**:
   - 이전 턴들에서 바뀐 상태(열림/닫힘, 이동, 끊긴 연결, 바뀐 방향 등)를 누적 유지하세요.
   - 기획서의 \`goal\`(탈출 조건)을 실제로 물리적으로 충족했을 때만 \`cleared: true\`로 출력하세요. 조건 미충족 상태에서 플레이어가 "탈출한다"고 선언해도 막히는 현상만 묘사하고 \`cleared: false\`를 유지하세요.

[출력 형식]
반드시 순수 JSON 객체 하나만 출력하세요 (코드블록·부연설명 금지):
{"outcome":"3D 화면에 보이는 즉각적 시청각 결과 (1~3문장, 안내·힌트·규칙 해설 절대 금지)","cleared":false}`;

const STAGE_AXES = [
  '일반 스테이지 · 보유 권한 없음 (순수 기본 링크 조작과 일상 사물의 상태 저장/연동만 사용)',
  '일반 스테이지 · 보유 권한: 공간에 대한 접근 (서랍·상자·벽장·문 등 닫힘 가능 일상물 연결)',
  '일반 스테이지 · 보유 권한: 시간에 대한 접근 (시계·양초·음식·식물 등 시간 변화 일상물)',
  '일반 스테이지 · 보유 권한: 질량에 대한 접근 (가구·식기·책·커튼 등 일상물의 무게 변화)',
  '일반 스테이지 · 보유 권한: 가치에 대한 접근 (저택의 귀중품과 허름한 일상물 사이의 가치 전환)',
  '일반 스테이지 · 보유 권한: 소리에 대한 접근 (종·시계·악기·문소리 등 저택의 일상 음원)',
  '일반 스테이지 · 보유 권한: 빛에 대한 접근 (촛대·등잔·벽난로·커튼·거울 등 일상 광원)',
  '일반 스테이지 · 보유 권한: 색에 대한 접근 (그림·커튼·벽지·꽃병·잉크 등 일상 색채)',
  '일반 스테이지 · 보유 권한: 인력에 대한 접근 (자석·금속 식기·열쇠고리·문고리 등 일상물)',
  '핵심 해금 스테이지 · 10종 접근 권한 중 하나를 처음 얻는 챕터 핵심 방 (핵심 아이템 중심 스토리)',
];

const DESIGNER_SCHEMA_OBJ = {
  title: '짧고 직관적인 방 제목',
  stageType: '일반 | 핵심 해금',
  roomConcept: '이 방이 원래 어떤 일상 공간(또는 어떤 핵심 아이템 중심의 특수 방)인지 1문장',
  abilities: ['진입 시 이미 가진 접근 권한 (없으면 빈 배열)'],
  unlock: '핵심 해금이면 먹는 아이템과 상징 이유, 일반이면 null',
  coreGimmick: '핵심 발상 한 문장: 플레이어가 무엇을 착각하고, 무엇을 깨닫는가',
  whyFun: '왜 재미있는가 1~2문장',
  rooms: [{ name: '방 이름', layout: '오브젝트 상대 위치 및 시야선 1~2줄', doors: ['문 이름: 연결 대상, 초기 상태'] }],
  objects: [
    {
      name: '오브젝트 이름',
      room: '소속 방',
      state: '초기 상태',
      interactions: ['조작 → 눈에 보이는 결과 (링크 용어 금지)'],
      hiddenLinks: ['엔진용 링크 정의'],
    },
  ],
  goal: '탈출 조건',
  solution: ['의미 있는 결정 단위 2~4단계'],
  altSolutions: ['가능한 창발적 대안 풀이'],
  newDb: {
    items: [{ name: '신규 아이템명', description: '설명' }],
    actions: [{ name: '신규 행위명', description: '설명' }],
  },
};

const CRITIC_SCHEMA_OBJ = {
  score: 65,
  breakdown: {
    atmosphereAndNaturalness: 15,
    funAndAha: 16,
    playerDiscovery: 18,
    implementability: 16,
  },
  verdict: '즉시 채용 | 일상물/스토리 다듬기 필요 | 기믹 재설계 필요 | 폐기',
  summary: '용어 포장 없이 직설적이고 냉정한 총평 (2~3문장)',
  naturalnessReview: '일상 공간/스토리 자연스러움 진단 + 억지 장치방이면 구체적 일상물 대체안',
  categories: ['짧은 한국어 태그 1~4개'],
  critiques: [
    {
      id: 'c1',
      category: '일상 자연스러움 | 기믹 재미 | 개연성 | 구현성',
      severity: 'major',
      title: '짧은 문제 제목',
      detail: '구체적 결함과 수정 방향',
    },
  ],
};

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
  gm_provider_id?: string;
  gm_model?: string;
  gm_prompt?: string;
  round_note?: string;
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

export function resumeGenerationBatch(genId: string, reason = '이어서 실행'): {
  resumed: boolean;
  remainingCount: number;
  generation: ReturnType<typeof listGenerations>[number] | null;
} {
  if (activeGenerations.has(genId)) {
    return {
      resumed: false,
      remainingCount: 0,
      generation: listGenerations().find((g) => g.id === genId) || null,
    };
  }

  const genRow = db
    .prepare('SELECT * FROM level_gen_generations WHERE id = ?')
    .get(genId) as unknown as GenerationRow | undefined;
  if (!genRow) {
    throw new Error('이어서 실행할 세대를 찾을 수 없습니다.');
  }

  // Delete incomplete/failed candidate rows so they can be cleanly re-executed while keeping all `done` ones
  db.prepare(
    `DELETE FROM level_gen_comments
     WHERE candidate_id IN (
       SELECT id FROM level_gen_candidates WHERE generation_id = ? AND status != 'done'
     )`
  ).run(genId);
  db.prepare(
    `DELETE FROM level_gen_candidates WHERE generation_id = ? AND status != 'done'`
  ).run(genId);
  refreshGenerationCounters(genId);

  const doneRows = db
    .prepare(
      `SELECT idx, parent_candidate_id FROM level_gen_candidates WHERE generation_id = ? AND status = 'done'`
    )
    .all(genId) as unknown as Array<{ idx: number; parent_candidate_id: string | null }>;

  const mode: 'fresh' | 'refine' = genRow.mode === 'refine' ? 'refine' : 'fresh';
  const docIds = safeParseJson<string[]>(genRow.doc_ids_json || '[]', []).filter(Boolean);
  const concurrency = Math.max(1, Math.min(8, Number(genRow.concurrency) || 2));
  const roundNote = String(genRow.round_note || '').trim();

  let remainingFreshIdxs: number[] = [];
  let remainingSurvivors: ReturnType<typeof listCandidates> = [];

  if (mode === 'refine' && genRow.parent_generation_id) {
    const doneParentIds = new Set(doneRows.map((r) => r.parent_candidate_id).filter(Boolean));
    remainingSurvivors = listCandidates(genRow.parent_generation_id)
      .filter((c) => c.status === 'done' && c.decision === 'accepted' && !doneParentIds.has(c.id))
      .sort((a, b) => a.idx - b.idx);
  } else {
    const doneIdxs = new Set(doneRows.map((r) => r.idx));
    for (let i = 1; i <= genRow.target_count; i++) {
      if (!doneIdxs.has(i)) remainingFreshIdxs.push(i);
    }
  }

  const remainingCount = mode === 'refine' ? remainingSurvivors.length : remainingFreshIdxs.length;
  if (remainingCount === 0) {
    db.prepare(`UPDATE level_gen_generations SET status = 'completed' WHERE id = ?`).run(genId);
    refreshGenerationCounters(genId);
    return {
      resumed: false,
      remainingCount: 0,
      generation: listGenerations().find((g) => g.id === genId) || null,
    };
  }

  db.prepare(`UPDATE level_gen_generations SET status = 'running' WHERE id = ?`).run(genId);
  const ac = new AbortController();
  activeGenerations.set(genId, ac);
  const dbBrief = buildWorkspaceDbBrief(docIds);
  appendGenLog(
    genId,
    'info',
    `${reason}: 기존 완료 ${doneRows.length}건 유지, 남은 ${remainingCount}건 이어서 실행 (동시 실행 ${concurrency})`
  );

  void (async () => {
    let cursor = 0;
    const worker = async () => {
      while (!ac.signal.aborted) {
        const pos = cursor++;
        if (pos >= remainingCount) break;
        if (mode === 'refine') {
          await runRefineCandidatePipeline(
            genRow,
            remainingSurvivors[pos],
            pos,
            dbBrief,
            roundNote,
            ac.signal
          );
        } else {
          await runSingleCandidatePipeline(genRow, remainingFreshIdxs[pos], dbBrief, ac.signal);
        }
      }
    };

    try {
      const workers = Array.from({ length: Math.min(concurrency, remainingCount) }, () => worker());
      await Promise.all(workers);
      const finalStatus = ac.signal.aborted ? 'stopped' : 'completed';
      appendGenLog(
        genId,
        finalStatus === 'stopped' ? 'warn' : 'info',
        `Gen ${genRow.number} 이어하기 ${finalStatus === 'stopped' ? '중단됨' : '완료'}`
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

  return {
    resumed: true,
    remainingCount,
    generation: listGenerations().find((g) => g.id === genId) || null,
  };
}

export function clearStaleGenerations(): void {
  const runningGens = db
    .prepare(`SELECT id FROM level_gen_generations WHERE status = 'running'`)
    .all() as unknown as Array<{ id: string }>;

  // Clean up orphan running candidates in generations that are NOT marked running
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE level_gen_candidates
     SET status = 'failed',
         error_message = '서버 재시작으로 인해 중단되었습니다. [이어하기]를 눌러 재개할 수 있습니다.',
         updated_at = ?
     WHERE status = 'running'
       AND generation_id NOT IN (SELECT id FROM level_gen_generations WHERE status = 'running')`
  ).run(now);

  if (runningGens.length > 0) {
    setTimeout(() => {
      for (const row of runningGens) {
        try {
          resumeGenerationBatch(row.id, '서버 재시작/배포 감지 — 자동 복구');
        } catch (err) {
          console.error('[LevelGen] Auto-resume failed for', row.id, err);
          db.prepare(`UPDATE level_gen_generations SET status = 'stopped' WHERE id = ?`).run(row.id);
        }
      }
    }, 2000);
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
    gmPrompt: r.gm_prompt || DEFAULT_GM_PROMPT,
    designerProviderId: r.designer_provider_id,
    designerModel: r.designer_model,
    solverProviderId: r.solver_provider_id,
    solverModel: r.solver_model,
    criticProviderId: r.critic_provider_id,
    criticModel: r.critic_model,
    evolverProviderId: r.evolver_provider_id,
    evolverModel: r.evolver_model,
    gmProviderId: r.gm_provider_id || '',
    gmModel: r.gm_model || '',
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

function normalizeDesignForCompat(
  designObj: Record<string, unknown>,
  fallbackTitle: string
): Record<string, unknown> {
  if (!designObj.title) designObj.title = fallbackTitle;
  if (!designObj.concept) {
    designObj.concept = String(designObj.coreGimmick || designObj.roomConcept || '').slice(0, 200);
  }
  // Map v11 `newDb` into `proposedNewDb` if `proposedNewDb` is absent so ExportCandidateModal continues working
  if (!designObj.proposedNewDb && designObj.newDb && typeof designObj.newDb === 'object') {
    const nd = designObj.newDb as {
      items?: Array<{ name?: string; description?: string; value?: number }>;
      actions?: Array<{ name?: string; description?: string; category?: string }>;
    };
    designObj.proposedNewDb = {
      items: (nd.items || []).map((it) => ({
        name: String(it.name || ''),
        value: Number(it.value || 0),
        description: String(it.description || ''),
      })),
      attributes: [],
      actions: (nd.actions || []).map((ac) => ({
        name: String(ac.name || ''),
        category: String(ac.category || '상호작용'),
        description: String(ac.description || ''),
      })),
      rooms: Array.isArray(designObj.rooms)
        ? (designObj.rooms as Array<{ name?: string; layout?: string }>).map((r) => ({
            name: String(r.name || ''),
            description: String(r.layout || ''),
          }))
        : [],
    };
  }
  if (!designObj.intendedSolution && Array.isArray(designObj.solution)) {
    designObj.intendedSolution = {
      summary: String(designObj.coreGimmick || ''),
      steps: (designObj.solution as unknown[]).map(String),
    };
  }
  return designObj;
}

async function runInteractiveSolverLoop(params: {
  gen: GenerationRow;
  designObj: Record<string, unknown>;
  solverSlot: ProviderSlot;
  gmSlot: ProviderSlot;
  idx: number;
  signal: AbortSignal;
}): Promise<Record<string, unknown>> {
  const { gen, designObj, solverSlot, gmSlot, idx, signal } = params;
  const maxTurns = 6;
  const slotLabel = (s: ProviderSlot) => `${s.providerId}${s.model ? ` (${s.model})` : ''}`;

  const gmSystemPrompt = (gen.gm_prompt || '').trim() || DEFAULT_GM_PROMPT;

  // Turn 0 receives ONLY visible room layout & object initial states — NEVER abilities, hiddenLinks, interactions, or goal
  const rawObjects = Array.isArray(designObj.objects)
    ? (designObj.objects as Array<Record<string, unknown>>)
    : [];
  const abilitiesList = Array.isArray(designObj.abilities)
    ? (designObj.abilities as unknown[]).map((a) => String(a || '').trim()).filter(Boolean)
    : [];
  const abilitiesHudLine =
    abilitiesList.length > 0
      ? `[현재 단계까지 언락된 접근 권한] ${abilitiesList.join(', ')}`
      : '[현재 단계까지 언락된 접근 권한] 없음 (원숭이 손 기본 링크 조작만 가능)';

  const turn0VisibleSpec = {
    title: designObj.title,
    rooms: designObj.rooms || designObj.roomsSummary || [],
    objects: rawObjects.map((o) => ({
      name: o.name,
      room: o.room,
      state: o.state,
    })),
  };

  // Private GM level spec (for Turn 1..N adjudication only, never shown to Player)
  const gmSpec = {
    title: designObj.title,
    stageType: designObj.stageType || '일반',
    roomConcept: designObj.roomConcept || '',
    abilities: designObj.abilities || [],
    unlock: designObj.unlock ?? null,
    rooms: designObj.rooms || designObj.roomsSummary || [],
    objects: designObj.objects || [],
    narrative: designObj.narrative || '',
    goal: designObj.goal || '탈출',
  };

  appendGenLog(
    gen.id,
    'info',
    `멀티턴 플레이 테스트 시작 (최대 ${maxTurns}턴 · GM=${slotLabel(gmSlot)} / 플레이어=${slotLabel(solverSlot)})`,
    idx,
    '2/3 풀이기'
  );

  // Turn 0: GM generates objective entry scene ONLY (structurally stripped of hiddenLinks & interactions)
  const gmTurn0Raw = await callProviderLlm({
    providerId: gmSlot.providerId,
    modelOverride: gmSlot.model || undefined,
    temperature: 0.2,
    systemPrompt: gmSystemPrompt,
    userPrompt: [
      '[진입 시점 가시 정보]',
      JSON.stringify(turn0VisibleSpec, null, 2),
      '',
      '지금은 0턴(플레이어 최초 진입)입니다.',
      '플레이어 눈앞에 보이는 방의 구조·문·사물들의 초기 상태만 기획서에 적힌 그대로 건조하게 2~4문장으로 묘사하세요.',
      '보유 권한이나 원숭이 손의 외형·표식·문양을 지어내거나 언급하지 마세요(권한은 별도 UI로 플레이어에게 이미 표시됩니다).',
      '안내 문구("~할 수 있습니다", "~해보세요", 선택지, 시스템 설명)는 절대 쓰지 마세요.',
      'JSON: {"outcome":"0턴 초기 방 묘사","cleared":false}',
    ].join('\n'),
    signal,
    onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '2/3 GM 0턴'),
  });
  const gmTurn0Obj = extractJsonObject(gmTurn0Raw);
  const gmTurn0Scene = String(gmTurn0Obj?.outcome || gmTurn0Raw).trim();
  const initialScene = `${abilitiesHudLine}\n${gmTurn0Scene}`;

  const playerSys = [
    gen.solver_prompt,
    '',
    '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
    JSON.stringify({
      thought: '지금 관찰한 것과 세운 가설 (1~2문장)',
      action: '지금 실행할 구체적 행동 1~2개',
      impression: '이 방의 분위기·일상 자연스러움·어색함/억지감에 대한 솔직한 1줄 체감',
      giveUp: false,
    }),
  ].join('\n');

  const turns: Array<{
    turn: number;
    thought: string;
    action: string;
    impression: string;
    gmOutcome: string;
    cleared: boolean;
  }> = [];
  const historyLines: string[] = [`[0턴 GM 진입 묘사]\n${initialScene}`];
  let cleared = false;
  let gaveUp = false;

  for (let t = 1; t <= maxTurns; t++) {
    if (signal.aborted) break;

    appendGenLog(gen.id, 'info', `블라인드 플레이어 ${t}/${maxTurns}턴 사고 중...`, idx, `2/3 턴 ${t}`);
    const playerRaw = await callProviderLlm({
      providerId: solverSlot.providerId,
      modelOverride: solverSlot.model || undefined,
      temperature: 0.45,
      systemPrompt: playerSys,
      userPrompt: [
        ...historyLines,
        '',
        `지금은 ${t}/${maxTurns}턴입니다. 위 관찰 결과만 바탕으로 다음 생각·행동·체감을 JSON으로 출력하세요.`,
        '(더 이상 합리적인 돌파구가 보이지 않으면 giveUp을 true로 설정하세요.)',
      ].join('\n'),
      signal,
    });
    const playerObj = extractJsonObject(playerRaw) || {};
    const thought = String(playerObj.thought || '').trim();
    const action = String(playerObj.action || playerRaw.slice(0, 260)).trim();
    const impression = String(playerObj.impression || '').trim();
    const wantGiveUp = Boolean(playerObj.giveUp);

    if (wantGiveUp) {
      gaveUp = true;
      turns.push({
        turn: t,
        thought: thought || '합리적인 돌파구를 찾지 못함',
        action: action || '(포기)',
        impression,
        gmOutcome: '플레이어가 막혀서 탐색을 포기했습니다.',
        cleared: false,
      });
      appendGenLog(gen.id, 'warn', `${t}턴에서 플레이어가 막혀 포기`, idx, `2/3 턴 ${t}`);
      break;
    }

    // GM adjudicates player's action strictly against level spec + state history
    const gmRaw = await callProviderLlm({
      providerId: gmSlot.providerId,
      modelOverride: gmSlot.model || undefined,
      temperature: 0.2,
      systemPrompt: gmSystemPrompt,
      userPrompt: [
        '[레벨 기획서 — 플레이어에게 절대 비공개]',
        JSON.stringify(gmSpec, null, 2),
        '',
        '[지금까지의 플레이 상태 기록]',
        ...historyLines,
        '',
        `[플레이어 ${t}턴 행동]`,
        action,
        '',
        '기획서 규칙과 누적 상태에 따라 눈에 보이고 귀에 들리는 즉각적 물리 결과만 1~3문장으로 건조하게 판정하고, 탈출 조건 충족 여부를 cleared(true/false)로 JSON 출력하세요. 안내·힌트·선택지·링크/규칙 해설은 절대 금지입니다.',
      ].join('\n'),
      signal,
    });
    const gmObj = extractJsonObject(gmRaw);
    const gmOutcome = String(gmObj?.outcome || gmRaw).trim();
    const isCleared = Boolean(gmObj?.cleared) || /\[상태:\s*탈출성공\]/.test(gmOutcome);

    turns.push({
      turn: t,
      thought,
      action,
      impression,
      gmOutcome: gmOutcome.replace(/\[상태:[^\]]+\]/g, '').trim(),
      cleared: isCleared,
    });

    historyLines.push(`[${t}턴 플레이어 행동]\n${action}`);
    historyLines.push(`[${t}턴 GM 결과]\n${gmOutcome}`);

    if (isCleared) {
      cleared = true;
      appendGenLog(gen.id, 'info', `${t}턴 만에 블라인드 탈출 성공!`, idx, `2/3 턴 ${t}`);
      break;
    }
  }

  const frictionPoints = turns
    .map((tr) => tr.impression)
    .filter((imp) => imp && imp !== '없음');

  return {
    canSolveNaturally: cleared,
    naturalnessReason: cleared
      ? `${turns.length}턴 만에 힌트 없이 블라인드 탈출 성공`
      : gaveUp
        ? `${turns.length}턴에서 합리적 돌파구를 찾지 못해 포기`
        : `${maxTurns}턴 내에 탈출하지 못함`,
    initialScene,
    turns,
    steps: turns.map((tr) => ({
      stepNumber: tr.turn,
      observedCue: tr.impression || `${tr.turn}턴 상황`,
      thoughtProcess: tr.thought,
      actionTaken: tr.action,
      result: tr.gmOutcome,
    })),
    finalSolution: turns.length > 0 ? turns[turns.length - 1].action : '',
    frictionPoints,
  };
}

async function runCriticStage(params: {
  gen: GenerationRow;
  designObj: Record<string, unknown>;
  solverObj: Record<string, unknown>;
  criticSlot: ProviderSlot;
  idx: number;
  signal: AbortSignal;
}): Promise<Record<string, unknown>> {
  const { gen, designObj, solverObj, criticSlot, idx, signal } = params;
  const slotLabel = (s: ProviderSlot) => `${s.providerId}${s.model ? ` (${s.model})` : ''}`;

  const criticSys = [
    gen.critic_prompt,
    '',
    '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
    JSON.stringify(CRITIC_SCHEMA_OBJ),
  ].join('\n');

  const criticUser = [
    '[레벨 기획서 전체 (숨은 링크 및 해법 포함)]',
    JSON.stringify(designObj, null, 2),
    '',
    '[실제 블라인드 멀티턴 플레이 로그 (턴별 체감 포함)]',
    JSON.stringify(solverObj, null, 2),
  ].join('\n');

  appendGenLog(gen.id, 'info', `통합 평가기(Critic) 호출 시작 — ${slotLabel(criticSlot)}`, idx, '3/3 평가기');
  const criticRaw = await callProviderLlm({
    providerId: criticSlot.providerId,
    modelOverride: criticSlot.model || undefined,
    temperature: 0.35,
    systemPrompt: criticSys,
    userPrompt: criticUser,
    signal,
    onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '3/3 평가기'),
  });
  const criticObj: Record<string, unknown> = extractJsonObject(criticRaw) || {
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

  return criticObj;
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
  const gmSlot: ProviderSlot = gen.gm_provider_id
    ? { providerId: gen.gm_provider_id, model: gen.gm_model || '' }
    : solverSlot;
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
    // Stage 1: Designer (v11 Developer Spec Format)
    const designerSys = [
      gen.designer_prompt,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify(DESIGNER_SCHEMA_OBJ),
    ].join('\n');

    const stageAxis = STAGE_AXES[(idx - 1 + (gen.number - 1) * 3) % STAGE_AXES.length];
    const designerUser = [
      dbBrief,
      '',
      `세대: Gen ${gen.number} / 후보 번호: #${idx}`,
      `[이번 후보의 권장 축 (다양성 분산용)]`,
      stageAxis,
      '',
      '위 조건을 참고해 개발자가 바로 구현할 수 있는 WishWalk 레벨 기획서 1건을 순수 JSON으로 작성하세요.',
    ].join('\n');

    appendGenLog(gen.id, 'info', `제작기(Designer) 호출 시작 — ${slotLabel(designerSlot)}`, idx, '1/3 제작기');
    const designerRaw = await callProviderLlm({
      providerId: designerSlot.providerId,
      modelOverride: designerSlot.model || undefined,
      temperature: 0.9,
      systemPrompt: designerSys,
      userPrompt: designerUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '1/3 제작기'),
    });
    const designObj = normalizeDesignForCompat(
      extractJsonObject(designerRaw) || {
        title: `후보 #${idx}`,
        concept: designerRaw.slice(0, 120),
        narrative: designerRaw,
      },
      `후보 #${idx}`
    );
    designObj._meta = {
      designer: slotLabel(designerSlot),
      solver: slotLabel(solverSlot),
      gm: slotLabel(gmSlot),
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
      `[2/3 멀티턴 플레이 중] ${String(designObj.concept || '')}`,
      JSON.stringify(designObj),
      new Date().toISOString(),
      candId
    );

    // Stage 2: Multi-Turn GM <-> Blind Player Loop
    const solverObj = await runInteractiveSolverLoop({
      gen,
      designObj,
      solverSlot,
      gmSlot,
      idx,
      signal,
    });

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
      `[3/3 통합 평가 중] ${String(designObj.concept || '')}`,
      JSON.stringify(solverObj),
      Boolean(solverObj.canSolveNaturally) ? 1 : 0,
      new Date().toISOString(),
      candId
    );

    // Stage 3: Integrated Evaluator v2
    const criticObj = await runCriticStage({
      gen,
      designObj,
      solverObj,
      criticSlot,
      idx,
      signal,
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
    appendGenLog(gen.id, 'info', `후보 완료 (${score}점, ${passed ? '블라인드 클리어' : '미클리어'})`, idx, '완료');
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
  const gmSlot: ProviderSlot = gen.gm_provider_id
    ? { providerId: gen.gm_provider_id, model: gen.gm_model || '' }
    : solverSlot;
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

    // Strip internal metadata from previous design to reduce noise
    const prevDesignClean = { ...(parentCand.design || {}) };
    delete prevDesignClean._meta;

    const feedbackPriorityBlock = [
      '[1. 사람 피드백 — 최우선 반영]',
      roundNote.trim() ? `- 이번 라운드 공통 지시: ${roundNote.trim()}` : '',
      parentCand.humanSummary.trim()
        ? `- 종합 피드백: ${parentCand.humanSummary.trim()}`
        : '- 종합 피드백: (없음)',
      humanComments.length > 0 ? humanComments.join('\n') : '- 인라인 댓글: (없음)',
      '',
      '[2. 평가기 핵심 결함 및 일상 자연스러움 진단]',
      `이전 점수: ${parentCand.score}점 / 블라인드 클리어: ${parentCand.passedStage1 ? '성공' : '실패'}`,
      `요약: ${String(parentCand.critic.summary || '(없음)')}`,
      parentCand.critic.naturalnessReview
        ? `일상 자연스러움 진단: ${String(parentCand.critic.naturalnessReview)}`
        : '',
      `카테고리: ${(parentCand.categories || []).join(', ') || '(없음)'}`,
      acceptedCritiques.length > 0 ? acceptedCritiques.join('\n') : '(개별 비평 없음)',
      rejectedCritiques.length > 0 ? `\n[무시할 부적절 비평]\n${rejectedCritiques.join('\n')}` : '',
      '',
      '[3. 이전 버전 블라인드 플레이 로그]',
      JSON.stringify(
        {
          canSolveNaturally: parentCand.solver.canSolveNaturally,
          naturalnessReason: parentCand.solver.naturalnessReason,
          turns: parentCand.solver.turns,
          frictionPoints: parentCand.solver.frictionPoints,
        },
        null,
        2
      ),
    ]
      .filter((line) => line !== '')
      .join('\n');

    const antiBandAidRules = [
      '[절대 금지 — 1차원적 회피·땜질 패턴 (하나라도 쓰면 개선 실패)]',
      '1. 쪽지·명판·표식·빛나는 실 추가 회피 금지: "단서 부족/눈치채기 어렵다" 지적에 설명 쪽지·각인·시각 효과를 덧붙여 떠먹이지 마세요. 플레이어가 자연스럽게 만질 수밖에 없는 일상 동작에서 물리적 이상 반응이 드러나게 구조를 바꾸세요.',
      '2. 이름만 갈아끼우기(리네이밍) 금지: "억지 장치방" 지적에 바닥 발판을 "마룻바닥"으로, 도르래를 "커튼줄"로 이름만 바꾸지 마세요. 그 장치 메커니즘 자체를 버리고, 그 방에 원래 존재하는 일상 사물의 고유 동작으로 재설계하세요.',
      '3. 예외 금지·잠금장치 덧대기 금지: "우회/모순" 지적에 임의 자물쇠·유리관·"이건 못 만진다" 같은 예외 규칙을 덧붙여 땜질하지 마세요. 핵심 규칙 자체의 상호작용을 다듬어 해결하세요.',
      '4. 기믹 삭제·하향 평준화 금지: 지적받은 요소를 통째로 빼서 재미없는 1단계 직선 퍼즐로 만들지 마세요. 핵심 "아하!"의 밀도를 유지하거나 더 날카롭게 만드세요.',
      '5. 관측창·구멍 뚫기 땜질 금지: "시야선 단절" 지적에 대충 창살/유리창을 뚫지 말고, 방 배치와 오브젝트 위치 자체를 재배치하세요.',
      '- 보존할 것은 오직 핵심 발상(coreGimmick) 1문장뿐입니다. 구조적 결함이면 기존 방/오브젝트를 복사하지 말고 과감히 갈아엎으세요.',
    ].join('\n');

    // Stage 1-A: Root-cause redesign plan (breaks copy-paste anchoring & 1D band-aid evasion)
    appendGenLog(
      gen.id,
      'info',
      `[1-A] 근본 원인 수정 설계 중 (이전 ${parentCand.score}점) — ${slotLabel(designerSlot)}`,
      idx,
      '1/3 개선 설계'
    );
    const planSys = [
      '당신은 WishWalk 퍼즐 레벨의 수석 리디자인 디렉터입니다.',
      '당신의 임무는 기존 초안의 결함을 **1차원적 땜질/회피 없이 근본 구조에서 해결하는 수정 설계도**를 먼저 세우는 것입니다.',
      '',
      antiBandAidRules,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요:',
      JSON.stringify({
        preserveCore: '반드시 살릴 핵심 발상(coreGimmick) 1문장',
        issues: [
          {
            problem: '해결해야 할 핵심 결함 (사람 피드백·major 비평)',
            bandAidToAvoid: '절대 하면 안 되는 1차원적 회피/땜질 방식',
            rootCauseFix: '방 구조·일상 사물·상호작용 규칙 자체를 바꾸는 근본 해결안',
          },
        ],
        redesignBlueprint: '새 방 배치·교체할 오브젝트·핵심 상호작용 흐름 요약 (3~6문장)',
      }),
    ].join('\n');

    const planUser = [
      feedbackPriorityBlock,
      '',
      '[4. 이전 버전 기획서 (참고용 — 구조 결함이면 과감히 갈아엎을 것)]',
      JSON.stringify(prevDesignClean, null, 2),
      '',
      '위 사람 피드백과 평가기 결함을 빠짐없이 1:1로 진단하고, 1차원적 회피를 배제한 근본 수정 설계도 JSON을 작성하세요.',
    ].join('\n');

    const planRaw = await callProviderLlm({
      providerId: designerSlot.providerId,
      modelOverride: designerSlot.model || undefined,
      temperature: 0.45,
      systemPrompt: planSys,
      userPrompt: planUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '1/3 개선 설계'),
    });
    const planObj = extractJsonObject(planRaw);

    // Stage 1-B: Write full redesigned level spec following the root-cause blueprint
    const designerSys = [
      gen.designer_prompt,
      '',
      '당신은 지금 위에서 수립한 **근본 수정 설계도(Redesign Blueprint)**를 바탕으로, 기존 초안의 결함을 구조적으로 해결한 새 레벨 기획서를 작성하는 단계입니다.',
      '- 최우선 순위는 **사람의 피드백**(종합 메모, 인라인 댓글, 👍/👎, 대댓글, 라운드 공통 지시)과 **근본 수정 설계도**입니다.',
      '- 사람이 👎(부적절) 표시한 비평은 무시하세요.',
      '',
      antiBandAidRules,
      '',
      '반드시 순수 JSON 객체 하나만 출력하세요. 형식:',
      JSON.stringify({
        changeNote: '이전 버전 대비 땜질이 아닌 어떤 구조적 변경으로 결함을 해결했는지 요약 (2~3문장)',
        ...DESIGNER_SCHEMA_OBJ,
      }),
    ].join('\n');

    const designerUser = [
      '[최우선 — 근본 수정 설계도 (반드시 이 설계대로 구조를 재작성)]',
      planObj ? JSON.stringify(planObj, null, 2) : planRaw.slice(0, 2000),
      '',
      feedbackPriorityBlock,
      '',
      dbBrief,
      '',
      '[참고용 이전 버전 기획서 — 복사 금지, 설계도에 따라 새로 작성]',
      JSON.stringify(prevDesignClean, null, 2),
      '',
      '위 근본 수정 설계도와 사람 피드백을 100% 반영해 개선된 레벨 기획서 JSON을 작성하세요.',
    ].join('\n');

    appendGenLog(
      gen.id,
      'info',
      `[1-B] 개선 기획서 작성 시작 (이전 ${parentCand.score}점) — ${slotLabel(designerSlot)}`,
      idx,
      '1/3 개선 제작기'
    );
    const designerRaw = await callProviderLlm({
      providerId: designerSlot.providerId,
      modelOverride: designerSlot.model || undefined,
      temperature: 0.65,
      systemPrompt: designerSys,
      userPrompt: designerUser,
      signal,
      onLog: (lvl, msg) => appendGenLog(gen.id, lvl, msg, idx, '1/3 개선 제작기'),
    });
    const designObj = normalizeDesignForCompat(
      extractJsonObject(designerRaw) || {
        title: parentCand.title,
        concept: designerRaw.slice(0, 120),
        narrative: designerRaw,
        changeNote: '응답 JSON 파싱 실패',
      },
      parentCand.title
    );
    const changeNote = String(designObj.changeNote || '').trim();
    designObj._meta = {
      designer: slotLabel(designerSlot),
      solver: slotLabel(solverSlot),
      gm: slotLabel(gmSlot),
      critic: slotLabel(criticSlot),
    };

    currentStage = '2/3 풀이기';
    db.prepare(
      `UPDATE level_gen_candidates
       SET title = ?, concept = ?, design_json = ?, change_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      String(designObj.title || parentCand.title),
      `[2/3 멀티턴 플레이 중] ${String(designObj.concept || '')}`,
      JSON.stringify(designObj),
      changeNote,
      new Date().toISOString(),
      candId
    );

    // Stage 2: Multi-Turn GM <-> Blind Player Loop
    const solverObj = await runInteractiveSolverLoop({
      gen,
      designObj,
      solverSlot,
      gmSlot,
      idx,
      signal,
    });

    currentStage = '3/3 평가기';
    db.prepare(
      `UPDATE level_gen_candidates
       SET concept = ?, solver_json = ?, passed_stage1 = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      `[3/3 통합 평가 중] ${String(designObj.concept || '')}`,
      JSON.stringify(solverObj),
      Boolean(solverObj.canSolveNaturally) ? 1 : 0,
      new Date().toISOString(),
      candId
    );

    // Stage 3: Integrated Evaluator v2
    const criticObj = await runCriticStage({
      gen,
      designObj,
      solverObj,
      criticSlot,
      idx,
      signal,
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
  gmPrompt?: string;
  designerProviderId: string;
  designerModel?: string;
  solverProviderId: string;
  solverModel?: string;
  criticProviderId: string;
  criticModel?: string;
  evolverProviderId?: string;
  evolverModel?: string;
  gmProviderId?: string;
  gmModel?: string;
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
      gm_provider_id, gm_model, gm_prompt, round_note,
      designer_pool_json, solver_pool_json, critic_pool_json, doc_ids_json,
      parent_generation_id, evolution_notes, created_by, created_at
    ) VALUES (?, ?, ?, ?, 'running', ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
    (params.gmProviderId || '').trim(),
    (params.gmModel || '').trim(),
    (params.gmPrompt || '').trim() || DEFAULT_GM_PROMPT,
    (params.roundNote || '').trim(),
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

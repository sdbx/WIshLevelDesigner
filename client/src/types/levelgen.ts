export type ProviderKind = 'codex' | 'agy' | 'openai_compat';

export interface LlmProviderRecord {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  hasApiKey: boolean;
  defaultModel: string;
  effort: 'low' | 'medium' | 'high' | string;
  createdAt: string;
  builtIn: boolean;
}

export interface AgyStatusInfo {
  installed: boolean;
  loggedIn: boolean;
  message: string;
}

export interface AgyLoginSession {
  id: string;
  status: 'starting' | 'pending' | 'success' | 'error';
  loginUrl: string | null;
  rawOutput: string;
  error: string | null;
}

export interface DefaultPrompts {
  designerPrompt: string;
  solverPrompt: string;
  criticPrompt: string;
  gmPrompt?: string;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface ProviderSlot {
  providerId: string;
  model: string;
}

export interface SessionRecord {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  generationCount: number;
  latestGenNumber: number;
}

export interface GenerationRecord {
  id: string;
  sessionId: string;
  mode: 'fresh' | 'refine';
  number: number;
  status: 'running' | 'completed' | 'stopped' | string;
  targetCount: number;
  completedCount: number;
  passedCount: number;
  failedCount: number;
  concurrency: number;
  designerPrompt: string;
  solverPrompt: string;
  criticPrompt: string;
  gmPrompt?: string;
  designerProviderId: string;
  designerModel: string;
  solverProviderId: string;
  solverModel: string;
  criticProviderId: string;
  criticModel: string;
  evolverProviderId: string;
  evolverModel: string;
  gmProviderId?: string;
  gmModel?: string;
  designerPool?: ProviderSlot[];
  solverPool?: ProviderSlot[];
  criticPool?: ProviderSlot[];
  docIds?: string[];
  parentGenerationId: string | null;
  evolutionNotes: string;
  createdBy: string;
  createdAt: string;
}

export interface DesignDoor {
  label?: string;
  side?: 'top' | 'right' | 'bottom' | 'left' | string;
  gridX?: number;
  gridY?: number;
}

export interface DesignGridNote {
  gridX?: number;
  gridY?: number;
  label?: string;
  detail?: string;
}

export interface ProposedItem {
  name: string;
  value?: number;
  description?: string;
}

export interface ProposedAttribute {
  name: string;
  type?: 'tag' | 'number' | 'text' | string;
  description?: string;
}

export interface ProposedAction {
  name: string;
  category?: string;
  description?: string;
}

export interface DesignRoomSummary {
  name?: string;
  role?: string;
  description?: string;
}

export interface ProposedRoom {
  name: string;
  description?: string;
}

export interface SpecRoom {
  name?: string;
  layout?: string;
  doors?: string[];
}

export interface SpecObject {
  name?: string;
  room?: string;
  state?: string;
  interactions?: string[];
  hiddenLinks?: string[];
}

export interface DesignPayload {
  title?: string;
  concept?: string;
  stageType?: string;
  roomConcept?: string;
  abilities?: string[];
  unlock?: string | null;
  coreGimmick?: string;
  whyFun?: string;
  rooms?: SpecRoom[];
  objects?: SpecObject[];
  goal?: string;
  solution?: string[];
  altSolutions?: string[];
  newDb?: {
    items?: Array<{ name?: string; description?: string; value?: number }>;
    actions?: Array<{ name?: string; description?: string; category?: string }>;
  };
  narrative?: string;
  clues?: string[];
  roomsSummary?: DesignRoomSummary[];
  roomDescription?: string;
  gridSize?: number;
  doors?: DesignDoor[];
  gridNotes?: DesignGridNote[];
  usedExistingDb?: {
    items?: string[];
    attributes?: string[];
    actions?: string[];
    rooms?: string[];
  };
  proposedNewDb?: {
    items?: ProposedItem[];
    attributes?: ProposedAttribute[];
    actions?: ProposedAction[];
    rooms?: ProposedRoom[];
  };
  intendedSolution?: {
    summary?: string;
    steps?: string[];
  };
  _meta?: {
    designer?: string;
    solver?: string;
    gm?: string;
    critic?: string;
  };
}

export interface SolverStep {
  stepNumber?: number;
  observedCue?: string;
  thoughtProcess?: string;
  actionTaken?: string;
  result?: string;
}

export interface SolverTurn {
  turn: number;
  thought: string;
  action: string;
  impression?: string;
  gmOutcome: string;
  cleared?: boolean;
}

export interface SolverPayload {
  canSolveNaturally?: boolean;
  naturalnessReason?: string;
  initialScene?: string;
  turns?: SolverTurn[];
  steps?: SolverStep[];
  finalSolution?: string;
  frictionPoints?: string[];
}

export interface CriticItem {
  id: string;
  category: string;
  severity: 'major' | 'minor' | 'info' | string;
  title: string;
  detail: string;
  vote?: 'up' | 'down' | null;
  humanReply?: string;
}

export interface CriticBreakdown {
  atmosphereAndNaturalness?: number;
  funAndAha?: number;
  playerDiscovery?: number;
  implementability?: number;
}

export interface CriticPayload {
  score?: number;
  breakdown?: CriticBreakdown;
  verdict?: string;
  summary?: string;
  naturalnessReview?: string;
  categories?: string[];
  critiques?: CriticItem[];
}

export interface CandidateComment {
  id: string;
  candidateId: string;
  pane: 'problem' | 'solver' | 'critic';
  quote: string;
  comment: string;
  author: string;
  createdAt: string;
}

export interface CandidateRecord {
  id: string;
  generationId: string;
  idx: number;
  status: 'running' | 'done' | 'failed' | string;
  title: string;
  concept: string;
  design: DesignPayload;
  solver: SolverPayload;
  critic: CriticPayload;
  score: number;
  passedStage1: boolean;
  categories: string[];
  decision: 'accepted' | 'discarded';
  hallOfFame: boolean;
  hallCategory: string;
  humanSummary: string;
  parentCandidateId: string | null;
  lineageId: string;
  prevScore: number | null;
  changeNote: string;
  exportedRoomId: string | null;
  exportedMapId: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  comments: CandidateComment[];
}

export interface EvolutionResult {
  designerPrompt: string;
  solverPrompt: string;
  criticPrompt: string;
  gmPrompt?: string;
  changeSummary: string;
  stats: {
    candidateCount: number;
    totalComments: number;
    totalHumanSummaries: number;
    upVotes: number;
    downVotes: number;
    hallOfFameCount: number;
    topCategories: Array<{ name: string; count: number }>;
  };
}

export interface GenerationLogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error';
  candIdx?: number;
  stage?: string;
  message: string;
}

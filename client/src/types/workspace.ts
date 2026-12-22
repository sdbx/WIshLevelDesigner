export type EntityType = 'item' | 'attr' | 'action' | 'room';

export type AttributeType = 'tag' | 'number' | 'text';

export interface AttributeRecord {
  id: string;
  name: string;
  type: AttributeType;
  color: string;
  description: string;
  order: number;
}

export interface ItemAttributeValue {
  attributeId: string;
  value?: string | number | boolean;
}

export interface ItemRecord {
  id: string;
  name: string;
  value: number;
  description: string;
  attributes: ItemAttributeValue[];
  images: string[];
  order: number;
}

export interface ActionRecord {
  id: string;
  name: string;
  category: string;
  description: string;
  order: number;
}

export type DoorSide = 'top' | 'right' | 'bottom' | 'left';

export interface RoomDoor {
  id: string;
  label: string;
  gridX: number; // 0..9
  gridY: number; // 0..9
  side: DoorSide;
}

export interface RoomSolution {
  id: string;
  title: string;
  actionIds: string[];
  itemIds: string[];
  note: string;
}

export interface AnnotationBox {
  id: string;
  type: 'text' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
  bgColor?: string;
}

export interface RoomRecord {
  id: string;
  name: string;
  description: string;
  itemIds: string[];
  solutions: RoomSolution[];
  doors: RoomDoor[];
  annotations: AnnotationBox[];
  images: string[];
  order: number;
}

export type FileNodeType = 'folder' | 'idea' | 'levelmap' | 'pipeline' | 'aichat';

export interface FileNode {
  id: string;
  parentId: string | null;
  name: string;
  type: FileNodeType;
  order: number;
  createdAt: string;
}

export interface IdeaDocRecord {
  id: string;
  content: string;
  externalUpdatedAt?: number;
}

export interface LevelMapNode {
  id: string;
  roomId: string;
  x: number;
  y: number;
}

export type EdgeCurveStyle = 'bezier' | 'arc' | 'orthogonal' | 'straight';
export type EdgeArrowStyle = 'none' | 'forward' | 'both';

export interface LevelMapEdge {
  id: string;
  sourceNodeId: string;
  sourceDoorId: string;
  targetNodeId: string;
  targetDoorId: string;
  label?: string;
  color?: string;
  curveStyle?: EdgeCurveStyle;
  arrowStyle?: EdgeArrowStyle;
  controlOffsetX?: number;
  controlOffsetY?: number;
}

export interface LevelMapAiNode {
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  content: string;
  allowDbWrite?: boolean;
  allowWebSearch?: boolean;
  cachedOutput?: string;
  cachedImageUrl?: string;
  cachedAt?: string;
  lastToolLogs?: AiToolLog[];
}

export interface LevelMapRecord {
  id: string;
  nodes: LevelMapNode[];
  edges: LevelMapEdge[];
  annotations: AnnotationBox[];
  aiNodes?: LevelMapAiNode[];
  pipelineNodes?: PipelineNode[];
  pipelineEdges?: PipelineEdge[];
}

export type PipelineNodeType = 'text' | 'image' | 'ai' | 'output-text' | 'output-image';

export interface AiToolLog {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export interface PipelineNode {
  id: string;
  type: PipelineNodeType;
  title: string;
  x: number;
  y: number;
  width: number;
  // Text node or AI prompt
  content: string;
  // Optional reference/input image URL for 'image' nodes
  imageUrl?: string;
  // AI node options
  allowDbWrite?: boolean;
  allowWebSearch?: boolean;
  // Cached execution output
  cachedOutput?: string;
  cachedImageUrl?: string;
  cachedAt?: string;
  lastToolLogs?: AiToolLog[];
  // Server-side live execution status (synced via Yjs)
  runStatus?: 'idle' | 'queued' | 'running' | 'error';
  runError?: string;
  runStartedBy?: string;
  runStartedAt?: string;
}

export interface PipelineEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
}

export interface PipelineRecord {
  id: string;
  nodes: PipelineNode[];
  edges: PipelineEdge[];
}

export interface HistorySnapshotItem {
  id: string;
  actor: string;
  source: string;
  summary: string;
  created_at: string;
}

export interface AiSettings {
  model: string;
  reasoningEffort: 'low' | 'medium' | 'high';
  authMode: 'codex' | 'apikey';
  hasApiKey: boolean;
}

export interface CodexStatusInfo {
  installed: boolean;
  loggedIn: boolean;
  message: string;
}

export interface DeviceAuthSession {
  id: string;
  status: 'starting' | 'pending' | 'success' | 'error';
  verificationUrl: string | null;
  userCode: string | null;
  rawOutput: string;
  error: string | null;
}

export interface BrowserLoginSession {
  id: string;
  status: 'starting' | 'pending' | 'success' | 'error';
  loginUrl: string | null;
  rawOutput: string;
  error: string | null;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  senderName?: string;
  senderColor?: string;
  toolLogs?: AiToolLog[];
  backupSnapshotId?: string | null;
  createdAt: string;
}

export interface AiChatFileRecord {
  id: string;
  messages: AiChatMessage[];
  allowDbWrite?: boolean;
  allowWebSearch?: boolean;
  includePageContext?: boolean;
  isRunning?: boolean;
  runningBy?: string;
  runningStartedAt?: string;
}

export interface AuthUser {
  userId: string;
  username: string;
  displayName: string;
  role: string;
  color: string;
}

export interface InviteCodeInfo {
  code: string;
  created_by: string | null;
  max_uses: number;
  used_count: number;
  created_at: string;
}

export type TabKind =
  | 'db-items'
  | 'db-attributes'
  | 'db-actions'
  | 'db-rooms'
  | 'idea'
  | 'levelmap'
  | 'room-editor'
  | 'pipeline'
  | 'aichat'
  | 'levelgen';

export interface WorkspaceTab {
  id: string;
  kind: TabKind;
  title: string;
  resourceId?: string;
}

export interface InspectorTarget {
  type: EntityType;
  id: string;
}

export interface BacklinkRef {
  sourceType: 'room' | 'item' | 'action' | 'attribute' | 'idea' | 'levelmap';
  sourceId: string;
  sourceName: string;
  context: string;
}

export interface PeerAwareness {
  clientId: number;
  user?: {
    userId: string;
    displayName: string;
    color: string;
  };
  activeTabId?: string;
  activeTabTitle?: string;
  levelMapCursor?: {
    mapId: string;
    x: number;
    y: number;
  };
}

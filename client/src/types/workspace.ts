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

export type FileNodeType = 'folder' | 'idea' | 'levelmap';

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
}

export interface LevelMapNode {
  id: string;
  roomId: string;
  x: number;
  y: number;
}

export interface LevelMapEdge {
  id: string;
  sourceNodeId: string;
  sourceDoorId: string;
  targetNodeId: string;
  targetDoorId: string;
}

export interface LevelMapRecord {
  id: string;
  nodes: LevelMapNode[];
  edges: LevelMapEdge[];
  annotations: AnnotationBox[];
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
  | 'room-editor';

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

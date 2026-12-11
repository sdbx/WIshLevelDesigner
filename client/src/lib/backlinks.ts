import type {
  ActionRecord,
  AiChatFileRecord,
  AttributeRecord,
  BacklinkRef,
  EntityType,
  FileNode,
  IdeaDocRecord,
  ItemRecord,
  LevelMapRecord,
  PipelineRecord,
  RoomRecord,
} from '../types/workspace';

export interface WorkspaceSnapshot {
  attributes: AttributeRecord[];
  items: ItemRecord[];
  actions: ActionRecord[];
  rooms: RoomRecord[];
  files: FileNode[];
  ideaDocs: Record<string, IdeaDocRecord>;
  levelMaps: Record<string, LevelMapRecord>;
  pipelines: Record<string, PipelineRecord>;
  aiChats: Record<string, AiChatFileRecord>;
}

const MENTION_REGEX = /\[\[(item|attr|action|room):([^\]]+)\]\]/g;
const HTML_MENTION_SPAN_REGEX = /<span\b[^>]*data-entity-mention[^>]*>/gi;

export function extractMentions(text: string): Array<{ type: EntityType; id: string }> {
  const results: Array<{ type: EntityType; id: string }> = [];
  if (!text) return results;

  let match: RegExpExecArray | null;
  const regex = new RegExp(MENTION_REGEX.source, 'g');
  while ((match = regex.exec(text)) !== null) {
    results.push({ type: match[1] as EntityType, id: match[2] });
  }

  const htmlRegex = new RegExp(HTML_MENTION_SPAN_REGEX.source, 'gi');
  while ((match = htmlRegex.exec(text)) !== null) {
    const tag = match[0];
    const typeMatch = tag.match(/data-entity-type=["'](item|attr|action|room)["']/i);
    const idMatch = tag.match(/data-entity-id=["']([^"']+)["']/i);
    if (typeMatch && idMatch) {
      results.push({ type: typeMatch[1] as EntityType, id: idMatch[1] });
    }
  }

  return results;
}

export function computeBacklinks(
  targetType: EntityType,
  targetId: string,
  snapshot: WorkspaceSnapshot
): BacklinkRef[] {
  const refs: BacklinkRef[] = [];
  const seen = new Set<string>();

  const pushRef = (ref: BacklinkRef) => {
    const key = `${ref.sourceType}:${ref.sourceId}:${ref.context}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push(ref);
  };

  const hasMention = (text: string) =>
    extractMentions(text).some((m) => m.type === targetType && m.id === targetId);

  // Check rooms
  for (const room of snapshot.rooms) {
    if (targetType === 'item' && room.itemIds.includes(targetId)) {
      pushRef({
        sourceType: 'room',
        sourceId: room.id,
        sourceName: room.name || '이름 없는 방',
        context: '방 배치 아이템 리스트',
      });
    }
    for (const sol of room.solutions || []) {
      if (targetType === 'action' && sol.actionIds.includes(targetId)) {
        pushRef({
          sourceType: 'room',
          sourceId: room.id,
          sourceName: room.name || '이름 없는 방',
          context: `${sol.title} — 필요 행동`,
        });
      }
      if (targetType === 'item' && sol.itemIds.includes(targetId)) {
        pushRef({
          sourceType: 'room',
          sourceId: room.id,
          sourceName: room.name || '이름 없는 방',
          context: `${sol.title} — 필요 아이템`,
        });
      }
      if (hasMention(sol.note)) {
        pushRef({
          sourceType: 'room',
          sourceId: room.id,
          sourceName: room.name || '이름 없는 방',
          context: `${sol.title} 메모 멘션`,
        });
      }
    }
    if (!(targetType === 'room' && targetId === room.id) && hasMention(room.description)) {
      pushRef({
        sourceType: 'room',
        sourceId: room.id,
        sourceName: room.name || '이름 없는 방',
        context: '방 설명 멘션',
      });
    }
  }

  // Check items
  for (const item of snapshot.items) {
    if (
      targetType === 'attr' &&
      (item.attributes || []).some((a) => a.attributeId === targetId)
    ) {
      pushRef({
        sourceType: 'item',
        sourceId: item.id,
        sourceName: item.name || '이름 없는 아이템',
        context: '아이템 속성',
      });
    }
    if (!(targetType === 'item' && targetId === item.id) && hasMention(item.description)) {
      pushRef({
        sourceType: 'item',
        sourceId: item.id,
        sourceName: item.name || '이름 없는 아이템',
        context: '아이템 설명 멘션',
      });
    }
  }

  // Check actions
  for (const action of snapshot.actions) {
    if (!(targetType === 'action' && targetId === action.id) && hasMention(action.description)) {
      pushRef({
        sourceType: 'action',
        sourceId: action.id,
        sourceName: action.name || '이름 없는 행위',
        context: '행위 설명 멘션',
      });
    }
  }

  // Check attributes
  for (const attr of snapshot.attributes) {
    if (!(targetType === 'attr' && targetId === attr.id) && hasMention(attr.description)) {
      pushRef({
        sourceType: 'attribute',
        sourceId: attr.id,
        sourceName: attr.name || '이름 없는 속성',
        context: '속성 설명 멘션',
      });
    }
  }

  // Check ideaDocs
  const fileMap = new Map(snapshot.files.map((f) => [f.id, f]));
  for (const [docId, doc] of Object.entries(snapshot.ideaDocs)) {
    if (hasMention(doc.content)) {
      const file = fileMap.get(docId);
      pushRef({
        sourceType: 'idea',
        sourceId: docId,
        sourceName: file?.name || '아이디어 문서',
        context: '아이디어 문서 멘션',
      });
    }
  }

  // Check levelMaps
  if (targetType === 'room') {
    for (const [mapId, map] of Object.entries(snapshot.levelMaps)) {
      if ((map.nodes || []).some((n) => n.roomId === targetId)) {
        const file = fileMap.get(mapId);
        pushRef({
          sourceType: 'levelmap',
          sourceId: mapId,
          sourceName: file?.name || '레벨디자인 맵',
          context: '레벨디자인 캔버스에 배치됨',
        });
      }
    }
  }

  return refs;
}

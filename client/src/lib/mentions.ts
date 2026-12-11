import type {
  ActionRecord,
  AttributeRecord,
  EntityType,
  ItemRecord,
  RoomRecord,
} from '../types/workspace';

export interface EntityLookup {
  items: ItemRecord[];
  attributes: AttributeRecord[];
  actions: ActionRecord[];
  rooms: RoomRecord[];
}

export function normalizeEntityType(raw: string): EntityType | null {
  const key = raw.trim().toLowerCase();
  if (key === 'item' || key === '아이템') return 'item';
  if (key === 'attr' || key === 'attribute' || key === '속성') return 'attr';
  if (key === 'action' || key === '행위' || key === '행동') return 'action';
  if (key === 'room' || key === '방') return 'room';
  return null;
}

function findInList(
  list: Array<{ id: string; name: string }>,
  ref: string
): { id: string; name: string } | undefined {
  const byId = list.find((entry) => entry.id === ref);
  if (byId) return byId;
  const lowerRef = ref.toLowerCase();
  return list.find((entry) => (entry.name || '').trim().toLowerCase() === lowerRef);
}

export function resolveMentionToken(
  rawInner: string,
  lookup: EntityLookup
): { type: EntityType; id: string } | null {
  const trimmed = rawInner.trim();
  if (!trimmed) return null;

  const pipeIdx = trimmed.indexOf('|');
  const target = (pipeIdx >= 0 ? trimmed.slice(0, pipeIdx) : trimmed).trim();
  if (!target) return null;

  const colonIdx = target.indexOf(':');
  if (colonIdx >= 0) {
    const rawType = target.slice(0, colonIdx).trim();
    const rawRef = target.slice(colonIdx + 1).trim();
    if (!rawRef) return null;

    const type = normalizeEntityType(rawType);
    if (!type) return null;

    const list =
      type === 'item'
        ? lookup.items
        : type === 'attr'
        ? lookup.attributes
        : type === 'action'
        ? lookup.actions
        : lookup.rooms;

    const found = findInList(list, rawRef);
    if (found) {
      return { type, id: found.id };
    }
    return { type, id: rawRef };
  }

  const buckets: Array<{ type: EntityType; list: Array<{ id: string; name: string }> }> = [
    { type: 'item', list: lookup.items },
    { type: 'room', list: lookup.rooms },
    { type: 'action', list: lookup.actions },
    { type: 'attr', list: lookup.attributes },
  ];

  for (const bucket of buckets) {
    const byId = bucket.list.find((entry) => entry.id === target);
    if (byId) return { type: bucket.type, id: byId.id };
  }

  const lowerTarget = target.toLowerCase();
  for (const bucket of buckets) {
    const byName = bucket.list.find(
      (entry) => (entry.name || '').trim().toLowerCase() === lowerTarget
    );
    if (byName) return { type: bucket.type, id: byName.id };
  }

  return null;
}

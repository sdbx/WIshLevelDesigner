import type { IncomingMessage } from 'node:http';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { v4 as uuidv4 } from 'uuid';
import * as Y from 'yjs';
import { WebSocketServer, type WebSocket } from 'ws';
import { verifyToken } from './auth.js';
import { db } from './db.js';

const DOC_NAME = 'wishwalk-workspace';
const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const TOP_LEVEL_MAPS = [
  'attributes',
  'items',
  'actions',
  'rooms',
  'files',
  'ideaDocs',
  'levelMaps',
  'levelMapEntities',
  'pipelines',
  'aiChats',
  'chatMessages',
] as const;

interface WorkspaceSocket extends WebSocket {
  controlledIds: Set<number>;
  isAlive: boolean;
}

let liveDocRef: Y.Doc | null = null;

function seedInitialWorkspace(doc: Y.Doc): void {
  const attributes = doc.getMap('attributes');
  const items = doc.getMap('items');
  const actions = doc.getMap('actions');
  const rooms = doc.getMap('rooms');
  const files = doc.getMap('files');
  const ideaDocs = doc.getMap('ideaDocs');
  const levelMaps = doc.getMap('levelMaps');
  doc.getMap('levelMapEntities');
  doc.getMap('pipelines');
  doc.getMap('aiChats');
  doc.getMap('chatMessages');

  doc.transact(() => {
    const attrKeyId = 'attr-key';
    const attrFireId = 'attr-fire';
    const attrWeightId = 'attr-weight';

    attributes.set(attrKeyId, {
      id: attrKeyId,
      name: '열쇠',
      type: 'tag',
      color: '#d97706',
      description: '문이나 상자를 열 수 있는 키 아이템 속성',
      order: 0,
    });
    attributes.set(attrFireId, {
      id: attrFireId,
      name: '화염',
      type: 'tag',
      color: '#dc2626',
      description: '불을 붙이거나 얼음을 녹일 수 있는 속성',
      order: 1,
    });
    attributes.set(attrWeightId, {
      id: attrWeightId,
      name: '무게(kg)',
      type: 'number',
      color: '#2563eb',
      description: '압력 발판 퍼즐에 사용되는 무게 수치',
      order: 2,
    });

    const itemKeyId = 'item-rusty-key';
    const itemTorchId = 'item-torch';
    const itemStoneId = 'item-stone-tablet';

    items.set(itemKeyId, {
      id: itemKeyId,
      name: '녹슨 철 열쇠',
      value: 10,
      description: '오래된 철제 문에 맞는 열쇠. [[attr:attr-key]] 속성을 지님.',
      attributes: [{ attributeId: attrKeyId, value: true }],
      images: [],
      order: 0,
    });
    items.set(itemTorchId, {
      id: itemTorchId,
      name: '꺼진 횃불',
      value: 25,
      description: '기름이 묻어 있어 불씨에 닿으면 [[attr:attr-fire]] 효과를 낸다.',
      attributes: [
        { attributeId: attrFireId, value: true },
        { attributeId: attrWeightId, value: 1.5 },
      ],
      images: [],
      order: 1,
    });
    items.set(itemStoneId, {
      id: itemStoneId,
      name: '고대 석판',
      value: 150,
      description: '묵직한 석판. [[room:room-study]]의 비밀 장치를 작동시키는 단서.',
      attributes: [{ attributeId: attrWeightId, value: 8 }],
      images: [],
      order: 2,
    });

    const actIgniteId = 'act-ignite';
    const actUnlockId = 'act-unlock';
    const actPushId = 'act-press-plate';

    actions.set(actIgniteId, {
      id: actIgniteId,
      name: '화로에 불 붙이기',
      category: '상호작용',
      description: '[[item:item-torch]] 또는 [[attr:attr-fire]] 아이템을 화로에 사용해 숨겨진 기믹을 켠다.',
      order: 0,
    });
    actions.set(actUnlockId, {
      id: actUnlockId,
      name: '자물쇠 해제',
      category: '진행',
      description: '[[item:item-rusty-key]]로 잠긴 문을 개방한다.',
      order: 1,
    });
    actions.set(actPushId, {
      id: actPushId,
      name: '압력 발판 누르기',
      category: '퍼즐',
      description: '일정 이상의 [[attr:attr-weight]]를 가진 물체를 발판 위에 올려둔다.',
      order: 2,
    });

    const roomEntranceId = 'room-entrance';
    const roomStudyId = 'room-study';

    rooms.set(roomEntranceId, {
      id: roomEntranceId,
      name: '입구 홀',
      description: '모험가가 처음 진입하는 중앙 홀. 어두워서 [[item:item-torch]]이 필요하다.',
      itemIds: [itemTorchId, itemKeyId],
      solutions: [
        {
          id: 'sol-ent-1',
          title: '해법 1',
          actionIds: [actIgniteId],
          itemIds: [itemTorchId],
          note: '어둠을 밝히고 화로를 점화해 동쪽 문을 연다.',
        },
        {
          id: 'sol-ent-2',
          title: '해법 2',
          actionIds: [actUnlockId],
          itemIds: [itemKeyId],
          note: '구석 상자에서 열쇠를 찾아 바로 자물쇠를 푼다.',
        },
      ],
      doors: [
        { id: 'door-ent-right', label: '동쪽 철문', gridX: 9, gridY: 4, side: 'right' },
      ],
      annotations: [
        {
          id: 'ann-ent-1',
          type: 'text',
          x: 18,
          y: 22,
          width: 34,
          height: 20,
          content: '시작 지점\n중앙 화로 배치',
          bgColor: '#fef3c7',
        },
      ],
      images: [],
      order: 0,
    });

    rooms.set(roomStudyId, {
      id: roomStudyId,
      name: '비밀 서재',
      description: '[[room:room-entrance]] 동쪽 철문 너머의 서재. 발판 퍼즐이 있다.',
      itemIds: [itemStoneId],
      solutions: [
        {
          id: 'sol-sty-1',
          title: '해법 1',
          actionIds: [actPushId],
          itemIds: [itemStoneId],
          note: '고대 석판을 압력 발판 위에 올려 비밀 계단을 연다.',
        },
      ],
      doors: [
        { id: 'door-sty-left', label: '서쪽 입구', gridX: 0, gridY: 4, side: 'left' },
      ],
      annotations: [
        {
          id: 'ann-sty-1',
          type: 'text',
          x: 42,
          y: 35,
          width: 36,
          height: 20,
          content: '압력 발판 위치',
          bgColor: '#dbeafe',
        },
      ],
      images: [],
      order: 1,
    });

    const folderId = 'file-folder-stage1';
    const mapFileId = 'file-map-stage1';
    const ideaFileId = 'file-idea-welcome';
    const now = new Date().toISOString();

    files.set(folderId, {
      id: folderId,
      parentId: null,
      name: 'Stage 01 - 고대 유적',
      type: 'folder',
      order: 0,
      createdAt: now,
    });

    files.set(mapFileId, {
      id: mapFileId,
      parentId: folderId,
      name: '1층 메인 레벨디자인',
      type: 'levelmap',
      order: 0,
      createdAt: now,
    });

    files.set(ideaFileId, {
      id: ideaFileId,
      parentId: null,
      name: '기획 노트 & 가이드',
      type: 'idea',
      order: 1,
      createdAt: now,
    });

    writeLevelMapEntitiesFromRecord(doc, {
      id: mapFileId,
      nodes: [
        { id: 'node-1', roomId: roomEntranceId, x: 120, y: 140 },
        { id: 'node-2', roomId: roomStudyId, x: 480, y: 140 },
      ],
      edges: [
        {
          id: 'edge-1',
          sourceNodeId: 'node-1',
          sourceDoorId: 'door-ent-right',
          targetNodeId: 'node-2',
          targetDoorId: 'door-sty-left',
        },
      ],
      annotations: [
        {
          id: 'map-ann-1',
          type: 'text',
          x: 120,
          y: 40,
          width: 320,
          height: 68,
          content: '튜토리얼 구간: 입구 홀에서 횃불/열쇠 중 하나를 선택해 비밀 서재로 진입합니다.',
          bgColor: '#fef9c3',
        },
      ],
    });

    ideaDocs.set(ideaFileId, {
      id: ideaFileId,
      content:
        '환영합니다! 이 문서와 모든 DB 설명란에서 `/` 를 입력해 객체를 연결할 수 있습니다.\n\n예시:\n- 시작 방: [[room:room-entrance]]\n- 핵심 아이템: [[item:item-torch]], [[item:item-rusty-key]]\n- 핵심 행동: [[action:act-ignite]]\n- 속성 태그: [[attr:attr-fire]]\n\n팁: 상단 탭에서 화면 분할(Split View)을 켜고 왼쪽엔 레벨디자인, 오른쪽엔 아이템 DB를 띄워두고 함께 편집해보세요.',
    });
  });
}

interface RawLevelMapShape {
  id: string;
  _v?: number;
  nodes?: Array<{ id: string } & Record<string, unknown>>;
  edges?: Array<{ id: string } & Record<string, unknown>>;
  annotations?: Array<{ id: string } & Record<string, unknown>>;
  aiNodes?: Array<{
    id: string;
    title: string;
    x: number;
    y: number;
    width?: number;
    content: string;
    allowDbWrite?: boolean;
    allowWebSearch?: boolean;
    cachedOutput?: string;
    cachedImageUrl?: string;
    cachedAt?: string;
    lastToolLogs?: unknown[];
  }>;
  pipelineNodes?: Array<{ id: string } & Record<string, unknown>>;
  pipelineEdges?: Array<{ id: string } & Record<string, unknown>>;
}

export function writeLevelMapEntitiesFromRecord(doc: Y.Doc, map: RawLevelMapShape): void {
  const levelMaps = doc.getMap('levelMaps');
  const entities = doc.getMap('levelMapEntities');
  const prefix = `${map.id}::`;

  Array.from(entities.keys()).forEach((k) => {
    if (k.startsWith(prefix)) entities.delete(k);
  });

  levelMaps.set(map.id, { id: map.id, _v: 2 });

  for (const n of map.nodes || []) {
    if (n?.id) entities.set(`${prefix}node::${n.id}`, n);
  }
  for (const e of map.edges || []) {
    if (e?.id) entities.set(`${prefix}edge::${e.id}`, e);
  }
  for (const a of map.annotations || []) {
    if (a?.id) entities.set(`${prefix}ann::${a.id}`, a);
  }

  const basePipeNodes = map.pipelineNodes || [];
  const seenPipe = new Set(basePipeNodes.map((n) => n?.id).filter(Boolean));
  for (const pn of basePipeNodes) {
    if (pn?.id) entities.set(`${prefix}pnode::${pn.id}`, pn);
  }
  for (const an of map.aiNodes || []) {
    if (an?.id && !seenPipe.has(an.id)) {
      entities.set(`${prefix}pnode::${an.id}`, {
        id: an.id,
        type: 'ai',
        title: an.title,
        x: an.x,
        y: an.y,
        width: an.width || 336,
        content: an.content,
        allowDbWrite: an.allowDbWrite,
        allowWebSearch: an.allowWebSearch,
        cachedOutput: an.cachedOutput,
        cachedImageUrl: an.cachedImageUrl,
        cachedAt: an.cachedAt,
        lastToolLogs: an.lastToolLogs,
      });
    }
  }
  for (const pe of map.pipelineEdges || []) {
    if (pe?.id) entities.set(`${prefix}pedge::${pe.id}`, pe);
  }
}

export function deleteLevelMapEntities(doc: Y.Doc, mapId: string): void {
  doc.getMap('levelMaps').delete(mapId);
  const entities = doc.getMap('levelMapEntities');
  const prefix = `${mapId}::`;
  Array.from(entities.keys()).forEach((k) => {
    if (k.startsWith(prefix)) entities.delete(k);
  });
}

export function migrateLegacyLevelMapsToEntities(doc: Y.Doc): boolean {
  const levelMaps = doc.getMap('levelMaps');
  const entities = doc.getMap('levelMapEntities');
  const toMigrate: RawLevelMapShape[] = [];
  levelMaps.forEach((rawVal, mapId) => {
    const rec = rawVal as RawLevelMapShape | undefined;
    if (!rec) return;
    const hasInlineArrays =
      Array.isArray(rec.nodes) ||
      Array.isArray(rec.edges) ||
      Array.isArray(rec.annotations) ||
      Array.isArray(rec.aiNodes) ||
      Array.isArray(rec.pipelineNodes) ||
      Array.isArray(rec.pipelineEdges);
    if (hasInlineArrays || rec._v !== 2) {
      toMigrate.push({ ...rec, id: rec.id || mapId });
    }
  });
  if (toMigrate.length === 0) return false;
  doc.transact(() => {
    for (const rec of toMigrate) {
      const prefix = `${rec.id}::`;
      const putIfAbsent = (kind: string, item: ({ id?: string } & Record<string, unknown>) | undefined) => {
        if (!item?.id) return;
        const key = `${prefix}${kind}::${item.id}`;
        if (!entities.has(key)) entities.set(key, item);
      };
      for (const n of rec.nodes || []) putIfAbsent('node', n);
      for (const e of rec.edges || []) putIfAbsent('edge', e);
      for (const a of rec.annotations || []) putIfAbsent('ann', a);
      for (const pn of rec.pipelineNodes || []) putIfAbsent('pnode', pn);
      for (const an of rec.aiNodes || []) {
        if (an?.id) {
          putIfAbsent('pnode', {
            id: an.id,
            type: 'ai',
            title: an.title,
            x: an.x,
            y: an.y,
            width: an.width || 336,
            content: an.content,
            allowDbWrite: an.allowDbWrite,
            allowWebSearch: an.allowWebSearch,
            cachedOutput: an.cachedOutput,
            cachedImageUrl: an.cachedImageUrl,
            cachedAt: an.cachedAt,
            lastToolLogs: an.lastToolLogs,
          });
        }
      }
      for (const pe of rec.pipelineEdges || []) putIfAbsent('pedge', pe);
      levelMaps.set(rec.id, { id: rec.id, _v: 2 });
    }
  }, 'legacy-map-migration');
  return true;
}

export function reconstructAllLevelMaps(
  doc: Y.Doc
): Record<string, { id: string; nodes: unknown[]; edges: unknown[]; annotations: unknown[]; pipelineNodes: unknown[]; pipelineEdges: unknown[] }> {
  const levelMaps = doc.getMap('levelMaps');
  const entities = doc.getMap('levelMapEntities');
  const buckets: Record<
    string,
    {
      nodes: Map<string, unknown>;
      edges: Map<string, unknown>;
      annotations: Map<string, unknown>;
      pipelineNodes: Map<string, unknown>;
      pipelineEdges: Map<string, unknown>;
    }
  > = {};

  const ensureBucket = (id: string) => {
    if (!buckets[id]) {
      buckets[id] = {
        nodes: new Map(),
        edges: new Map(),
        annotations: new Map(),
        pipelineNodes: new Map(),
        pipelineEdges: new Map(),
      };
    }
    return buckets[id];
  };

  levelMaps.forEach((rawVal, mapId) => {
    const rec = rawVal as RawLevelMapShape | undefined;
    const b = ensureBucket(mapId);
    if (rec && rec._v !== 2) {
      for (const n of rec.nodes || []) if (n?.id) b.nodes.set(n.id, n);
      for (const e of rec.edges || []) if (e?.id) b.edges.set(e.id, e);
      for (const a of rec.annotations || []) if (a?.id) b.annotations.set(a.id, a);
      for (const pn of rec.pipelineNodes || []) if (pn?.id) b.pipelineNodes.set(pn.id, pn);
      for (const pe of rec.pipelineEdges || []) if (pe?.id) b.pipelineEdges.set(pe.id, pe);
    }
  });

  entities.forEach((val, key) => {
    const firstSep = key.indexOf('::');
    if (firstSep === -1) return;
    const mapId = key.slice(0, firstSep);
    const rest = key.slice(firstSep + 2);
    const secondSep = rest.indexOf('::');
    if (secondSep === -1) return;
    const kind = rest.slice(0, secondSep);
    const fallbackId = rest.slice(secondSep + 2);
    const b = ensureBucket(mapId);
    const objId = (val as { id?: string } | null)?.id || fallbackId;
    if (kind === 'node') b.nodes.set(objId, val);
    else if (kind === 'edge') b.edges.set(objId, val);
    else if (kind === 'ann') b.annotations.set(objId, val);
    else if (kind === 'pnode') b.pipelineNodes.set(objId, val);
    else if (kind === 'pedge') b.pipelineEdges.set(objId, val);
  });

  const result: Record<
    string,
    {
      id: string;
      nodes: unknown[];
      edges: unknown[];
      annotations: unknown[];
      pipelineNodes: unknown[];
      pipelineEdges: unknown[];
    }
  > = {};
  for (const [id, b] of Object.entries(buckets)) {
    result[id] = {
      id,
      nodes: Array.from(b.nodes.values()),
      edges: Array.from(b.edges.values()),
      annotations: Array.from(b.annotations.values()),
      pipelineNodes: Array.from(b.pipelineNodes.values()),
      pipelineEdges: Array.from(b.pipelineEdges.values()),
    };
  }
  return result;
}

export function getReconstructedLevelMap(mapId: string) {
  return reconstructAllLevelMaps(getLiveDoc())[mapId];
}

function loadDocument(): Y.Doc {
  const doc = new Y.Doc();
  const row = db
    .prepare('SELECT state FROM yjs_documents WHERE doc_name = ?')
    .get(DOC_NAME) as { state: Uint8Array } | undefined;

  if (row?.state) {
    Y.applyUpdate(doc, new Uint8Array(row.state));
    if (migrateLegacyLevelMapsToEntities(doc)) {
      saveDocument(doc);
    }
  } else {
    seedInitialWorkspace(doc);
    const encoded = Y.encodeStateAsUpdate(doc);
    db.prepare(
      'INSERT INTO yjs_documents (doc_name, state, updated_at) VALUES (?, ?, ?)'
    ).run(DOC_NAME, encoded, new Date().toISOString());
  }

  return doc;
}

function saveDocument(doc: Y.Doc): void {
  const encoded = Y.encodeStateAsUpdate(doc);
  db.prepare(
    `INSERT INTO yjs_documents (doc_name, state, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(doc_name) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`
  ).run(DOC_NAME, encoded, new Date().toISOString());
}

export function getLiveDoc(): Y.Doc {
  if (!liveDocRef) {
    liveDocRef = loadDocument();
  }
  return liveDocRef;
}

export function getWorkspaceSnapshotJson(): Record<string, Record<string, unknown>> {
  const doc = getLiveDoc();
  const out: Record<string, Record<string, unknown>> = {};
  for (const mapName of TOP_LEVEL_MAPS) {
    if (mapName === 'levelMapEntities') continue;
    const m = doc.getMap(mapName);
    const entries: Record<string, unknown> = {};
    m.forEach((v, k) => {
      entries[k] = v;
    });
    out[mapName] = entries;
  }
  out.levelMaps = reconstructAllLevelMaps(doc);
  return out;
}

export function insertHistoryRow(actor: string, source: string, summary: string): string {
  const doc = getLiveDoc();
  const id = `hist-${uuidv4().slice(0, 10)}`;
  const state = Y.encodeStateAsUpdate(doc);
  db.prepare(
    'INSERT INTO workspace_history (id, actor, source, summary, state, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, actor, source, summary, state, new Date().toISOString());

  // Retain latest 80 snapshots
  db.prepare(
    `DELETE FROM workspace_history
     WHERE id NOT IN (SELECT id FROM workspace_history ORDER BY created_at DESC LIMIT 80)`
  ).run();

  return id;
}

export function restoreDocFromState(stateBytes: Uint8Array): void {
  const liveDoc = getLiveDoc();
  const tempDoc = new Y.Doc();
  Y.applyUpdate(tempDoc, stateBytes);

  liveDoc.transact(() => {
    for (const mapName of TOP_LEVEL_MAPS) {
      const targetMap = liveDoc.getMap(mapName);
      const sourceMap = tempDoc.getMap(mapName);

      const keysToDelete: string[] = [];
      targetMap.forEach((_v, k) => {
        if (!sourceMap.has(k)) keysToDelete.push(k);
      });
      for (const k of keysToDelete) {
        targetMap.delete(k);
      }
      sourceMap.forEach((v, k) => {
        if (mapName === 'ideaDocs' && v && typeof v === 'object') {
          targetMap.set(k, {
            ...(v as Record<string, unknown>),
            externalUpdatedAt: Date.now(),
          });
        } else {
          targetMap.set(k, v);
        }
      });
    }
  }, 'history-rollback');

  tempDoc.destroy();
  migrateLegacyLevelMapsToEntities(liveDoc);
  saveDocument(liveDoc);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

export function setupYjsWebSocket(wss: WebSocketServer): { flush: () => void } {
  const doc = getLiveDoc();
  const awareness = new awarenessProtocol.Awareness(doc);

  let saveTimer: NodeJS.Timeout | null = null;
  let historyTimer: NodeJS.Timeout | null = null;

  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveDocument(doc);
      saveTimer = null;
    }, 800);
  };

  const scheduleAutoHistory = () => {
    if (historyTimer) clearTimeout(historyTimer);
    historyTimer = setTimeout(() => {
      insertHistoryRow('사용자 편집', 'user-edit', '워크스페이스 자동 저장 스냅샷');
      historyTimer = null;
    }, 15000);
  };

  const broadcast = (message: Uint8Array, exclude?: WebSocket) => {
    for (const client of wss.clients) {
      if (client !== exclude && client.readyState === 1) {
        client.send(message);
      }
    }
  };

  doc.on('update', (update: Uint8Array, origin: unknown) => {
    scheduleSave();
    if (origin !== 'history-rollback' && origin !== 'ai-tool') {
      scheduleAutoHistory();
    }
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    const payload = encoding.toUint8Array(encoder);
    broadcast(payload, origin as WebSocket | undefined);
  });

  awareness.on(
    'update',
    (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      const changedClients = added.concat(updated, removed);
      if (origin && typeof origin === 'object' && 'controlledIds' in origin) {
        const ws = origin as WorkspaceSocket;
        for (const id of added) ws.controlledIds.add(id);
        for (const id of removed) ws.controlledIds.delete(id);
      }
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
      );
      broadcast(encoding.toUint8Array(encoder));
    }
  );

  wss.on('connection', (rawWs: WebSocket, req: IncomingMessage) => {
    const ws = rawWs as WorkspaceSocket;
    ws.controlledIds = new Set<number>();
    ws.isAlive = true;

    const reqUrl = new URL(req.url || '/ws', 'http://localhost');
    const queryToken = reqUrl.searchParams.get('token');
    const cookieToken = parseCookies(req.headers.cookie)['wishwalk_token'];
    const user = verifyToken(queryToken || cookieToken);

    if (!user) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, doc);
    ws.send(encoding.toUint8Array(syncEncoder));

    const awarenessStates = awareness.getStates();
    if (awarenessStates.size > 0) {
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        awEncoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, Array.from(awarenessStates.keys()))
      );
      ws.send(encoding.toUint8Array(awEncoder));
    }

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (rawData: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const data = Array.isArray(rawData)
          ? Buffer.concat(rawData)
          : rawData instanceof ArrayBuffer
            ? new Uint8Array(rawData)
            : new Uint8Array(rawData);

        const decoder = decoding.createDecoder(data);
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MESSAGE_SYNC) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MESSAGE_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, doc, ws);
          if (encoding.length(encoder) > 1) {
            ws.send(encoding.toUint8Array(encoder));
          }
        } else if (messageType === MESSAGE_AWARENESS) {
          const update = decoding.readVarUint8Array(decoder);
          awarenessProtocol.applyAwarenessUpdate(awareness, update, ws);
        }
      } catch (err) {
        console.error('[WS] Failed to handle message:', err);
      }
    });

    ws.on('close', () => {
      if (ws.controlledIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          awareness,
          Array.from(ws.controlledIds),
          null
        );
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const rawWs of wss.clients) {
      const ws = rawWs as WorkspaceSocket;
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  return {
    flush: () => {
      clearInterval(heartbeat);
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (historyTimer) {
        clearTimeout(historyTimer);
        historyTimer = null;
      }
      saveDocument(doc);
    },
  };
}

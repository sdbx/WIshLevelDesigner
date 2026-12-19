import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import * as Y from 'yjs';
import type {
  ActionRecord,
  AiChatFileRecord,
  AiChatMessage,
  AnnotationBox,
  AttributeRecord,
  AuthUser,
  EntityType,
  FileNode,
  IdeaDocRecord,
  ItemRecord,
  LevelMapEdge,
  LevelMapNode,
  LevelMapRecord,
  PeerAwareness,
  PipelineEdge,
  PipelineNode,
  PipelineRecord,
  RoomRecord,
} from '../types/workspace';
import { computeBacklinks, type WorkspaceSnapshot } from '../lib/backlinks';
import { type ConnectionStatus, YjsWsClient } from '../lib/yjsClient';

export const GLOBAL_CHAT_ID = '__global_team_chat__';

interface WorkspaceContextValue extends WorkspaceSnapshot {
  ydoc: Y.Doc | null;
  user: AuthUser;
  connectionStatus: ConnectionStatus;
  peers: PeerAwareness[];
  globalChatMessages: AiChatMessage[];
  updatePresence: (patch: {
    activeTabId?: string;
    activeTabTitle?: string;
    levelMapCursor?: { mapId: string; x: number; y: number } | undefined;
  }) => void;
  upsertAttribute: (attr: AttributeRecord) => void;
  deleteAttribute: (id: string) => void;
  upsertItem: (item: ItemRecord) => void;
  deleteItem: (id: string) => void;
  upsertAction: (action: ActionRecord) => void;
  deleteAction: (id: string) => void;
  upsertRoom: (room: RoomRecord) => void;
  createRoom: (partial?: Partial<RoomRecord>) => RoomRecord;
  deleteRoom: (id: string) => void;
  upsertFile: (file: FileNode) => void;
  deleteFileRecursive: (id: string) => void;
  updateIdeaDoc: (id: string, content: string) => void;
  updateLevelMap: (map: LevelMapRecord) => void;
  upsertMapNode: (mapId: string, node: LevelMapNode) => void;
  deleteMapNode: (mapId: string, nodeId: string) => void;
  upsertMapEdge: (mapId: string, edge: LevelMapEdge) => void;
  deleteMapEdge: (mapId: string, edgeId: string) => void;
  upsertMapAnnotation: (mapId: string, ann: AnnotationBox) => void;
  deleteMapAnnotation: (mapId: string, annId: string) => void;
  upsertMapPipeNode: (mapId: string, node: PipelineNode) => void;
  deleteMapPipeNode: (mapId: string, nodeId: string) => void;
  upsertMapPipeEdge: (mapId: string, edge: PipelineEdge) => void;
  deleteMapPipeEdge: (mapId: string, edgeId: string) => void;
  updatePipeline: (pipeline: PipelineRecord) => void;
  updateAiChat: (chat: AiChatFileRecord) => void;
  appendChatMessage: (chatId: string, msg: AiChatMessage) => void;
  clearChatMessages: (chatId: string) => void;
  updateAiChatSettings: (
    chatId: string,
    patch: { allowDbWrite?: boolean; allowWebSearch?: boolean; includePageContext?: boolean }
  ) => void;
  getEntityName: (type: EntityType, id: string) => string;
  getBacklinks: (type: EntityType, id: string) => ReturnType<typeof computeBacklinks>;
  exportWorkspaceJson: () => string;
  importWorkspaceJson: (jsonStr: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function mapToArray<T extends { order?: number }>(ymap: Y.Map<T>): T[] {
  const arr = Array.from(ymap.values());
  return arr.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

function mapToRecord<T>(ymap: Y.Map<T>): Record<string, T> {
  const rec: Record<string, T> = {};
  ymap.forEach((val, key) => {
    rec[key] = val;
  });
  return rec;
}

type StoredLevelMapEntry = LevelMapRecord & { _v?: number };

function reconstructLevelMaps(doc: Y.Doc): Record<string, LevelMapRecord> {
  const levelMaps = doc.getMap<StoredLevelMapEntry>('levelMaps');
  const entities = doc.getMap<unknown>('levelMapEntities');

  const buckets: Record<
    string,
    {
      nodes: Map<string, LevelMapNode>;
      edges: Map<string, LevelMapEdge>;
      annotations: Map<string, AnnotationBox>;
      pipelineNodes: Map<string, PipelineNode>;
      pipelineEdges: Map<string, PipelineEdge>;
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

  // Seed legacy inline entries first (only when not yet _v: 2)
  levelMaps.forEach((rec, mapId) => {
    const b = ensureBucket(mapId);
    if (rec && rec._v !== 2) {
      for (const n of rec.nodes || []) {
        if (n?.id) b.nodes.set(n.id, n);
      }
      for (const e of rec.edges || []) {
        if (e?.id) b.edges.set(e.id, e);
      }
      for (const a of rec.annotations || []) {
        if (a?.id) b.annotations.set(a.id, a);
      }
      for (const pn of rec.pipelineNodes || []) {
        if (pn?.id) b.pipelineNodes.set(pn.id, pn);
      }
      for (const an of rec.aiNodes || []) {
        if (an?.id && !b.pipelineNodes.has(an.id)) {
          b.pipelineNodes.set(an.id, {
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
      for (const pe of rec.pipelineEdges || []) {
        if (pe?.id) b.pipelineEdges.set(pe.id, pe);
      }
    }
  });

  // Fine-grained levelMapEntities always take precedence and deduplicate by id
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
    if (kind === 'node') b.nodes.set(objId, val as LevelMapNode);
    else if (kind === 'edge') b.edges.set(objId, val as LevelMapEdge);
    else if (kind === 'ann') b.annotations.set(objId, val as AnnotationBox);
    else if (kind === 'pnode') b.pipelineNodes.set(objId, val as PipelineNode);
    else if (kind === 'pedge') b.pipelineEdges.set(objId, val as PipelineEdge);
  });

  const out: Record<string, LevelMapRecord> = {};
  for (const [id, b] of Object.entries(buckets)) {
    out[id] = {
      id,
      nodes: Array.from(b.nodes.values()),
      edges: Array.from(b.edges.values()),
      annotations: Array.from(b.annotations.values()),
      pipelineNodes: Array.from(b.pipelineNodes.values()),
      pipelineEdges: Array.from(b.pipelineEdges.values()),
    };
  }
  return out;
}

function ensureMapMigrated(doc: Y.Doc, mapId: string): void {
  const levelMaps = doc.getMap<StoredLevelMapEntry>('levelMaps');
  const rec = levelMaps.get(mapId);
  if (!rec || rec._v === 2) return;

  const entities = doc.getMap<unknown>('levelMapEntities');
  const prefix = `${mapId}::`;
  const putIfAbsent = (kind: string, item: { id?: string } | undefined) => {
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
      } as PipelineNode);
    }
  }
  for (const pe of rec.pipelineEdges || []) putIfAbsent('pedge', pe);

  levelMaps.set(mapId, { id: mapId, _v: 2 } as unknown as StoredLevelMapEntry);
}

function diffWriteLevelMapEntities(doc: Y.Doc, map: LevelMapRecord): void {
  const levelMaps = doc.getMap<StoredLevelMapEntry>('levelMaps');
  const entities = doc.getMap<unknown>('levelMapEntities');
  const curRegistry = levelMaps.get(map.id);
  if (!curRegistry || curRegistry._v !== 2) {
    levelMaps.set(map.id, { id: map.id, _v: 2 } as unknown as StoredLevelMapEntry);
  }

  const prefix = `${map.id}::`;
  const syncKind = <T extends { id: string }>(kind: string, itemsList: T[]) => {
    const kPrefix = `${prefix}${kind}::`;
    const nextIds = new Set<string>();
    for (const item of itemsList) {
      if (!item?.id) continue;
      nextIds.add(item.id);
      const key = `${kPrefix}${item.id}`;
      const existing = entities.get(key);
      if (!existing || JSON.stringify(existing) !== JSON.stringify(item)) {
        entities.set(key, item);
      }
    }
    Array.from(entities.keys()).forEach((k) => {
      if (k.startsWith(kPrefix)) {
        const eid = k.slice(kPrefix.length);
        if (!nextIds.has(eid)) entities.delete(k);
      }
    });
  };

  syncKind('node', map.nodes || []);
  syncKind('edge', map.edges || []);
  syncKind('ann', map.annotations || []);
  syncKind('pnode', map.pipelineNodes || []);
  syncKind('pedge', map.pipelineEdges || []);
}

function reconstructChats(doc: Y.Doc): {
  aiChats: Record<string, AiChatFileRecord>;
  globalChatMessages: AiChatMessage[];
} {
  const metaMap = doc.getMap<AiChatFileRecord>('aiChats');
  const msgMap = doc.getMap<AiChatMessage>('chatMessages');

  const msgBuckets = new Map<string, Map<string, AiChatMessage>>();
  const ensureBucket = (chatId: string) => {
    let m = msgBuckets.get(chatId);
    if (!m) {
      m = new Map();
      msgBuckets.set(chatId, m);
    }
    return m;
  };

  const settingsMap = new Map<string, AiChatFileRecord>();
  metaMap.forEach((rec, chatId) => {
    settingsMap.set(chatId, rec);
    const b = ensureBucket(chatId);
    for (const msg of rec.messages || []) {
      if (msg?.id) b.set(msg.id, msg);
    }
  });

  msgMap.forEach((msg, key) => {
    const sep = key.indexOf('::');
    if (sep === -1) return;
    const chatId = key.slice(0, sep);
    const fallbackId = key.slice(sep + 2);
    const msgId = msg?.id || fallbackId;
    ensureBucket(chatId).set(msgId, msg);
  });

  const aiChats: Record<string, AiChatFileRecord> = {};
  settingsMap.forEach((rec, chatId) => {
    const msgs = Array.from(ensureBucket(chatId).values()).sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );
    aiChats[chatId] = {
      id: chatId,
      allowDbWrite: rec.allowDbWrite,
      allowWebSearch: rec.allowWebSearch,
      includePageContext: rec.includePageContext,
      isRunning: rec.isRunning,
      runningBy: rec.runningBy,
      runningStartedAt: rec.runningStartedAt,
      messages: msgs,
    };
  });

  const globalChatMessages = Array.from(ensureBucket(GLOBAL_CHAT_ID).values()).sort((a, b) =>
    (a.createdAt || '').localeCompare(b.createdAt || '')
  );

  return { aiChats, globalChatMessages };
}

export const WorkspaceProvider: React.FC<{
  user: AuthUser;
  token: string;
  children: React.ReactNode;
}> = ({ user, token, children }) => {
  const clientRef = useRef<YjsWsClient | null>(null);
  const [ydoc, setYdoc] = useState<Y.Doc | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [peers, setPeers] = useState<PeerAwareness[]>([]);
  const [globalChatMessages, setGlobalChatMessages] = useState<AiChatMessage[]>([]);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>({
    attributes: [],
    items: [],
    actions: [],
    rooms: [],
    files: [],
    ideaDocs: {},
    levelMaps: {},
    pipelines: {},
    aiChats: {},
  });

  useEffect(() => {
    const client = new YjsWsClient(token, setConnectionStatus);
    clientRef.current = client;
    setYdoc(client.doc);

    client.awareness.setLocalState({
      user: {
        userId: user.userId,
        displayName: user.displayName,
        color: user.color,
      },
    });

    const syncSnapshot = () => {
      const doc = client.doc;
      const { aiChats, globalChatMessages: nextGlobal } = reconstructChats(doc);
      setGlobalChatMessages(nextGlobal);
      setSnapshot({
        attributes: mapToArray(doc.getMap<AttributeRecord>('attributes')),
        items: mapToArray(doc.getMap<ItemRecord>('items')),
        actions: mapToArray(doc.getMap<ActionRecord>('actions')),
        rooms: mapToArray(doc.getMap<RoomRecord>('rooms')),
        files: mapToArray(doc.getMap<FileNode>('files')),
        ideaDocs: mapToRecord(doc.getMap<IdeaDocRecord>('ideaDocs')),
        levelMaps: reconstructLevelMaps(doc),
        pipelines: mapToRecord(doc.getMap<PipelineRecord>('pipelines')),
        aiChats,
      });
    };

    const syncAwareness = () => {
      const list: PeerAwareness[] = [];
      client.awareness.getStates().forEach((state, clientId) => {
        if (state && typeof state === 'object') {
          list.push({
            clientId,
            user: state.user,
            activeTabId: state.activeTabId,
            activeTabTitle: state.activeTabTitle,
            levelMapCursor: state.levelMapCursor,
          });
        }
      });
      setPeers(list);
    };

    let rafId: number | null = null;
    const handleDocUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin == null) {
        syncSnapshot();
      } else if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          syncSnapshot();
        });
      }
    };

    client.doc.on('update', handleDocUpdate);
    client.awareness.on('change', syncAwareness);
    syncSnapshot();
    syncAwareness();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      client.doc.off('update', handleDocUpdate);
      client.awareness.off('change', syncAwareness);
      client.destroy();
      clientRef.current = null;
      setYdoc(null);
    };
  }, [token, user.userId, user.displayName, user.color]);

  const updatePresence = useCallback(
    (patch: {
      activeTabId?: string;
      activeTabTitle?: string;
      levelMapCursor?: { mapId: string; x: number; y: number } | undefined;
    }) => {
      const client = clientRef.current;
      if (!client) return;
      const prev = client.awareness.getLocalState() || {};
      client.awareness.setLocalState({
        ...prev,
        ...patch,
        user: {
          userId: user.userId,
          displayName: user.displayName,
          color: user.color,
        },
      });
    },
    [user.userId, user.displayName, user.color]
  );

  const upsertAttribute = useCallback((attr: AttributeRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<AttributeRecord>('attributes').set(attr.id, attr);
    });
  }, []);

  const deleteAttribute = useCallback((id: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap('attributes').delete(id);
    });
  }, []);

  const upsertItem = useCallback((item: ItemRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<ItemRecord>('items').set(item.id, item);
    });
  }, []);

  const deleteItem = useCallback((id: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap('items').delete(id);
    });
  }, []);

  const upsertAction = useCallback((action: ActionRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<ActionRecord>('actions').set(action.id, action);
    });
  }, []);

  const deleteAction = useCallback((id: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap('actions').delete(id);
    });
  }, []);

  const upsertRoom = useCallback((room: RoomRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<RoomRecord>('rooms').set(room.id, room);
    });
  }, []);

  const createRoom = useCallback((partial?: Partial<RoomRecord>): RoomRecord => {
    const doc = clientRef.current?.doc;
    const id = partial?.id || `room-${uuidv4().slice(0, 8)}`;
    const existingCount = doc ? doc.getMap('rooms').size : 0;
    const room: RoomRecord = {
      id,
      name: partial?.name || `새 방 ${existingCount + 1}`,
      description: partial?.description || '',
      itemIds: partial?.itemIds || [],
      solutions: partial?.solutions || [],
      doors: partial?.doors || [
        {
          id: `door-${uuidv4().slice(0, 8)}`,
          label: '출입문',
          gridX: 10,
          gridY: 5,
          side: 'right',
        },
      ],
      annotations: partial?.annotations || [],
      images: partial?.images || [],
      order: partial?.order ?? existingCount,
    };
    if (doc) {
      doc.transact(() => {
        doc.getMap<RoomRecord>('rooms').set(room.id, room);
      });
    }
    return room;
  }, []);

  const deleteRoom = useCallback((id: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap('rooms').delete(id);
      const entities = doc.getMap<unknown>('levelMapEntities');
      const removedByMap = new Map<string, Set<string>>();
      entities.forEach((val, key) => {
        const parts = key.split('::');
        if (parts.length < 3 || parts[1] !== 'node') return;
        const n = val as LevelMapNode;
        if (n?.roomId === id) {
          const mapId = parts[0];
          if (!removedByMap.has(mapId)) removedByMap.set(mapId, new Set());
          removedByMap.get(mapId)!.add(n.id);
          entities.delete(key);
        }
      });
      removedByMap.forEach((nodeIds, mapId) => {
        const edgePrefix = `${mapId}::edge::`;
        const pedgePrefix = `${mapId}::pedge::`;
        Array.from(entities.keys()).forEach((k) => {
          if (k.startsWith(edgePrefix) || k.startsWith(pedgePrefix)) {
            const ed = entities.get(k) as { sourceNodeId?: string; targetNodeId?: string } | undefined;
            if (ed && ((ed.sourceNodeId && nodeIds.has(ed.sourceNodeId)) || (ed.targetNodeId && nodeIds.has(ed.targetNodeId)))) {
              entities.delete(k);
            }
          }
        });
      });

      const levelMaps = doc.getMap<StoredLevelMapEntry>('levelMaps');
      levelMaps.forEach((lm, key) => {
        if (lm._v === 2) return;
        const removedNodeIds = new Set(lm.nodes.filter((n) => n.roomId === id).map((n) => n.id));
        if (removedNodeIds.size > 0) {
          levelMaps.set(key, {
            ...lm,
            nodes: lm.nodes.filter((n) => n.roomId !== id),
            edges: lm.edges.filter(
              (e) => !removedNodeIds.has(e.sourceNodeId) && !removedNodeIds.has(e.targetNodeId)
            ),
          });
        }
      });
    });
  }, []);

  const upsertFile = useCallback((file: FileNode) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<FileNode>('files').set(file.id, file);
      if (file.type === 'idea' && !doc.getMap('ideaDocs').has(file.id)) {
        doc.getMap<IdeaDocRecord>('ideaDocs').set(file.id, { id: file.id, content: '' });
      }
      if (file.type === 'levelmap' && !doc.getMap('levelMaps').has(file.id)) {
        doc.getMap<StoredLevelMapEntry>('levelMaps').set(file.id, {
          id: file.id,
          _v: 2,
        } as unknown as StoredLevelMapEntry);
      }
      if (file.type === 'pipeline' && !doc.getMap('pipelines').has(file.id)) {
        doc.getMap<PipelineRecord>('pipelines').set(file.id, {
          id: file.id,
          nodes: [],
          edges: [],
        });
      }
      if (file.type === 'aichat' && !doc.getMap('aiChats').has(file.id)) {
        doc.getMap<AiChatFileRecord>('aiChats').set(file.id, {
          id: file.id,
          messages: [],
          allowDbWrite: true,
          allowWebSearch: false,
          includePageContext: true,
        });
      }
    });
  }, []);

  const deleteFileRecursive = useCallback((id: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      const filesMap = doc.getMap<FileNode>('files');
      const allFiles = Array.from(filesMap.values());
      const toDelete = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of allFiles) {
          if (f.parentId && toDelete.has(f.parentId) && !toDelete.has(f.id)) {
            toDelete.add(f.id);
            changed = true;
          }
        }
      }
      for (const delId of toDelete) {
        filesMap.delete(delId);
        doc.getMap('ideaDocs').delete(delId);
        doc.getMap('levelMaps').delete(delId);
        const entities = doc.getMap('levelMapEntities');
        const prefix = `${delId}::`;
        Array.from(entities.keys()).forEach((k) => {
          if (k.startsWith(prefix)) entities.delete(k);
        });
        doc.getMap('pipelines').delete(delId);
        doc.getMap('aiChats').delete(delId);
        const msgMap = doc.getMap('chatMessages');
        Array.from(msgMap.keys()).forEach((k) => {
          if (k.startsWith(prefix)) msgMap.delete(k);
        });
      }
    });
  }, []);

  const updateIdeaDoc = useCallback((id: string, content: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      const m = doc.getMap<IdeaDocRecord>('ideaDocs');
      const cur = m.get(id);
      m.set(id, { ...(cur || {}), id, content });
    });
  }, []);

  const updateLevelMap = useCallback((map: LevelMapRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      diffWriteLevelMapEntities(doc, map);
    });
  }, []);

  const upsertMapNode = useCallback((mapId: string, node: LevelMapNode) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').set(`${mapId}::node::${node.id}`, node);
    });
  }, []);

  const deleteMapNode = useCallback((mapId: string, nodeId: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      const entities = doc.getMap('levelMapEntities');
      entities.delete(`${mapId}::node::${nodeId}`);
      const edgePrefix = `${mapId}::edge::`;
      const pedgePrefix = `${mapId}::pedge::`;
      Array.from(entities.keys()).forEach((k) => {
        if (k.startsWith(edgePrefix) || k.startsWith(pedgePrefix)) {
          const ed = entities.get(k) as { sourceNodeId?: string; targetNodeId?: string } | undefined;
          if (ed && (ed.sourceNodeId === nodeId || ed.targetNodeId === nodeId)) {
            entities.delete(k);
          }
        }
      });
    });
  }, []);

  const upsertMapEdge = useCallback((mapId: string, edge: LevelMapEdge) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').set(`${mapId}::edge::${edge.id}`, edge);
    });
  }, []);

  const deleteMapEdge = useCallback((mapId: string, edgeId: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').delete(`${mapId}::edge::${edgeId}`);
    });
  }, []);

  const upsertMapAnnotation = useCallback((mapId: string, ann: AnnotationBox) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').set(`${mapId}::ann::${ann.id}`, ann);
    });
  }, []);

  const deleteMapAnnotation = useCallback((mapId: string, annId: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').delete(`${mapId}::ann::${annId}`);
    });
  }, []);

  const upsertMapPipeNode = useCallback((mapId: string, node: PipelineNode) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').set(`${mapId}::pnode::${node.id}`, node);
    });
  }, []);

  const deleteMapPipeNode = useCallback((mapId: string, nodeId: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      const entities = doc.getMap('levelMapEntities');
      entities.delete(`${mapId}::pnode::${nodeId}`);
      const pedgePrefix = `${mapId}::pedge::`;
      Array.from(entities.keys()).forEach((k) => {
        if (k.startsWith(pedgePrefix)) {
          const ed = entities.get(k) as { sourceNodeId?: string; targetNodeId?: string } | undefined;
          if (ed && (ed.sourceNodeId === nodeId || ed.targetNodeId === nodeId)) {
            entities.delete(k);
          }
        }
      });
    });
  }, []);

  const upsertMapPipeEdge = useCallback((mapId: string, edge: PipelineEdge) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').set(`${mapId}::pedge::${edge.id}`, edge);
    });
  }, []);

  const deleteMapPipeEdge = useCallback((mapId: string, edgeId: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      ensureMapMigrated(doc, mapId);
      doc.getMap('levelMapEntities').delete(`${mapId}::pedge::${edgeId}`);
    });
  }, []);

  const updatePipeline = useCallback((pipeline: PipelineRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<PipelineRecord>('pipelines').set(pipeline.id, pipeline);
    });
  }, []);

  const updateAiChat = useCallback((chat: AiChatFileRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      const msgMap = doc.getMap<AiChatMessage>('chatMessages');
      for (const m of chat.messages || []) {
        if (m?.id) msgMap.set(`${chat.id}::${m.id}`, m);
      }
      doc.getMap<AiChatFileRecord>('aiChats').set(chat.id, {
        ...chat,
        messages: [],
      });
    });
  }, []);

  const appendChatMessage = useCallback((chatId: string, msg: AiChatMessage) => {
    const doc = clientRef.current?.doc;
    if (!doc || !msg?.id) return;
    doc.transact(() => {
      doc.getMap<AiChatMessage>('chatMessages').set(`${chatId}::${msg.id}`, msg);
    });
  }, []);

  const clearChatMessages = useCallback((chatId: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      const msgMap = doc.getMap<AiChatMessage>('chatMessages');
      const prefix = `${chatId}::`;
      Array.from(msgMap.keys()).forEach((k) => {
        if (k.startsWith(prefix)) msgMap.delete(k);
      });
      const metaMap = doc.getMap<AiChatFileRecord>('aiChats');
      const existing = metaMap.get(chatId);
      if (existing && (existing.messages?.length || 0) > 0) {
        metaMap.set(chatId, { ...existing, messages: [] });
      }
    });
  }, []);

  const updateAiChatSettings = useCallback(
    (
      chatId: string,
      patch: { allowDbWrite?: boolean; allowWebSearch?: boolean; includePageContext?: boolean }
    ) => {
      const doc = clientRef.current?.doc;
      if (!doc) return;
      doc.transact(() => {
        const metaMap = doc.getMap<AiChatFileRecord>('aiChats');
        const cur = metaMap.get(chatId) || {
          id: chatId,
          messages: [],
          allowDbWrite: true,
          allowWebSearch: false,
          includePageContext: true,
        };
        metaMap.set(chatId, { ...cur, ...patch });
      });
    },
    []
  );

  const getEntityName = useCallback(
    (type: EntityType, id: string): string => {
      if (type === 'item') return snapshot.items.find((i) => i.id === id)?.name || '(삭제된 아이템)';
      if (type === 'attr')
        return snapshot.attributes.find((a) => a.id === id)?.name || '(삭제된 속성)';
      if (type === 'action')
        return snapshot.actions.find((a) => a.id === id)?.name || '(삭제된 행위)';
      if (type === 'room') return snapshot.rooms.find((r) => r.id === id)?.name || '(삭제된 방)';
      return id;
    },
    [snapshot.items, snapshot.attributes, snapshot.actions, snapshot.rooms]
  );

  const getBacklinks = useCallback(
    (type: EntityType, id: string) => computeBacklinks(type, id, snapshot),
    [snapshot]
  );

  const exportWorkspaceJson = useCallback(() => {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        ...snapshot,
      },
      null,
      2
    );
  }, [snapshot]);

  const importWorkspaceJson = useCallback((jsonStr: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    const parsed = JSON.parse(jsonStr) as Partial<WorkspaceSnapshot>;

    doc.transact(() => {
      const replaceMap = <T extends { id: string }>(name: string, list?: T[]) => {
        if (!Array.isArray(list)) return;
        const m = doc.getMap<T>(name);
        Array.from(m.keys()).forEach((k) => m.delete(k));
        for (const item of list) {
          if (item && item.id) m.set(item.id, item);
        }
      };

      replaceMap('attributes', parsed.attributes);
      replaceMap('items', parsed.items);
      replaceMap('actions', parsed.actions);
      replaceMap('rooms', parsed.rooms);
      replaceMap('files', parsed.files);

      if (parsed.ideaDocs && typeof parsed.ideaDocs === 'object') {
        const m = doc.getMap<IdeaDocRecord>('ideaDocs');
        Array.from(m.keys()).forEach((k) => m.delete(k));
        for (const [k, v] of Object.entries(parsed.ideaDocs)) {
          m.set(k, v);
        }
      }

      if (parsed.levelMaps && typeof parsed.levelMaps === 'object') {
        const m = doc.getMap<StoredLevelMapEntry>('levelMaps');
        const entities = doc.getMap<unknown>('levelMapEntities');
        Array.from(m.keys()).forEach((k) => m.delete(k));
        Array.from(entities.keys()).forEach((k) => entities.delete(k));
        for (const [k, v] of Object.entries(parsed.levelMaps)) {
          diffWriteLevelMapEntities(doc, { ...v, id: v.id || k });
        }
      }

      if (parsed.pipelines && typeof parsed.pipelines === 'object') {
        const m = doc.getMap<PipelineRecord>('pipelines');
        Array.from(m.keys()).forEach((k) => m.delete(k));
        for (const [k, v] of Object.entries(parsed.pipelines)) {
          m.set(k, v);
        }
      }

      if (parsed.aiChats && typeof parsed.aiChats === 'object') {
        const m = doc.getMap<AiChatFileRecord>('aiChats');
        const msgMap = doc.getMap<AiChatMessage>('chatMessages');
        Array.from(m.keys()).forEach((k) => m.delete(k));
        Array.from(msgMap.keys()).forEach((k) => {
          if (!k.startsWith(`${GLOBAL_CHAT_ID}::`)) msgMap.delete(k);
        });
        for (const [k, v] of Object.entries(parsed.aiChats)) {
          for (const msg of v.messages || []) {
            if (msg?.id) msgMap.set(`${k}::${msg.id}`, msg);
          }
          m.set(k, { ...v, id: v.id || k, messages: [] });
        }
      }
    });
  }, []);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      ...snapshot,
      ydoc,
      user,
      connectionStatus,
      peers,
      globalChatMessages,
      updatePresence,
      upsertAttribute,
      deleteAttribute,
      upsertItem,
      deleteItem,
      upsertAction,
      deleteAction,
      upsertRoom,
      createRoom,
      deleteRoom,
      upsertFile,
      deleteFileRecursive,
      updateIdeaDoc,
      updateLevelMap,
      upsertMapNode,
      deleteMapNode,
      upsertMapEdge,
      deleteMapEdge,
      upsertMapAnnotation,
      deleteMapAnnotation,
      upsertMapPipeNode,
      deleteMapPipeNode,
      upsertMapPipeEdge,
      deleteMapPipeEdge,
      updatePipeline,
      updateAiChat,
      appendChatMessage,
      clearChatMessages,
      updateAiChatSettings,
      getEntityName,
      getBacklinks,
      exportWorkspaceJson,
      importWorkspaceJson,
    }),
    [
      snapshot,
      ydoc,
      user,
      connectionStatus,
      peers,
      globalChatMessages,
      updatePresence,
      upsertAttribute,
      deleteAttribute,
      upsertItem,
      deleteItem,
      upsertAction,
      deleteAction,
      upsertRoom,
      createRoom,
      deleteRoom,
      upsertFile,
      deleteFileRecursive,
      updateIdeaDoc,
      updateLevelMap,
      upsertMapNode,
      deleteMapNode,
      upsertMapEdge,
      deleteMapEdge,
      upsertMapAnnotation,
      deleteMapAnnotation,
      upsertMapPipeNode,
      deleteMapPipeNode,
      upsertMapPipeEdge,
      deleteMapPipeEdge,
      updatePipeline,
      updateAiChat,
      appendChatMessage,
      clearChatMessages,
      updateAiChatSettings,
      getEntityName,
      getBacklinks,
      exportWorkspaceJson,
      importWorkspaceJson,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}

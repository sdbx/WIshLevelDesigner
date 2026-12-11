import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import * as Y from 'yjs';
import type {
  ActionRecord,
  AiChatFileRecord,
  AttributeRecord,
  AuthUser,
  EntityType,
  FileNode,
  IdeaDocRecord,
  ItemRecord,
  LevelMapRecord,
  PeerAwareness,
  PipelineRecord,
  RoomRecord,
} from '../types/workspace';
import { computeBacklinks, type WorkspaceSnapshot } from '../lib/backlinks';
import { type ConnectionStatus, YjsWsClient } from '../lib/yjsClient';

interface WorkspaceContextValue extends WorkspaceSnapshot {
  user: AuthUser;
  connectionStatus: ConnectionStatus;
  peers: PeerAwareness[];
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
  updatePipeline: (pipeline: PipelineRecord) => void;
  updateAiChat: (chat: AiChatFileRecord) => void;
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

export const WorkspaceProvider: React.FC<{
  user: AuthUser;
  token: string;
  children: React.ReactNode;
}> = ({ user, token, children }) => {
  const clientRef = useRef<YjsWsClient | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [peers, setPeers] = useState<PeerAwareness[]>([]);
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

    client.awareness.setLocalState({
      user: {
        userId: user.userId,
        displayName: user.displayName,
        color: user.color,
      },
    });

    const syncSnapshot = () => {
      const doc = client.doc;
      setSnapshot({
        attributes: mapToArray(doc.getMap<AttributeRecord>('attributes')),
        items: mapToArray(doc.getMap<ItemRecord>('items')),
        actions: mapToArray(doc.getMap<ActionRecord>('actions')),
        rooms: mapToArray(doc.getMap<RoomRecord>('rooms')),
        files: mapToArray(doc.getMap<FileNode>('files')),
        ideaDocs: mapToRecord(doc.getMap<IdeaDocRecord>('ideaDocs')),
        levelMaps: mapToRecord(doc.getMap<LevelMapRecord>('levelMaps')),
        pipelines: mapToRecord(doc.getMap<PipelineRecord>('pipelines')),
        aiChats: mapToRecord(doc.getMap<AiChatFileRecord>('aiChats')),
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

    client.doc.on('update', syncSnapshot);
    client.awareness.on('change', syncAwareness);
    syncSnapshot();
    syncAwareness();

    return () => {
      client.doc.off('update', syncSnapshot);
      client.awareness.off('change', syncAwareness);
      client.destroy();
      clientRef.current = null;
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
      const levelMaps = doc.getMap<LevelMapRecord>('levelMaps');
      levelMaps.forEach((lm, key) => {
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
        doc.getMap<LevelMapRecord>('levelMaps').set(file.id, {
          id: file.id,
          nodes: [],
          edges: [],
          annotations: [],
        });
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
        doc.getMap('pipelines').delete(delId);
        doc.getMap('aiChats').delete(delId);
      }
    });
  }, []);

  const updateIdeaDoc = useCallback((id: string, content: string) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<IdeaDocRecord>('ideaDocs').set(id, { id, content });
    });
  }, []);

  const updateLevelMap = useCallback((map: LevelMapRecord) => {
    const doc = clientRef.current?.doc;
    if (!doc) return;
    doc.transact(() => {
      doc.getMap<LevelMapRecord>('levelMaps').set(map.id, map);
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
      doc.getMap<AiChatFileRecord>('aiChats').set(chat.id, chat);
    });
  }, []);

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
        const m = doc.getMap<LevelMapRecord>('levelMaps');
        Array.from(m.keys()).forEach((k) => m.delete(k));
        for (const [k, v] of Object.entries(parsed.levelMaps)) {
          m.set(k, v);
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
        Array.from(m.keys()).forEach((k) => m.delete(k));
        for (const [k, v] of Object.entries(parsed.aiChats)) {
          m.set(k, v);
        }
      }
    });
  }, []);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      ...snapshot,
      user,
      connectionStatus,
      peers,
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
      updatePipeline,
      updateAiChat,
      getEntityName,
      getBacklinks,
      exportWorkspaceJson,
      importWorkspaceJson,
    }),
    [
      snapshot,
      user,
      connectionStatus,
      peers,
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
      updatePipeline,
      updateAiChat,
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

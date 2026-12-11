import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Box,
  Database,
  DoorOpen,
  Globe,
  Grid3X3,
  ImagePlus,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Magnet,
  Maximize2,
  Play,
  Plus,
  RotateCcw,
  Scan,
  Square,
  StickyNote,
  Trash2,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useWorkspace } from '../../context/WorkspaceContext';
import { runAiPipelineNodeApi, uploadImageFile } from '../../lib/api';
import type {
  AnnotationBox,
  EntityType,
  LevelMapAiNode,
  LevelMapNode,
  LevelMapRecord,
  RoomDoor,
  RoomRecord,
} from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { MentionText } from '../editor/MentionText';
import { ImageLightboxModal } from '../common/ImageLightboxModal';

const CARD_SIZE = 240;
const GRID_STEP = 24;

interface LevelDesignCanvasProps {
  mapId: string;
  onInspect: (type: EntityType, id: string) => void;
  onOpenRoomEditor: (roomId: string) => void;
}

type ContextMenuTarget =
  | { kind: 'canvas'; canvasX: number; canvasY: number; screenX: number; screenY: number }
  | { kind: 'node'; nodeId: string; roomId: string; screenX: number; screenY: number }
  | { kind: 'ai-node'; aiNodeId: string; screenX: number; screenY: number }
  | { kind: 'edge'; edgeId: string; screenX: number; screenY: number }
  | { kind: 'ann'; annId: string; annType: 'text' | 'image'; screenX: number; screenY: number };

function getDoorPortCoords(
  node: LevelMapNode,
  door: RoomDoor
): { x: number; y: number; nx: number; ny: number } {
  const clamp = (v: number) => Math.max(0.05, Math.min(0.95, (v + 0.5) / 10));
  if (door.side === 'top') {
    return { x: node.x + CARD_SIZE * clamp(door.gridX), y: node.y, nx: 0, ny: -1 };
  }
  if (door.side === 'bottom') {
    return { x: node.x + CARD_SIZE * clamp(door.gridX), y: node.y + CARD_SIZE, nx: 0, ny: 1 };
  }
  if (door.side === 'left') {
    return { x: node.x, y: node.y + CARD_SIZE * clamp(door.gridY), nx: -1, ny: 0 };
  }
  return { x: node.x + CARD_SIZE, y: node.y + CARD_SIZE * clamp(door.gridY), nx: 1, ny: 0 };
}

const NOTE_COLORS = ['#fef9c3', '#dbeafe', '#dcfce7', '#fce7f3', '#f3e8ff'];

export const LevelDesignCanvas: React.FC<LevelDesignCanvasProps> = ({
  mapId,
  onInspect,
  onOpenRoomEditor,
}) => {
  const {
    levelMaps,
    rooms,
    items,
    peers,
    user,
    updateLevelMap,
    createRoom,
    upsertRoom,
    updatePresence,
  } = useWorkspace();

  const map: LevelMapRecord = levelMaps[mapId] || {
    id: mapId,
    nodes: [],
    edges: [],
    annotations: [],
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 48, y: 48 });
  const [zoom, setZoom] = useState(1);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  const [snapEnabled, setSnapEnabled] = useState(true);
  const [roomViewMode, setRoomViewMode] = useState<'card' | 'grid'>('card');

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [runningAiNodeIds, setRunningAiNodeIds] = useState<Record<string, boolean>>({});
  const [aiErrorMsg, setAiErrorMsg] = useState<string | null>(null);
  const [editingAiTitleId, setEditingAiTitleId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const mapRef = useRef(map);
  mapRef.current = map;

  const [dragState, setDragState] = useState<
    | {
        kind: 'pan';
        isRightClick: boolean;
        startX: number;
        startY: number;
        origPanX: number;
        origPanY: number;
        rightTarget?: ContextMenuTarget;
      }
    | { kind: 'node'; nodeId: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: 'ai-node'; aiNodeId: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: 'ann'; annId: string; startX: number; startY: number; origX: number; origY: number }
    | {
        kind: 'ann-resize';
        annId: string;
        startX: number;
        startY: number;
        origW: number;
        origH: number;
      }
    | {
        kind: 'wire';
        sourceNodeId: string;
        sourceDoorId: string;
        startX: number;
        startY: number;
        curX: number;
        curY: number;
      }
    | null
  >(null);

  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const snap = useCallback(
    (val: number) => (snapEnabled ? Math.round(val / GRID_STEP) * GRID_STEP : Math.round(val)),
    [snapEnabled]
  );

  // Native non-passive wheel listener so mouse wheel directly zooms around cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.mention-editor-content, textarea, select, .ai-node-scroll')) {
        return;
      }
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const curZoom = zoomRef.current;
      const curPan = panRef.current;
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const nextZoom = Math.min(2.0, Math.max(0.35, Number((curZoom * factor).toFixed(3))));

      // Keep cursor world coordinate fixed under pointer
      const worldX = (mouseX - curPan.x) / curZoom;
      const worldY = (mouseY - curPan.y) / curZoom;
      const nextPanX = mouseX - worldX * nextZoom;
      const nextPanY = mouseY - worldY * nextZoom;

      setZoom(nextZoom);
      setPan({ x: nextPanX, y: nextPanY });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const fitView = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const boxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (const n of map.nodes) {
      boxes.push({ x1: n.x, y1: n.y, x2: n.x + CARD_SIZE, y2: n.y + CARD_SIZE });
    }
    for (const a of map.annotations || []) {
      boxes.push({ x1: a.x, y1: a.y, x2: a.x + a.width, y2: a.y + a.height });
    }
    for (const ai of map.aiNodes || []) {
      boxes.push({ x1: ai.x, y1: ai.y, x2: ai.x + (ai.width || 320), y2: ai.y + 240 });
    }

    if (boxes.length === 0) {
      setZoom(1);
      setPan({ x: 48, y: 48 });
      return;
    }

    const minX = Math.min(...boxes.map((b) => b.x1));
    const minY = Math.min(...boxes.map((b) => b.y1));
    const maxX = Math.max(...boxes.map((b) => b.x2));
    const maxY = Math.max(...boxes.map((b) => b.y2));

    const padding = 56;
    const contentW = Math.max(100, maxX - minX);
    const contentH = Math.max(100, maxY - minY);
    const nextZoom = Math.min(
      1.3,
      Math.max(0.35, Math.min((rect.width - padding * 2) / contentW, (rect.height - padding * 2) / contentH))
    );

    const nextPanX = (rect.width - contentW * nextZoom) / 2 - minX * nextZoom;
    const nextPanY = (rect.height - contentH * nextZoom) / 2 - minY * nextZoom;

    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: Math.round(nextPanX), y: Math.round(nextPanY) });
  }, [map.nodes, map.annotations]);

  const handleAddNewRoomAt = (canvasX?: number, canvasY?: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cx =
      canvasX !== undefined
        ? canvasX
        : rect
          ? (rect.width / 2 - pan.x) / zoom - CARD_SIZE / 2
          : 120;
    const cy =
      canvasY !== undefined
        ? canvasY
        : rect
          ? (rect.height / 2 - pan.y) / zoom - CARD_SIZE / 2
          : 120;
    const room = createRoom();
    const nextNode: LevelMapNode = {
      id: `node-${uuidv4().slice(0, 8)}`,
      roomId: room.id,
      x: snap(cx),
      y: snap(cy),
    };
    updateLevelMap({ ...map, nodes: [...map.nodes, nextNode] });
    setSelectedNodeId(nextNode.id);
    onInspect('room', room.id);
  };

  const handlePlaceExistingRoom = (roomId: string) => {
    if (!roomId) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const cx = rect ? (rect.width / 2 - pan.x) / zoom - CARD_SIZE / 2 : 168;
    const cy = rect ? (rect.height / 2 - pan.y) / zoom - CARD_SIZE / 2 : 168;
    const nextNode: LevelMapNode = {
      id: `node-${uuidv4().slice(0, 8)}`,
      roomId,
      x: snap(cx + (map.nodes.length % 4) * GRID_STEP),
      y: snap(cy + (map.nodes.length % 4) * GRID_STEP),
    };
    updateLevelMap({ ...map, nodes: [...map.nodes, nextNode] });
    setSelectedNodeId(nextNode.id);
    onInspect('room', roomId);
  };

  const handleAddTextNoteAt = (canvasX?: number, canvasY?: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cx =
      canvasX !== undefined ? canvasX : rect ? (rect.width / 2 - pan.x) / zoom - 108 : 120;
    const cy =
      canvasY !== undefined ? canvasY : rect ? (rect.height / 2 - pan.y) / zoom - 48 : 120;
    const ann: AnnotationBox = {
      id: `ann-${uuidv4().slice(0, 8)}`,
      type: 'text',
      x: snap(cx),
      y: snap(cy),
      width: 216,
      height: 96,
      content: '설명 메모를 입력하세요',
      bgColor: '#fef9c3',
    };
    updateLevelMap({ ...map, annotations: [...(map.annotations || []), ann] });
    setSelectedAnnId(ann.id);
  };

  const handleAddImages = async (files: FileList | File[]) => {
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const baseX = rect ? (rect.width / 2 - pan.x) / zoom - 108 : 120;
    const baseY = rect ? (rect.height / 2 - pan.y) / zoom - 84 : 120;

    const urls = await Promise.all(valid.map((f) => uploadImageFile(f)));
    const newAnns: AnnotationBox[] = urls.map((url, idx) => ({
      id: `ann-${uuidv4().slice(0, 8)}`,
      type: 'image',
      x: snap(baseX + idx * GRID_STEP),
      y: snap(baseY + idx * GRID_STEP),
      width: 216,
      height: 168,
      content: url,
    }));
    updateLevelMap({ ...map, annotations: [...(map.annotations || []), ...newAnns] });
  };

  const removeNode = (nodeId: string) => {
    updateLevelMap({
      ...map,
      nodes: map.nodes.filter((n) => n.id !== nodeId),
      edges: map.edges.filter((e) => e.sourceNodeId !== nodeId && e.targetNodeId !== nodeId),
    });
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const removeEdge = (edgeId: string) => {
    updateLevelMap({ ...map, edges: map.edges.filter((e) => e.id !== edgeId) });
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
  };

  const updateAnnotation = (annId: string, patch: Partial<AnnotationBox>) => {
    updateLevelMap({
      ...map,
      annotations: (map.annotations || []).map((a) => (a.id === annId ? { ...a, ...patch } : a)),
    });
  };

  const removeAnnotation = (annId: string) => {
    updateLevelMap({
      ...map,
      annotations: (map.annotations || []).filter((a) => a.id !== annId),
    });
  };

  const handleAddAiNodeAt = (canvasX?: number, canvasY?: number) => {
    const cur = mapRef.current;
    const rect = containerRef.current?.getBoundingClientRect();
    const cx =
      canvasX !== undefined ? canvasX : rect ? (rect.width / 2 - pan.x) / zoom - 160 : 144;
    const cy =
      canvasY !== undefined ? canvasY : rect ? (rect.height / 2 - pan.y) / zoom - 110 : 144;
    const aiNode: LevelMapAiNode = {
      id: `mapai-${uuidv4().slice(0, 8)}`,
      title: `맵 AI 어시스턴트 ${(cur.aiNodes?.length || 0) + 1}`,
      x: snap(cx),
      y: snap(cy),
      width: 324,
      content: '',
      allowDbWrite: true,
      allowWebSearch: false,
    };
    updateLevelMap({
      ...cur,
      aiNodes: [...(cur.aiNodes || []), aiNode],
    });
  };

  const updateAiNode = (aiNodeId: string, patch: Partial<LevelMapAiNode>) => {
    const cur = mapRef.current;
    updateLevelMap({
      ...cur,
      aiNodes: (cur.aiNodes || []).map((n) => (n.id === aiNodeId ? { ...n, ...patch } : n)),
    });
  };

  const removeAiNode = (aiNodeId: string) => {
    const cur = mapRef.current;
    updateLevelMap({
      ...cur,
      aiNodes: (cur.aiNodes || []).filter((n) => n.id !== aiNodeId),
    });
  };

  const stopAiNodeExecution = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunningAiNodeIds({});
    setAiErrorMsg('사용자에 의해 AI 실행이 중단되었습니다.');
  };

  const runAiNode = async (aiNodeId: string) => {
    const cur = mapRef.current;
    const node = (cur.aiNodes || []).find((n) => n.id === aiNodeId);
    if (!node) return;
    if (!node.content.trim()) {
      setAiErrorMsg('AI 노드에 프롬프트를 입력해주세요.');
      return;
    }

    setAiErrorMsg(null);
    const ac = new AbortController();
    abortRef.current = ac;
    setRunningAiNodeIds((prev) => ({ ...prev, [aiNodeId]: true }));

    try {
      const levelContext = {
        kind: 'levelmap',
        mapId,
        nodes: cur.nodes.map((n) => {
          const r = roomMap.get(n.roomId);
          return {
            nodeId: n.id,
            roomId: n.roomId,
            roomName: r?.name || n.roomId,
            x: n.x,
            y: n.y,
            itemCount: r?.itemIds.length || 0,
            doorCount: r?.doors.length || 0,
          };
        }),
        edges: cur.edges.map((ed) => {
          const srcNode = cur.nodes.find((n) => n.id === ed.sourceNodeId);
          const dstNode = cur.nodes.find((n) => n.id === ed.targetNodeId);
          const srcRoom = srcNode ? roomMap.get(srcNode.roomId) : undefined;
          const dstRoom = dstNode ? roomMap.get(dstNode.roomId) : undefined;
          return {
            fromRoom: srcRoom?.name || ed.sourceNodeId,
            fromDoor: srcRoom?.doors.find((d) => d.id === ed.sourceDoorId)?.label || ed.sourceDoorId,
            toRoom: dstRoom?.name || ed.targetNodeId,
            toDoor: dstRoom?.doors.find((d) => d.id === ed.targetDoorId)?.label || ed.targetDoorId,
          };
        }),
      };

      const res = await runAiPipelineNodeApi(
        {
          prompt: node.content,
          upstreamInputs: [
            {
              label: '현재 레벨디자인 맵 배치/연결 구조',
              content: JSON.stringify(levelContext, null, 2),
            },
          ],
          pageContext: levelContext,
          allowDbWrite: Boolean(node.allowDbWrite),
          allowWebSearch: Boolean(node.allowWebSearch),
          outputMode: 'text',
        },
        ac.signal
      );

      updateAiNode(aiNodeId, {
        cachedOutput: res.text,
        cachedImageUrl: res.imageUrl,
        cachedAt: new Date().toISOString(),
        lastToolLogs: res.toolLogs,
      });
    } catch (err) {
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      setAiErrorMsg(
        isAborted
          ? '사용자에 의해 AI 실행이 중단되었습니다.'
          : err instanceof Error
            ? err.message
            : '레벨맵 AI 실행 중 오류가 발생했습니다.'
      );
    } finally {
      abortRef.current = null;
      setRunningAiNodeIds((prev) => ({ ...prev, [aiNodeId]: false }));
    }
  };

  const startRightPan = (e: React.PointerEvent, rightTarget: ContextMenuTarget) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu(null);
    setDragState({
      kind: 'pan',
      isRightClick: true,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      rightTarget,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = toCanvasCoords(e.clientX, e.clientY);
    updatePresence({ levelMapCursor: { mapId, x: Math.round(pt.x), y: Math.round(pt.y) } });

    if (!dragState) return;
    if (dragState.kind === 'pan') {
      setPan({
        x: dragState.origPanX + (e.clientX - dragState.startX),
        y: dragState.origPanY + (e.clientY - dragState.startY),
      });
    } else if (dragState.kind === 'node') {
      const dx = (e.clientX - dragState.startX) / zoom;
      const dy = (e.clientY - dragState.startY) / zoom;
      updateLevelMap({
        ...map,
        nodes: map.nodes.map((n) =>
          n.id === dragState.nodeId
            ? { ...n, x: snap(dragState.origX + dx), y: snap(dragState.origY + dy) }
            : n
        ),
      });
    } else if (dragState.kind === 'ai-node') {
      const dx = (e.clientX - dragState.startX) / zoom;
      const dy = (e.clientY - dragState.startY) / zoom;
      updateAiNode(dragState.aiNodeId, {
        x: snap(dragState.origX + dx),
        y: snap(dragState.origY + dy),
      });
    } else if (dragState.kind === 'ann') {
      const dx = (e.clientX - dragState.startX) / zoom;
      const dy = (e.clientY - dragState.startY) / zoom;
      updateAnnotation(dragState.annId, {
        x: snap(dragState.origX + dx),
        y: snap(dragState.origY + dy),
      });
    } else if (dragState.kind === 'ann-resize') {
      const dx = (e.clientX - dragState.startX) / zoom;
      const dy = (e.clientY - dragState.startY) / zoom;
      updateAnnotation(dragState.annId, {
        width: Math.max(96, snap(dragState.origW + dx)),
        height: Math.max(48, snap(dragState.origH + dy)),
      });
    } else if (dragState.kind === 'wire') {
      setDragState({ ...dragState, curX: pt.x, curY: pt.y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragState?.kind === 'pan' && dragState.isRightClick && dragState.rightTarget) {
      const moved = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (moved < 5) {
        setContextMenu(dragState.rightTarget);
      }
    }
    setDragState(null);
  };

  const completeWireToDoor = (targetNodeId: string, targetDoorId: string) => {
    if (!dragState || dragState.kind !== 'wire') return;
    if (
      dragState.sourceNodeId === targetNodeId &&
      dragState.sourceDoorId === targetDoorId
    ) {
      setDragState(null);
      return;
    }
    const exists = map.edges.some(
      (ed) =>
        (ed.sourceNodeId === dragState.sourceNodeId &&
          ed.sourceDoorId === dragState.sourceDoorId &&
          ed.targetNodeId === targetNodeId &&
          ed.targetDoorId === targetDoorId) ||
        (ed.targetNodeId === dragState.sourceNodeId &&
          ed.targetDoorId === dragState.sourceDoorId &&
          ed.sourceNodeId === targetNodeId &&
          ed.sourceDoorId === targetDoorId)
    );
    if (!exists) {
      updateLevelMap({
        ...map,
        edges: [
          ...map.edges,
          {
            id: `edge-${uuidv4().slice(0, 8)}`,
            sourceNodeId: dragState.sourceNodeId,
            sourceDoorId: dragState.sourceDoorId,
            targetNodeId,
            targetDoorId,
          },
        ],
      });
    }
    setDragState(null);
  };

  const remoteCursors = peers.filter(
    (p) =>
      p.user &&
      p.user.userId !== user.userId &&
      p.levelMapCursor &&
      p.levelMapCursor.mapId === mapId
  );

  const minorStep = GRID_STEP * zoom;
  const majorStep = CARD_SIZE * zoom;

  return (
    <div
      className="h-full flex flex-col bg-[#f3f4f6] select-none"
      onKeyDown={(e) => {
        if (e.key === 'Delete' && selectedEdgeId) {
          removeEdge(selectedEdgeId);
        }
        if (e.key === 'Escape') {
          setContextMenu(null);
        }
      }}
      tabIndex={0}
      onPaste={async (e) => {
        const imgs = Array.from(e.clipboardData?.items || [])
          .filter((i) => i.type.startsWith('image/'))
          .map((i) => i.getAsFile())
          .filter((f): f is File => f !== null);
        if (imgs.length > 0 && !(e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault();
          await handleAddImages(imgs);
        }
      }}
    >
      {/* Canvas Toolbar */}
      <div className="px-4 py-2 bg-white border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 shrink-0 z-10">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleAddNewRoomAt()}
            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />새 방 추가
          </button>

          <select
            value=""
            onChange={(e) => handlePlaceExistingRoom(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg"
          >
            <option value="">+ 기존 방 불러와 배치...</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => handleAddTextNoteAt()}
            className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <StickyNote className="w-3.5 h-3.5" />
            텍스트 메모
          </button>

          <button
            type="button"
            onClick={() => handleAddAiNodeAt()}
            className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
            title="레벨디자인 캔버스에 AI 노드 배치"
          >
            <Bot className="w-3.5 h-3.5" />
            + AI 노드
          </button>

          <label className="px-2.5 py-1.5 bg-[#f6f8fa] hover:bg-[#eaeef2] text-[#1f2328] border border-[#d0d7de] text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer">
            <ImagePlus className="w-3.5 h-3.5" />
            이미지 추가
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) handleAddImages(e.target.files);
                e.target.value = '';
              }}
            />
          </label>

          {/* Room Card / Grid View Mode Toggle Switch */}
          <div
            className="inline-flex items-center rounded-lg border border-[#d0d7de] bg-[#f6f8fa] p-0.5 text-[11px]"
            title="방 표시 모드 전환"
          >
            <button
              type="button"
              onClick={() => setRoomViewMode('card')}
              className={`px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors ${
                roomViewMode === 'card'
                  ? 'bg-white text-blue-700 font-semibold shadow-2xs'
                  : 'text-[#57606a] hover:text-[#1f2328]'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
              요약 카드
            </button>
            <button
              type="button"
              onClick={() => setRoomViewMode('grid')}
              className={`px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors ${
                roomViewMode === 'grid'
                  ? 'bg-white text-purple-700 font-semibold shadow-2xs'
                  : 'text-[#57606a] hover:text-[#1f2328]'
              }`}
            >
              <Grid3X3 className="w-3 h-3" />
              방 그리드
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              snapEnabled
                ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                : 'bg-white border-[#d0d7de] text-[#656d76]'
            }`}
            title="24px 그리드 스냅 켜기/끄기"
          >
            <Magnet className="w-3 h-3" />
            스냅 {snapEnabled ? 'ON' : 'OFF'}
          </button>

          {selectedEdgeId && (
            <button
              type="button"
              onClick={() => removeEdge(selectedEdgeId)}
              className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              연결선 삭제
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs text-[#57606a]">
          <span className="hidden xl:inline text-[11px] text-[#8c959f] mr-1">
            휠: 확대/축소 · 휠클릭/우클릭 드래그: 이동 · 우클릭: 메뉴
          </span>
          <button
            type="button"
            onClick={fitView}
            className="px-2 py-1.5 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
            title="모든 방이 보이도록 화면 맞추기"
          >
            <Scan className="w-3.5 h-3.5" />
            맞추기
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.1).toFixed(2))))}
            className="p-1.5 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-[11px]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.1).toFixed(2))))}
            className="p-1.5 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 48, y: 48 });
            }}
            className="p-1.5 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] cursor-pointer"
            title="100% 원위치"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {aiErrorMsg && (
        <div className="px-4 py-1.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>{aiErrorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setAiErrorMsg(null)}
            className="text-amber-700 hover:text-amber-950 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Infinite Grid Canvas */}
      <div
        ref={containerRef}
        onContextMenu={(e) => e.preventDefault()}
        onMouseDownCapture={(e) => {
          if (e.button === 1) {
            e.preventDefault();
          }
        }}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDownCapture={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu(null);
            setDragState({
              kind: 'pan',
              isRightClick: false,
              startX: e.clientX,
              startY: e.clientY,
              origPanX: pan.x,
              origPanY: pan.y,
            });
          }
        }}
        onPointerDown={(e) => {
          setContextMenu(null);
          const rect = containerRef.current?.getBoundingClientRect();
          const screenX = rect ? e.clientX - rect.left : 0;
          const screenY = rect ? e.clientY - rect.top : 0;
          const pt = toCanvasCoords(e.clientX, e.clientY);

          if (e.button === 2) {
            startRightPan(e, {
              kind: 'canvas',
              canvasX: pt.x,
              canvasY: pt.y,
              screenX,
              screenY,
            });
            return;
          }

          if (
            e.target === containerRef.current ||
            (e.target as HTMLElement).dataset.canvasBg
          ) {
            setSelectedNodeId(null);
            setSelectedEdgeId(null);
            setSelectedAnnId(null);
            setDragState({
              kind: 'pan',
              isRightClick: false,
              startX: e.clientX,
              startY: e.clientY,
              origPanX: pan.x,
              origPanY: pan.y,
            });
          }
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{
          backgroundColor: '#f8fafc',
          backgroundImage: [
            `linear-gradient(to right, rgba(148,163,184,0.28) 1px, transparent 1px)`,
            `linear-gradient(to bottom, rgba(148,163,184,0.28) 1px, transparent 1px)`,
            `linear-gradient(to right, rgba(148,163,184,0.12) 1px, transparent 1px)`,
            `linear-gradient(to bottom, rgba(148,163,184,0.12) 1px, transparent 1px)`,
          ].join(','),
          backgroundSize: `${majorStep}px ${majorStep}px, ${majorStep}px ${majorStep}px, ${minorStep}px ${minorStep}px, ${minorStep}px ${minorStep}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
        className={`flex-1 relative overflow-hidden ${
          dragState?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div
          data-canvas-bg="true"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="absolute inset-0"
        >
          {/* SVG Connections Layer */}
          <svg
            data-canvas-bg="true"
            className="overflow-visible absolute top-0 left-0 w-1 h-1 pointer-events-none"
          >
            {map.edges.map((edge) => {
              const srcNode = map.nodes.find((n) => n.id === edge.sourceNodeId);
              const dstNode = map.nodes.find((n) => n.id === edge.targetNodeId);
              if (!srcNode || !dstNode) return null;
              const srcRoom = roomMap.get(srcNode.roomId);
              const dstRoom = roomMap.get(dstNode.roomId);
              const srcDoor = srcRoom?.doors.find((d) => d.id === edge.sourceDoorId);
              const dstDoor = dstRoom?.doors.find((d) => d.id === edge.targetDoorId);
              if (!srcDoor || !dstDoor) return null;

              const p1 = getDoorPortCoords(srcNode, srcDoor);
              const p2 = getDoorPortCoords(dstNode, dstDoor);
              const dist = Math.max(60, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.4);
              const dPath = `M ${p1.x} ${p1.y} C ${p1.x + p1.nx * dist} ${p1.y + p1.ny * dist}, ${
                p2.x + p2.nx * dist
              } ${p2.y + p2.ny * dist}, ${p2.x} ${p2.y}`;
              const isSelected = selectedEdgeId === edge.id;

              const onEdgePointerDown = (e: React.PointerEvent) => {
                if (e.button === 2) {
                  const rect = containerRef.current?.getBoundingClientRect();
                  startRightPan(e, {
                    kind: 'edge',
                    edgeId: edge.id,
                    screenX: rect ? e.clientX - rect.left : 0,
                    screenY: rect ? e.clientY - rect.top : 0,
                  });
                  return;
                }
                e.stopPropagation();
                setSelectedEdgeId(edge.id);
              };

              return (
                <g key={edge.id} className="pointer-events-auto cursor-pointer">
                  <path
                    d={dPath}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    onPointerDown={onEdgePointerDown}
                  />
                  <path
                    d={dPath}
                    fill="none"
                    stroke={isSelected ? '#dc2626' : '#6366f1'}
                    strokeWidth={isSelected ? 3.5 : 2.5}
                    strokeLinecap="round"
                    onPointerDown={onEdgePointerDown}
                  />
                </g>
              );
            })}

            {dragState?.kind === 'wire' && (
              <line
                x1={dragState.startX}
                y1={dragState.startY}
                x2={dragState.curX}
                y2={dragState.curY}
                stroke="#2563eb"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}
          </svg>

          {/* Annotations (Text & Image) */}
          {(map.annotations || []).map((ann) => {
            const isSelected = selectedAnnId === ann.id;
            return (
              <div
                key={ann.id}
                style={{
                  left: ann.x,
                  top: ann.y,
                  width: ann.width,
                  height: ann.height,
                  backgroundColor: ann.type === 'text' ? ann.bgColor || '#fef9c3' : '#ffffff',
                }}
                onPointerDown={(e) => {
                  if (e.button === 2) {
                    const rect = containerRef.current?.getBoundingClientRect();
                    startRightPan(e, {
                      kind: 'ann',
                      annId: ann.id,
                      annType: ann.type,
                      screenX: rect ? e.clientX - rect.left : 0,
                      screenY: rect ? e.clientY - rect.top : 0,
                    });
                    return;
                  }
                  if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
                  e.stopPropagation();
                  setSelectedAnnId(ann.id);
                  setDragState({
                    kind: 'ann',
                    annId: ann.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: ann.x,
                    origY: ann.y,
                  });
                }}
                className={`absolute rounded-lg shadow-sm border group flex flex-col overflow-hidden ${
                  isSelected ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-[#d0d7de]'
                }`}
              >
                <div className="h-5 px-2 bg-black/5 flex items-center justify-between text-[10px] text-[#57606a] cursor-move shrink-0">
                  <span>{ann.type === 'text' ? '메모' : '이미지'}</span>
                  <div className="flex items-center gap-1">
                    {ann.type === 'image' && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setLightboxUrl(ann.content);
                        }}
                        className="hover:text-blue-600 cursor-pointer"
                        title="이미지 크게 보기"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeAnnotation(ann.id);
                      }}
                      className="hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {ann.type === 'text' ? (
                  <textarea
                    value={ann.content}
                    onChange={(e) => updateAnnotation(ann.id, { content: e.target.value })}
                    className="flex-1 w-full p-2 text-xs bg-transparent resize-none focus:outline-none text-[#1f2328]"
                  />
                ) : (
                  <img
                    src={ann.content}
                    alt="메모 이미지"
                    draggable={false}
                    className="flex-1 w-full h-full object-contain bg-white pointer-events-none"
                  />
                )}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragState({
                      kind: 'ann-resize',
                      annId: ann.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origW: ann.width,
                      origH: ann.height,
                    });
                  }}
                  className="absolute bottom-0 right-0 w-3.5 h-3.5 cursor-nwse-resize bg-blue-500/20 hover:bg-blue-500/50 rounded-tl"
                />
              </div>
            );
          })}

          {/* Uniform Square Room Cards (240x240 fits 10x10 24px grid) */}
          {map.nodes.map((node) => {
            const room: RoomRecord | undefined = roomMap.get(node.roomId);
            if (!room) return null;
            const isSelected = selectedNodeId === node.id;

            return (
              <div
                key={node.id}
                style={{ left: node.x, top: node.y, width: CARD_SIZE, height: CARD_SIZE }}
                onPointerDown={(e) => {
                  if (e.button === 2) {
                    const rect = containerRef.current?.getBoundingClientRect();
                    setSelectedNodeId(node.id);
                    onInspect('room', room.id);
                    startRightPan(e, {
                      kind: 'node',
                      nodeId: node.id,
                      roomId: room.id,
                      screenX: rect ? e.clientX - rect.left : 0,
                      screenY: rect ? e.clientY - rect.top : 0,
                    });
                    return;
                  }
                  e.stopPropagation();
                  setSelectedNodeId(node.id);
                  setSelectedEdgeId(null);
                  onInspect('room', room.id);
                  setDragState({
                    kind: 'node',
                    nodeId: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: node.x,
                    origY: node.y,
                  });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onOpenRoomEditor(room.id);
                }}
                className={`absolute bg-white rounded-xl shadow-md border-2 flex flex-col transition-shadow ${
                  isSelected
                    ? 'border-blue-600 ring-4 ring-blue-500/15 shadow-lg'
                    : 'border-[#d0d7de] hover:border-blue-400'
                }`}
              >
                {/* Top: Room Name */}
                <div className="px-3 py-1.5 border-b border-[#e5e7eb] bg-[#f9fafb] rounded-t-[10px] flex items-center justify-between gap-1 cursor-move shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <DoorOpen className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                    <span className="font-bold text-xs text-[#1f2328] truncate">
                      {room.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenRoomEditor(room.id);
                      }}
                      className="p-1 rounded hover:bg-purple-100 text-purple-700 cursor-pointer"
                      title="10×10 단순 방 에디터 열기"
                    >
                      <Maximize2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeNode(node.id);
                      }}
                      className="p-1 rounded hover:bg-red-50 text-[#8c959f] hover:text-red-600 cursor-pointer"
                      title="맵에서 제거"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {roomViewMode === 'grid' ? (
                  /* 10x10 Mini Grid Mode */
                  <div className="flex-1 relative p-1.5 flex flex-col overflow-hidden bg-[#fcfcfd] rounded-b-[10px]">
                    <div className="flex-1 relative border border-[#cbd5e1] rounded bg-white grid grid-cols-10 grid-rows-10 overflow-hidden">
                      {Array.from({ length: 100 }).map((_, idx) => {
                        const gx = idx % 10;
                        const gy = Math.floor(idx / 10);
                        const doorHere = (room.doors || []).find(
                          (d) => d.gridX === gx && d.gridY === gy
                        );
                        return (
                          <div
                            key={`${gx}-${gy}`}
                            className={`border border-[#f1f5f9] flex items-center justify-center ${
                              doorHere ? 'bg-purple-200/90' : ''
                            }`}
                            title={doorHere ? doorHere.label : undefined}
                          >
                            {doorHere && (
                              <span className="w-2 h-2 rounded-full bg-purple-700 block" />
                            )}
                          </div>
                        );
                      })}

                      {/* Mini Room Annotations */}
                      {(room.annotations || []).map((ann) => (
                        <div
                          key={ann.id}
                          style={{
                            left: `${ann.x}%`,
                            top: `${ann.y}%`,
                            width: `${ann.width}%`,
                            height: `${ann.height}%`,
                            backgroundColor:
                              ann.type === 'text' ? ann.bgColor || '#fef9c3' : '#ffffff',
                          }}
                          className="absolute border border-[#cbd5e1] rounded-xs overflow-hidden pointer-events-none"
                        >
                          {ann.type === 'text' ? (
                            <div className="p-0.5 text-[8px] leading-tight text-[#1f2328] whitespace-pre-wrap overflow-hidden">
                              {ann.content}
                            </div>
                          ) : (
                            <img
                              src={ann.content}
                              alt=""
                              className="w-full h-full object-contain"
                            />
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="pt-1 flex items-center justify-between text-[10px] text-[#656d76] shrink-0">
                      <span>아이템 {room.itemIds.length} · 해법 {room.solutions?.length || 0}</span>
                      <span>문 {room.doors?.length || 0}</span>
                    </div>
                  </div>
                ) : (
                  /* Summary Card Mode */
                  <>
                    <div className="flex-1 p-2.5 overflow-y-auto space-y-2 text-[11px]">
                      <div>
                        <div className="text-[10px] font-semibold text-[#656d76] flex items-center gap-1 mb-1">
                          <Box className="w-3 h-3 text-blue-600" />
                          아이템 ({room.itemIds.length})
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {room.itemIds.length === 0 ? (
                            <span className="text-[10px] text-[#8c959f]">없음</span>
                          ) : (
                            room.itemIds.map((iid) => (
                              <span
                                key={iid}
                                className="px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[10px] font-medium truncate max-w-[100px]"
                              >
                                {itemMap.get(iid)?.name || '(삭제됨)'}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      {(room.solutions || []).length > 0 && (
                        <div>
                          <div className="text-[10px] font-semibold text-[#656d76] flex items-center gap-1 mb-1">
                            <Lightbulb className="w-3 h-3 text-amber-500" />
                            해법 ({room.solutions.length})
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {room.solutions.map((sol) => (
                              <span
                                key={sol.id}
                                className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px]"
                              >
                                {sol.title} (행동{sol.actionIds.length}/템{sol.itemIds.length})
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="px-2.5 py-2 border-t border-[#e5e7eb] bg-[#fcfcfd] rounded-b-[10px] max-h-16 overflow-hidden text-[11px] text-[#57606a] shrink-0">
                      <MentionText text={room.description} onSelectEntity={onInspect} />
                    </div>
                  </>
                )}

                {/* Door Ports around card */}
                {(room.doors || []).map((door) => {
                  const pt = getDoorPortCoords(node, door);
                  const relX = pt.x - node.x;
                  const relY = pt.y - node.y;

                  return (
                    <div
                      key={door.id}
                      style={{ left: relX - 9, top: relY - 9 }}
                      title={`${door.label} (${door.side}) — 드래그하여 다른 문과 연결`}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setDragState({
                          kind: 'wire',
                          sourceNodeId: node.id,
                          sourceDoorId: door.id,
                          startX: pt.x,
                          startY: pt.y,
                          curX: pt.x,
                          curY: pt.y,
                        });
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        completeWireToDoor(node.id, door.id);
                      }}
                      className="absolute w-[18px] h-[18px] rounded-full bg-purple-600 border-2 border-white shadow hover:scale-125 hover:bg-indigo-600 transition-transform cursor-crosshair flex items-center justify-center"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    </div>
                  );
                })}
              </div>
            );
          })}

          {/* Level Map AI Nodes */}
          {(map.aiNodes || []).map((aiNode) => {
            const isRunning = Boolean(runningAiNodeIds[aiNode.id]);
            return (
              <div
                key={aiNode.id}
                style={{ left: aiNode.x, top: aiNode.y, width: aiNode.width || 324 }}
                onPointerDown={(e) => {
                  if (e.button === 2) {
                    const rect = containerRef.current?.getBoundingClientRect();
                    startRightPan(e, {
                      kind: 'ai-node',
                      aiNodeId: aiNode.id,
                      screenX: rect ? e.clientX - rect.left : 0,
                      screenY: rect ? e.clientY - rect.top : 0,
                    });
                    return;
                  }
                  if (
                    (e.target as HTMLElement).closest(
                      'input, textarea, select, button, .mention-editor-content'
                    )
                  ) {
                    return;
                  }
                  e.stopPropagation();
                  setDragState({
                    kind: 'ai-node',
                    aiNodeId: aiNode.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: aiNode.x,
                    origY: aiNode.y,
                  });
                }}
                className={`absolute bg-white rounded-xl border-2 shadow-md flex flex-col ${
                  isRunning ? 'border-blue-500 ring-4 ring-blue-500/20' : 'border-indigo-200'
                }`}
              >
                {/* Header */}
                <div
                  onPointerDown={(e) => {
                    if (e.button !== 0 || (e.target as HTMLElement).closest('input, button')) return;
                    e.stopPropagation();
                    setDragState({
                      kind: 'ai-node',
                      aiNodeId: aiNode.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: aiNode.x,
                      origY: aiNode.y,
                    });
                  }}
                  className="px-3 py-1.5 bg-indigo-50 border-b border-indigo-200 rounded-t-[10px] flex items-center justify-between gap-1.5 cursor-move select-none text-indigo-950"
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <Bot className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    {editingAiTitleId === aiNode.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={aiNode.title}
                        onChange={(e) => updateAiNode(aiNode.id, { title: e.target.value })}
                        onBlur={() => setEditingAiTitleId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') setEditingAiTitleId(null);
                        }}
                        className="font-bold text-xs bg-white border border-indigo-400 rounded px-1.5 py-0.5 min-w-0 flex-1 focus:outline-none"
                      />
                    ) : (
                      <span
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditingAiTitleId(aiNode.id);
                        }}
                        title="더블클릭하여 제목 수정"
                        className="font-bold text-xs truncate flex-1"
                      >
                        {aiNode.title}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeAiNode(aiNode.id);
                    }}
                    className="p-0.5 rounded hover:bg-indigo-100 text-[#656d76] hover:text-red-600 cursor-pointer"
                    title="AI 노드 삭제"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Body */}
                <div className="p-2.5 space-y-2 text-xs select-text">
                  <MentionEditor
                    value={aiNode.content}
                    onChange={(content) => updateAiNode(aiNode.id, { content })}
                    minHeight="76px"
                    compact
                    placeholder="맵 구조/방/아이템을 AI로 생성·분석·수정 (/ 멘션 가능)..."
                    onSelectEntity={onInspect}
                  />

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        updateAiNode(aiNode.id, { allowDbWrite: !aiNode.allowDbWrite })
                      }
                      className={`px-2 py-0.5 rounded-full border flex items-center gap-1 cursor-pointer ${
                        aiNode.allowDbWrite
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-700 font-medium'
                          : 'bg-white border-[#d0d7de] text-[#656d76]'
                      }`}
                    >
                      <Database className="w-3 h-3" />
                      DB 수정 {aiNode.allowDbWrite ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateAiNode(aiNode.id, { allowWebSearch: !aiNode.allowWebSearch })
                      }
                      className={`px-2 py-0.5 rounded-full border flex items-center gap-1 cursor-pointer ${
                        aiNode.allowWebSearch
                          ? 'bg-amber-50 border-amber-300 text-amber-800 font-medium'
                          : 'bg-white border-[#d0d7de] text-[#656d76]'
                      }`}
                    >
                      <Globe className="w-3 h-3" />
                      외부 검색 {aiNode.allowWebSearch ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  {isRunning ? (
                    <button
                      type="button"
                      onClick={stopAiNodeExecution}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Loader2 className="w-3 h-3 animate-spin" />
                      실행 중... 클릭해 중단
                      <Square className="w-2.5 h-2.5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={Object.values(runningAiNodeIds).some(Boolean)}
                      onClick={() => void runAiNode(aiNode.id)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      맵 컨텍스트로 AI 실행
                    </button>
                  )}

                  {aiNode.cachedOutput && (
                    <div className="p-2 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb] space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[#656d76]">
                        <span className="font-semibold text-emerald-700">
                          결과 ({aiNode.cachedAt ? new Date(aiNode.cachedAt).toLocaleTimeString() : ''})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateAiNode(aiNode.id, {
                              cachedOutput: undefined,
                              cachedImageUrl: undefined,
                              cachedAt: undefined,
                              lastToolLogs: undefined,
                            })
                          }
                          className="hover:text-red-600 cursor-pointer"
                        >
                          지우기
                        </button>
                      </div>
                      <div className="ai-node-scroll max-h-36 overflow-y-auto text-[11px] text-[#1f2328] whitespace-pre-wrap select-text">
                        {aiNode.cachedOutput}
                      </div>
                      {aiNode.cachedImageUrl && (
                        <img
                          src={aiNode.cachedImageUrl}
                          alt={aiNode.title}
                          onClick={() => setLightboxUrl(aiNode.cachedImageUrl!)}
                          className="max-h-32 w-full object-contain rounded border border-[#e5e7eb] bg-white cursor-zoom-in"
                        />
                      )}
                      {aiNode.lastToolLogs && aiNode.lastToolLogs.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {aiNode.lastToolLogs.map((tl, idx) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.5 rounded bg-white border border-[#e5e7eb] text-[9px] text-[#57606a] inline-flex items-center gap-0.5"
                            >
                              <Wrench className="w-2.5 h-2.5 text-blue-600" />
                              {tl.summary}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Collaborator Live Cursors */}
          {remoteCursors.map((peer) => (
            <div
              key={peer.clientId}
              style={{
                left: peer.levelMapCursor!.x,
                top: peer.levelMapCursor!.y,
              }}
              className="absolute pointer-events-none z-40"
            >
              <div
                style={{ backgroundColor: peer.user!.color }}
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-white shadow whitespace-nowrap -translate-y-5"
              >
                {peer.user!.displayName}
              </div>
            </div>
          ))}
        </div>

        {/* Right-Click Context Menu */}
        {contextMenu && (
          <div
            style={{ left: contextMenu.screenX, top: contextMenu.screenY }}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute z-50 w-48 bg-white border border-[#d0d7de] rounded-lg shadow-xl py-1 text-xs text-[#1f2328]"
          >
            {contextMenu.kind === 'canvas' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    handleAddNewRoomAt(contextMenu.canvasX, contextMenu.canvasY);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-blue-600" />
                  여기에 새 방 추가
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleAddTextNoteAt(contextMenu.canvasX, contextMenu.canvasY);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-amber-50 flex items-center gap-2 cursor-pointer"
                >
                  <StickyNote className="w-3.5 h-3.5 text-amber-600" />
                  여기에 텍스트 메모
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleAddAiNodeAt(contextMenu.canvasX, contextMenu.canvasY);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 flex items-center gap-2 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-indigo-600" />
                  여기에 AI 노드 추가
                </button>
                <div className="my-1 border-t border-[#e5e7eb]" />
                <button
                  type="button"
                  onClick={() => {
                    fitView();
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#f6f8fa] flex items-center gap-2 cursor-pointer"
                >
                  <Scan className="w-3.5 h-3.5 text-[#57606a]" />
                  화면에 맞추기
                </button>
              </>
            )}

            {contextMenu.kind === 'node' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onOpenRoomEditor(contextMenu.roomId);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-purple-50 flex items-center gap-2 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-purple-600" />
                  10×10 방 에디터 열기
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const rm = roomMap.get(contextMenu.roomId);
                    if (rm) {
                      upsertRoom({
                        ...rm,
                        doors: [
                          ...(rm.doors || []),
                          {
                            id: `door-${uuidv4().slice(0, 8)}`,
                            label: `문 ${(rm.doors?.length || 0) + 1}`,
                            gridX: 9,
                            gridY: 4,
                            side: 'right',
                          },
                        ],
                      });
                    }
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#f6f8fa] flex items-center gap-2 cursor-pointer"
                >
                  <DoorOpen className="w-3.5 h-3.5 text-purple-600" />
                  문 추가
                </button>
                <div className="my-1 border-t border-[#e5e7eb]" />
                <button
                  type="button"
                  onClick={() => {
                    removeNode(contextMenu.nodeId);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  맵에서 방 제거
                </button>
              </>
            )}

            {contextMenu.kind === 'edge' && (
              <button
                type="button"
                onClick={() => {
                  removeEdge(contextMenu.edgeId);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                연결선 삭제
              </button>
            )}

            {contextMenu.kind === 'ai-node' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const nid = contextMenu.aiNodeId;
                    setContextMenu(null);
                    void runAiNode(nid);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 text-indigo-700 flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  AI 노드 실행
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateAiNode(contextMenu.aiNodeId, {
                      cachedOutput: undefined,
                      cachedImageUrl: undefined,
                      cachedAt: undefined,
                      lastToolLogs: undefined,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#f6f8fa] flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#57606a]" />
                  결과 비우기
                </button>
                <div className="my-1 border-t border-[#e5e7eb]" />
                <button
                  type="button"
                  onClick={() => {
                    removeAiNode(contextMenu.aiNodeId);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  AI 노드 삭제
                </button>
              </>
            )}

            {contextMenu.kind === 'ann' && (
              <>
                {contextMenu.annType === 'text' && (
                  <div className="px-3 py-1.5 flex items-center gap-1.5">
                    <span className="text-[11px] text-[#656d76] mr-1">배경:</span>
                    {NOTE_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          updateAnnotation(contextMenu.annId, { bgColor: c });
                          setContextMenu(null);
                        }}
                        style={{ backgroundColor: c }}
                        className="w-4 h-4 rounded-full border border-[#d0d7de] cursor-pointer"
                      />
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    removeAnnotation(contextMenu.annId);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  삭제
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <ImageLightboxModal
        src={lightboxUrl}
        alt="레벨 디자인 이미지"
        onClose={() => setLightboxUrl(null)}
      />
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Box,
  Check,
  Copy,
  Database,
  DoorOpen,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Globe,
  Grid3X3,
  Image as ImageIcon,
  ImagePlus,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Magnet,
  Maximize2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Scan,
  SkipForward,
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
import {
  startAiPipelineJobApi,
  stopAiPipelineJobApi,
  uploadImageFile,
} from '../../lib/api';
import type {
  AnnotationBox,
  DoorSide,
  EntityType,
  LevelMapNode,
  LevelMapRecord,
  PipelineEdge,
  PipelineNode,
  PipelineNodeType,
  RoomDoor,
  RoomRecord,
} from '../../types/workspace';
import { ImageLightboxModal } from '../common/ImageLightboxModal';
import { MentionEditor } from '../editor/MentionEditor';
import { MentionText } from '../editor/MentionText';

const ROOM_GRID_SIZE = 11;
const GRID_STEP = 24;
const CARD_SIZE = ROOM_GRID_SIZE * GRID_STEP; // 264px -> 11x11 exact 24px cells
const NOTE_COLORS = ['#fef9c3', '#dbeafe', '#dcfce7', '#fce7f3', '#f3e8ff'];

interface LevelDesignCanvasProps {
  mapId: string;
  pageContext: Record<string, unknown> | null;
  onInspect: (type: EntityType, id: string) => void;
  onOpenRoomEditor: (roomId: string) => void;
  onOpenIdeaDoc: (docId: string, name: string) => void;
}

type ContextMenuTarget =
  | { kind: 'canvas'; canvasX: number; canvasY: number; screenX: number; screenY: number }
  | { kind: 'node'; nodeId: string; roomId: string; screenX: number; screenY: number }
  | { kind: 'edge'; edgeId: string; screenX: number; screenY: number }
  | { kind: 'ann'; annId: string; annType: 'text' | 'image'; screenX: number; screenY: number }
  | { kind: 'pipe-node'; nodeId: string; nodeType: PipelineNodeType; screenX: number; screenY: number }
  | { kind: 'pipe-edge'; edgeId: string; screenX: number; screenY: number };

interface WireDropMenuState {
  sourceNodeId: string;
  sourceIsRoom?: boolean;
  fromSide: 'in' | 'out';
  canvasX: number;
  canvasY: number;
  screenX: number;
  screenY: number;
}

function inferWallSide11(gridX: number, gridY: number): DoorSide {
  const distTop = gridY;
  const distBottom = ROOM_GRID_SIZE - 1 - gridY;
  const distLeft = gridX;
  const distRight = ROOM_GRID_SIZE - 1 - gridX;
  const min = Math.min(distTop, distBottom, distLeft, distRight);
  if (min === distTop) return 'top';
  if (min === distRight) return 'right';
  if (min === distBottom) return 'bottom';
  return 'left';
}

function getDoorPortCoords(
  node: LevelMapNode,
  door: RoomDoor
): { x: number; y: number; nx: number; ny: number } {
  const clamp = (v: number) => Math.max(0.04, Math.min(0.96, (v + 0.5) / ROOM_GRID_SIZE));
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

export const LevelDesignCanvas: React.FC<LevelDesignCanvasProps> = ({
  mapId,
  onInspect,
  onOpenRoomEditor,
  onOpenIdeaDoc,
}) => {
  const {
    levelMaps,
    rooms,
    items,
    attributes,
    actions,
    files,
    peers,
    user,
    updateLevelMap,
    createRoom,
    upsertRoom,
    upsertFile,
    updateIdeaDoc,
    updatePresence,
  } = useWorkspace();

  const map: LevelMapRecord = levelMaps[mapId] || {
    id: mapId,
    nodes: [],
    edges: [],
    annotations: [],
  };

  // Transparently unify legacy `map.aiNodes` into `PipelineNode[]`
  const effectivePipelineNodes: PipelineNode[] = useMemo(() => {
    const base = map.pipelineNodes || [];
    const seenIds = new Set(base.map((n) => n.id));
    const legacy = (map.aiNodes || [])
      .filter((a) => !seenIds.has(a.id))
      .map(
        (a): PipelineNode => ({
          id: a.id,
          type: 'ai',
          title: a.title,
          x: a.x,
          y: a.y,
          width: a.width || 336,
          content: a.content,
          allowDbWrite: a.allowDbWrite,
          allowWebSearch: a.allowWebSearch,
          cachedOutput: a.cachedOutput,
          cachedImageUrl: a.cachedImageUrl,
          cachedAt: a.cachedAt,
          lastToolLogs: a.lastToolLogs,
        })
      );
    return [...base, ...legacy];
  }, [map.pipelineNodes, map.aiNodes]);

  const effectivePipelineEdges: PipelineEdge[] = useMemo(
    () => map.pipelineEdges || [],
    [map.pipelineEdges]
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 48, y: 48 });
  const [zoom, setZoom] = useState(1);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  const mapRef = useRef(map);
  mapRef.current = map;
  const pipeNodesRef = useRef(effectivePipelineNodes);
  pipeNodesRef.current = effectivePipelineNodes;
  const pipeEdgesRef = useRef(effectivePipelineEdges);
  pipeEdgesRef.current = effectivePipelineEdges;

  const [snapEnabled, setSnapEnabled] = useState(true);
  const [roomViewMode, setRoomViewMode] = useState<'card' | 'grid'>('card');
  const [showAiLayer, setShowAiLayer] = useState(true);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedPipeEdgeId, setSelectedPipeEdgeId] = useState<string | null>(null);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [wireDropMenu, setWireDropMenu] = useState<WireDropMenuState | null>(null);

  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [copiedNodeId, setCopiedNodeId] = useState<string | null>(null);
  const [editingTitleNodeId, setEditingTitleNodeId] = useState<string | null>(null);
  const [uploadingNodeId, setUploadingNodeId] = useState<string | null>(null);
  const [dbPickVal, setDbPickVal] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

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
    | {
        kind: 'pipe-node';
        nodeId: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
      }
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
    | {
        kind: 'pipe-wire';
        sourceNodeId: string;
        sourceIsRoom?: boolean;
        fromSide: 'in' | 'out';
        startX: number;
        startY: number;
        curX: number;
        curY: number;
      }
    | null
  >(null);

  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const levelNodeMap = useMemo(
    () => new Map(map.nodes.map((n) => [n.id, n])),
    [map.nodes]
  );
  const pipeNodeMap = useMemo(
    () => new Map(effectivePipelineNodes.map((n) => [n.id, n])),
    [effectivePipelineNodes]
  );

  const isAnyRunning = effectivePipelineNodes.some(
    (n) => n.runStatus === 'running' || n.runStatus === 'queued'
  );

  const snap = useCallback(
    (val: number) => (snapEnabled ? Math.round(val / GRID_STEP) * GRID_STEP : Math.round(val)),
    [snapEnabled]
  );

  const updatePipelineData = useCallback(
    (nextNodes: PipelineNode[], nextEdges: PipelineEdge[]) => {
      updateLevelMap({
        ...mapRef.current,
        pipelineNodes: nextNodes,
        pipelineEdges: nextEdges,
        aiNodes: undefined,
      });
    },
    [updateLevelMap]
  );

  // Native non-passive wheel listener so mouse wheel directly zooms around cursor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (
        (e.target as HTMLElement).closest(
          '.mention-editor-content, textarea, select, .ai-node-scroll'
        )
      ) {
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

      const worldX = (mouseX - curPan.x) / curZoom;
      const worldY = (mouseY - curPan.y) / curZoom;
      setZoom(nextZoom);
      setPan({ x: mouseX - worldX * nextZoom, y: mouseY - worldY * nextZoom });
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
    if (showAiLayer) {
      for (const pn of effectivePipelineNodes) {
        boxes.push({ x1: pn.x, y1: pn.y, x2: pn.x + (pn.width || 300), y2: pn.y + 260 });
      }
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
      Math.max(
        0.35,
        Math.min((rect.width - padding * 2) / contentW, (rect.height - padding * 2) / contentH)
      )
    );

    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: Math.round((rect.width - contentW * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((rect.height - contentH * nextZoom) / 2 - minY * nextZoom),
    });
  }, [map.nodes, map.annotations, effectivePipelineNodes, showAiLayer]);

  // --- Level Design Room & Annotation Handlers ---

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
    updateLevelMap({ ...mapRef.current, nodes: [...mapRef.current.nodes, nextNode] });
    setSelectedNodeId(nextNode.id);
    onInspect('room', room.id);
  };

  const handlePlaceExistingRoom = (roomId: string) => {
    if (!roomId) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const cx = rect ? (rect.width / 2 - pan.x) / zoom - CARD_SIZE / 2 : 168;
    const cy = rect ? (rect.height / 2 - pan.y) / zoom - CARD_SIZE / 2 : 168;
    const cur = mapRef.current;
    const nextNode: LevelMapNode = {
      id: `node-${uuidv4().slice(0, 8)}`,
      roomId,
      x: snap(cx + (cur.nodes.length % 4) * GRID_STEP),
      y: snap(cy + (cur.nodes.length % 4) * GRID_STEP),
    };
    updateLevelMap({ ...cur, nodes: [...cur.nodes, nextNode] });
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
    const cur = mapRef.current;
    updateLevelMap({ ...cur, annotations: [...(cur.annotations || []), ann] });
    setSelectedAnnId(ann.id);
  };

  const handleAddImages = async (filesList: FileList | File[]) => {
    const valid = Array.from(filesList).filter((f) => f.type.startsWith('image/'));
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
    const cur = mapRef.current;
    updateLevelMap({ ...cur, annotations: [...(cur.annotations || []), ...newAnns] });
  };

  const removeNode = (nodeId: string) => {
    const cur = mapRef.current;
    const nextPipeEdges = pipeEdgesRef.current.filter(
      (e) => e.sourceNodeId !== nodeId && e.targetNodeId !== nodeId
    );
    updateLevelMap({
      ...cur,
      nodes: cur.nodes.filter((n) => n.id !== nodeId),
      edges: cur.edges.filter((e) => e.sourceNodeId !== nodeId && e.targetNodeId !== nodeId),
      pipelineNodes: pipeNodesRef.current,
      pipelineEdges: nextPipeEdges,
      aiNodes: undefined,
    });
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const removeEdge = (edgeId: string) => {
    const cur = mapRef.current;
    updateLevelMap({ ...cur, edges: cur.edges.filter((e) => e.id !== edgeId) });
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
  };

  const toggleDoorAtCell = (room: RoomRecord, nodeId: string, gx: number, gy: number) => {
    const existing = (room.doors || []).find((d) => d.gridX === gx && d.gridY === gy);
    if (existing) {
      upsertRoom({
        ...room,
        doors: (room.doors || []).filter((d) => d.id !== existing.id),
      });
      const cur = mapRef.current;
      const filteredEdges = cur.edges.filter(
        (ed) =>
          !(
            (ed.sourceNodeId === nodeId && ed.sourceDoorId === existing.id) ||
            (ed.targetNodeId === nodeId && ed.targetDoorId === existing.id)
          )
      );
      if (filteredEdges.length !== cur.edges.length) {
        updateLevelMap({ ...cur, edges: filteredEdges });
      }
      return;
    }

    const nextDoor: RoomDoor = {
      id: `door-${uuidv4().slice(0, 8)}`,
      label: `문 ${(room.doors?.length || 0) + 1}`,
      gridX: gx,
      gridY: gy,
      side: inferWallSide11(gx, gy),
    };
    upsertRoom({
      ...room,
      doors: [...(room.doors || []), nextDoor],
    });
  };

  const updateAnnotation = (annId: string, patch: Partial<AnnotationBox>) => {
    const cur = mapRef.current;
    updateLevelMap({
      ...cur,
      annotations: (cur.annotations || []).map((a) => (a.id === annId ? { ...a, ...patch } : a)),
    });
  };

  const removeAnnotation = (annId: string) => {
    const cur = mapRef.current;
    updateLevelMap({
      ...cur,
      annotations: (cur.annotations || []).filter((a) => a.id !== annId),
    });
  };

  // --- AI Pipeline Node & Wire Handlers ---

  const createPipeNodeObject = (
    type: PipelineNodeType,
    x: number,
    y: number,
    initialTitle?: string,
    initialContent?: string
  ): PipelineNode => {
    const curNodes = pipeNodesRef.current;
    const defaults: Record<PipelineNodeType, { title: string; width: number }> = {
      text: { title: '텍스트 / DB 입력', width: 288 },
      image: { title: '참고 이미지 입력', width: 288 },
      ai: {
        title: `AI 프롬프트 ${curNodes.filter((n) => n.type === 'ai').length + 1}`,
        width: 336,
      },
      'output-text': { title: '텍스트 출력', width: 312 },
      'output-image': { title: '이미지 출력', width: 312 },
    };

    return {
      id: `pnode-${uuidv4().slice(0, 8)}`,
      type,
      title: initialTitle || defaults[type].title,
      x: snap(x),
      y: snap(y),
      width: defaults[type].width,
      content: initialContent || '',
      allowDbWrite: type === 'ai',
      allowWebSearch: false,
    };
  };

  const addPipeNode = (
    type: PipelineNodeType,
    initialTitle?: string,
    initialContent?: string,
    atPos?: { x: number; y: number }
  ) => {
    setShowAiLayer(true);
    const curNodes = pipeNodesRef.current;
    const rect = containerRef.current?.getBoundingClientRect();
    const offset = (curNodes.length % 5) * 24;
    const cx = atPos
      ? atPos.x
      : rect
        ? (rect.width / 2 - pan.x) / zoom - 150 + offset
        : 144 + offset;
    const cy = atPos
      ? atPos.y
      : rect
        ? (rect.height / 2 - pan.y) / zoom - 100 + offset
        : 144 + offset;

    const node = createPipeNodeObject(type, cx, cy, initialTitle, initialContent);
    updatePipelineData([...curNodes, node], pipeEdgesRef.current);
  };

  const addPipeNodeFromWireDrop = (type: PipelineNodeType) => {
    if (!wireDropMenu) return;
    setShowAiLayer(true);
    const widthGuess = type === 'ai' ? 336 : type === 'text' || type === 'image' ? 288 : 312;
    const nx =
      wireDropMenu.fromSide === 'out'
        ? wireDropMenu.canvasX
        : wireDropMenu.canvasX - widthGuess;
    const ny = wireDropMenu.canvasY - 36;
    const newNode = createPipeNodeObject(type, nx, ny);

    const newEdge: PipelineEdge =
      wireDropMenu.fromSide === 'out'
        ? {
            id: `pedge-${uuidv4().slice(0, 8)}`,
            sourceNodeId: wireDropMenu.sourceNodeId,
            targetNodeId: newNode.id,
          }
        : {
            id: `pedge-${uuidv4().slice(0, 8)}`,
            sourceNodeId: newNode.id,
            targetNodeId: wireDropMenu.sourceNodeId,
          };

    updatePipelineData(
      [...pipeNodesRef.current, newNode],
      [...pipeEdgesRef.current, newEdge]
    );
    setWireDropMenu(null);
  };

  const duplicatePipeNode = (nodeId: string) => {
    const orig = pipeNodesRef.current.find((n) => n.id === nodeId);
    if (!orig) return;
    const copy: PipelineNode = {
      ...orig,
      id: `pnode-${uuidv4().slice(0, 8)}`,
      title: `${orig.title} (복사)`,
      x: snap(orig.x + 48),
      y: snap(orig.y + 48),
      cachedOutput: undefined,
      cachedImageUrl: undefined,
      cachedAt: undefined,
      lastToolLogs: undefined,
      runStatus: 'idle',
      runError: undefined,
      runStartedBy: undefined,
      runStartedAt: undefined,
    };
    updatePipelineData([...pipeNodesRef.current, copy], pipeEdgesRef.current);
  };

  const handlePickDbEntity = (rawVal: string) => {
    if (!rawVal) return;
    const [type, id] = rawVal.split(':') as [EntityType, string];
    if (type === 'item') {
      const it = items.find((i) => i.id === id);
      if (it) {
        addPipeNode(
          'text',
          `아이템: ${it.name}`,
          `[[item:${it.id}]]\n가치: ${it.value}\n설명: ${it.description || ''}`
        );
      }
    } else if (type === 'attr') {
      const at = attributes.find((a) => a.id === id);
      if (at) {
        addPipeNode(
          'text',
          `속성: ${at.name}`,
          `[[attr:${at.id}]] (유형: ${at.type})\n설명: ${at.description || ''}`
        );
      }
    } else if (type === 'action') {
      const ac = actions.find((a) => a.id === id);
      if (ac) {
        addPipeNode(
          'text',
          `행위: ${ac.name}`,
          `[[action:${ac.id}]] (${ac.category})\n설명: ${ac.description || ''}`
        );
      }
    } else if (type === 'room') {
      const rm = rooms.find((r) => r.id === id);
      if (rm) {
        addPipeNode(
          'text',
          `방: ${rm.name}`,
          `[[room:${rm.id}]]\n배치 아이템 수: ${rm.itemIds.length}, 해법 수: ${rm.solutions?.length || 0}\n설명: ${rm.description || ''}`
        );
      }
    }
    setDbPickVal('');
  };

  const patchPipeNode = (nodeId: string, patch: Partial<PipelineNode>) => {
    updatePipelineData(
      pipeNodesRef.current.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
      pipeEdgesRef.current
    );
  };

  const handleNodeImageUpload = async (nodeId: string, file: File) => {
    if (!file.type.startsWith('image/')) return;
    setUploadingNodeId(nodeId);
    try {
      const url = await uploadImageFile(file);
      patchPipeNode(nodeId, { imageUrl: url });
    } catch (err) {
      setWarningMsg(err instanceof Error ? err.message : '이미지 업로드 실패');
    } finally {
      setUploadingNodeId(null);
    }
  };

  const removePipeNode = (nodeId: string) => {
    updatePipelineData(
      pipeNodesRef.current.filter((n) => n.id !== nodeId),
      pipeEdgesRef.current.filter((e) => e.sourceNodeId !== nodeId && e.targetNodeId !== nodeId)
    );
  };

  const removePipeEdge = (edgeId: string) => {
    updatePipelineData(
      pipeNodesRef.current,
      pipeEdgesRef.current.filter((e) => e.id !== edgeId)
    );
    if (selectedPipeEdgeId === edgeId) setSelectedPipeEdgeId(null);
  };

  const getPipeSourcePortPosition = (nodeId: string): { x: number; y: number } | null => {
    const pNode = pipeNodeMap.get(nodeId);
    if (pNode) {
      return { x: pNode.x + (pNode.width || 300), y: pNode.y + 44 };
    }
    const roomNode = levelNodeMap.get(nodeId);
    if (roomNode) {
      return { x: roomNode.x + CARD_SIZE, y: roomNode.y + 24 };
    }
    return null;
  };

  const getPipeTargetPortPosition = (nodeId: string): { x: number; y: number } | null => {
    const pNode = pipeNodeMap.get(nodeId);
    if (!pNode) return null;
    return { x: pNode.x, y: pNode.y + 44 };
  };

  const completePipeWireToPort = (targetNodeId: string, targetSide: 'in' | 'out') => {
    if (!dragState || dragState.kind !== 'pipe-wire') return;
    if (dragState.sourceNodeId === targetNodeId || dragState.fromSide === targetSide) {
      setDragState(null);
      return;
    }

    const sourceNodeId =
      dragState.fromSide === 'out' ? dragState.sourceNodeId : targetNodeId;
    const dstNodeId =
      dragState.fromSide === 'out' ? targetNodeId : dragState.sourceNodeId;

    // Prevent Room card from being a target (Room cards only output data)
    if (levelNodeMap.has(dstNodeId)) {
      setDragState(null);
      return;
    }

    const curEdges = pipeEdgesRef.current;
    const exists = curEdges.some(
      (e) => e.sourceNodeId === sourceNodeId && e.targetNodeId === dstNodeId
    );
    if (!exists) {
      updatePipelineData(pipeNodesRef.current, [
        ...curEdges,
        {
          id: `pedge-${uuidv4().slice(0, 8)}`,
          sourceNodeId,
          targetNodeId: dstNodeId,
        },
      ]);
    }
    setDragState(null);
  };

  // --- Server-Side Background AI Execution (synced to Yjs for all collaborators) ---

  const handleStopExecution = async () => {
    try {
      await stopAiPipelineJobApi({
        containerType: 'levelmap',
        containerId: mapId,
      });
      setWarningMsg('사용자에 의해 AI 실행이 중단되었습니다.');
    } catch (err) {
      setWarningMsg(
        err instanceof Error ? err.message : 'AI 실행 중단 요청 중 오류가 발생했습니다.'
      );
    }
  };

  const handleRunOnlyThis = async (targetNodeId: string) => {
    setWarningMsg(null);
    try {
      await startAiPipelineJobApi({
        containerType: 'levelmap',
        containerId: mapId,
        mode: 'only-this',
        targetNodeId,
      });
    } catch (err) {
      setWarningMsg(
        err instanceof Error ? err.message : '노드 실행 요청 중 오류가 발생했습니다.'
      );
    }
  };

  const handleRunUpToHere = async (targetNodeId: string) => {
    setWarningMsg(null);
    try {
      await startAiPipelineJobApi({
        containerType: 'levelmap',
        containerId: mapId,
        mode: 'up-to-here',
        targetNodeId,
      });
    } catch (err) {
      setWarningMsg(
        err instanceof Error ? err.message : 'AI 실행 요청 중 오류가 발생했습니다.'
      );
    }
  };

  const handleRunAllAi = async () => {
    setWarningMsg(null);
    try {
      await startAiPipelineJobApi({
        containerType: 'levelmap',
        containerId: mapId,
        mode: 'all',
      });
    } catch (err) {
      setWarningMsg(
        err instanceof Error ? err.message : '전체 AI 실행 요청 중 오류가 발생했습니다.'
      );
    }
  };

  const saveOutputAsIdeaDoc = (node: PipelineNode) => {
    const content = node.cachedOutput || '';
    if (!content) return;
    const newId = `file-idea-${uuidv4().slice(0, 8)}`;
    const docName = `${node.title} 결과`;
    upsertFile({
      id: newId,
      parentId: null,
      name: docName,
      type: 'idea',
      order: files.length,
      createdAt: new Date().toISOString(),
    });
    updateIdeaDoc(newId, content);
    onOpenIdeaDoc(newId, docName);
  };

  // --- Shared Pointer Drag & Right-Click Panning ---

  const startRightPan = (e: React.PointerEvent, rightTarget: ContextMenuTarget) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu(null);
    setWireDropMenu(null);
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
        ...mapRef.current,
        nodes: mapRef.current.nodes.map((n) =>
          n.id === dragState.nodeId
            ? { ...n, x: snap(dragState.origX + dx), y: snap(dragState.origY + dy) }
            : n
        ),
      });
    } else if (dragState.kind === 'pipe-node') {
      const dx = (e.clientX - dragState.startX) / zoom;
      const dy = (e.clientY - dragState.startY) / zoom;
      patchPipeNode(dragState.nodeId, {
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
    } else if (dragState.kind === 'wire' || dragState.kind === 'pipe-wire') {
      setDragState({ ...dragState, curX: pt.x, curY: pt.y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragState?.kind === 'pan' && dragState.isRightClick && dragState.rightTarget) {
      const moved = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (moved < 5) {
        setContextMenu(dragState.rightTarget);
      }
    } else if (dragState?.kind === 'pipe-wire') {
      const dist = Math.hypot(
        dragState.curX - dragState.startX,
        dragState.curY - dragState.startY
      );
      if (dist > 15) {
        const rect = containerRef.current?.getBoundingClientRect();
        const pt = toCanvasCoords(e.clientX, e.clientY);
        setWireDropMenu({
          sourceNodeId: dragState.sourceNodeId,
          sourceIsRoom: dragState.sourceIsRoom,
          fromSide: dragState.fromSide,
          canvasX: pt.x,
          canvasY: pt.y,
          screenX: rect ? e.clientX - rect.left : 100,
          screenY: rect ? e.clientY - rect.top : 100,
        });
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
    const cur = mapRef.current;
    const exists = cur.edges.some(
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
        ...cur,
        edges: [
          ...cur.edges,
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
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Delete') {
          if (selectedEdgeId) removeEdge(selectedEdgeId);
          if (selectedPipeEdgeId) removePipeEdge(selectedPipeEdgeId);
        }
        if (e.key === 'Escape') {
          setContextMenu(null);
          setWireDropMenu(null);
        }
      }}
    >
      {/* Unified Toolbar */}
      <div className="px-4 py-2 bg-white border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 shrink-0 z-10">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Level Design Controls */}
          <button
            type="button"
            onClick={() => handleAddNewRoomAt()}
            className="px-2.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />새 방
          </button>

          <select
            value=""
            onChange={(e) => handlePlaceExistingRoom(e.target.value)}
            className="px-2 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg max-w-[140px]"
          >
            <option value="">+ 기존 방 배치...</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => handleAddTextNoteAt()}
            className="px-2 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <StickyNote className="w-3.5 h-3.5" />
            메모
          </button>

          <label className="px-2 py-1.5 bg-[#f6f8fa] hover:bg-[#eaeef2] text-[#1f2328] border border-[#d0d7de] text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer">
            <ImagePlus className="w-3.5 h-3.5" />
            이미지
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
              카드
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
              그리드
            </button>
          </div>

          <div className="h-5 w-px bg-[#d0d7de] mx-0.5" />

          {/* AI Flow Controls */}
          <button
            type="button"
            onClick={() => addPipeNode('text')}
            className="px-2 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 border border-[#d0d7de] text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-slate-600" />
            +텍스트
          </button>
          <button
            type="button"
            onClick={() => addPipeNode('image')}
            className="px-2 py-1.5 bg-cyan-50 hover:bg-cyan-100 text-cyan-900 border border-cyan-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
            +이미지입력
          </button>
          <button
            type="button"
            onClick={() => addPipeNode('ai')}
            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            +AI
          </button>
          <button
            type="button"
            onClick={() => addPipeNode('output-text')}
            className="px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            +텍스트출력
          </button>
          <button
            type="button"
            onClick={() => addPipeNode('output-image')}
            className="px-2 py-1.5 bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            +이미지출력
          </button>

          <select
            value={dbPickVal}
            onChange={(e) => handlePickDbEntity(e.target.value)}
            className="px-2 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg max-w-[155px]"
          >
            <option value="">+ DB 노드 꺼내기...</option>
            <optgroup label="방 (Rooms)">
              {rooms.map((r) => (
                <option key={r.id} value={`room:${r.id}`}>
                  [방] {r.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="아이템 (Items)">
              {items.map((i) => (
                <option key={i.id} value={`item:${i.id}`}>
                  [아이템] {i.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="행위 (Actions)">
              {actions.map((a) => (
                <option key={a.id} value={`action:${a.id}`}>
                  [행위] {a.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="속성 (Attributes)">
              {attributes.map((at) => (
                <option key={at.id} value={`attr:${at.id}`}>
                  [속성] {at.name}
                </option>
              ))}
            </optgroup>
          </select>

          {isAnyRunning ? (
            <button
              type="button"
              onClick={handleStopExecution}
              className="px-2.5 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              중단
            </button>
          ) : (
            effectivePipelineNodes.length > 0 && (
              <button
                type="button"
                onClick={handleRunAllAi}
                className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                전체 AI 실행
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => setShowAiLayer((v) => !v)}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              showAiLayer
                ? 'bg-sky-50 border-sky-300 text-sky-800'
                : 'bg-white border-[#d0d7de] text-[#656d76]'
            }`}
            title="AI 플로우 레이어 표시 / 숨기기"
          >
            {showAiLayer ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            AI 레이어
          </button>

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
            스냅
          </button>

          {(selectedEdgeId || selectedPipeEdgeId) && (
            <button
              type="button"
              onClick={() => {
                if (selectedEdgeId) removeEdge(selectedEdgeId);
                if (selectedPipeEdgeId) removePipeEdge(selectedPipeEdgeId);
              }}
              className="px-2 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              선 삭제
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 text-xs text-[#57606a]">
          <button
            type="button"
            onClick={fitView}
            className="px-2 py-1.5 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
            title="전체 보드 맞추기"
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
          <span className="w-10 text-center font-mono text-[11px]">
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

      {warningMsg && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{warningMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setWarningMsg(null)}
            className="text-amber-700 hover:text-amber-950 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Unified Infinite Grid Canvas */}
      <div
        ref={containerRef}
        onContextMenu={(e) => e.preventDefault()}
        onMouseDownCapture={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerDownCapture={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu(null);
            setWireDropMenu(null);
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
          setWireDropMenu(null);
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
            setSelectedPipeEdgeId(null);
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
          {/* SVG Connections Layer (Room Door Wires + AI Pipeline Wires) */}
          <svg
            data-canvas-bg="true"
            className="overflow-visible absolute top-0 left-0 w-1 h-1 pointer-events-none"
          >
            {/* Room Door-to-Door Edges (Indigo/Purple) */}
            {map.edges.map((edge) => {
              const srcNode = levelNodeMap.get(edge.sourceNodeId);
              const dstNode = levelNodeMap.get(edge.targetNodeId);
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
                setSelectedPipeEdgeId(null);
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

            {/* AI Pipeline Wires (Sky Blue) */}
            {showAiLayer &&
              effectivePipelineEdges.map((edge) => {
                const p1 = getPipeSourcePortPosition(edge.sourceNodeId);
                const p2 = getPipeTargetPortPosition(edge.targetNodeId);
                if (!p1 || !p2) return null;
                const dx = Math.max(60, Math.abs(p2.x - p1.x) * 0.45);
                const pathD = `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
                const selected = selectedPipeEdgeId === edge.id;

                const onPipeEdgePointerDown = (e: React.PointerEvent) => {
                  if (e.button === 2) {
                    const rect = containerRef.current?.getBoundingClientRect();
                    startRightPan(e, {
                      kind: 'pipe-edge',
                      edgeId: edge.id,
                      screenX: rect ? e.clientX - rect.left : 0,
                      screenY: rect ? e.clientY - rect.top : 0,
                    });
                    return;
                  }
                  e.stopPropagation();
                  setSelectedPipeEdgeId(edge.id);
                  setSelectedEdgeId(null);
                };

                return (
                  <g key={edge.id} className="pointer-events-auto cursor-pointer">
                    <path
                      d={pathD}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      onPointerDown={onPipeEdgePointerDown}
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={selected ? '#dc2626' : '#0284c7'}
                      strokeWidth={selected ? 3.5 : 2.5}
                      strokeDasharray={levelNodeMap.has(edge.sourceNodeId) ? '6 3' : undefined}
                      strokeLinecap="round"
                      onPointerDown={onPipeEdgePointerDown}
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
                stroke="#6366f1"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}

            {dragState?.kind === 'pipe-wire' && (
              <line
                x1={dragState.startX}
                y1={dragState.startY}
                x2={dragState.curX}
                y2={dragState.curY}
                stroke="#0284c7"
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
                  setSelectedPipeEdgeId(null);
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
                  if ((e.target as HTMLElement).closest('[data-grid-cell]')) return;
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
                  <div className="flex items-center gap-0.5 shrink-0 pr-1.5">
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenRoomEditor(room.id);
                      }}
                      className="p-1 rounded hover:bg-purple-100 text-purple-700 cursor-pointer"
                      title="11×11 단순 방 에디터 열기"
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
                  /* 11x11 Mini Grid Mode with Click-to-Place Doors */
                  <div className="flex-1 relative p-1.5 flex flex-col overflow-hidden bg-[#fcfcfd] rounded-b-[10px]">
                    <div
                      style={{
                        gridTemplateColumns: 'repeat(11, minmax(0, 1fr))',
                        gridTemplateRows: 'repeat(11, minmax(0, 1fr))',
                      }}
                      className="flex-1 relative border border-[#cbd5e1] rounded bg-white grid overflow-hidden"
                    >
                      {Array.from({ length: ROOM_GRID_SIZE * ROOM_GRID_SIZE }).map((_, idx) => {
                        const gx = idx % ROOM_GRID_SIZE;
                        const gy = Math.floor(idx / ROOM_GRID_SIZE);
                        const doorHere = (room.doors || []).find(
                          (d) => d.gridX === gx && d.gridY === gy
                        );
                        return (
                          <div
                            key={`${gx}-${gy}`}
                            data-grid-cell="true"
                            onPointerDown={(e) => {
                              if (e.button === 0) e.stopPropagation();
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleDoorAtCell(room, node.id, gx, gy);
                            }}
                            className={`border border-[#f1f5f9] flex items-center justify-center cursor-pointer transition-colors ${
                              doorHere
                                ? 'bg-purple-200/90 hover:bg-rose-200'
                                : 'hover:bg-purple-100/70'
                            }`}
                            title={
                              doorHere
                                ? `${doorHere.label} (${gx},${gy}) · 클릭하여 문 삭제`
                                : `(${gx},${gy}) 클릭하여 문 추가`
                            }
                          >
                            {doorHere && (
                              <span className="w-2 h-2 rounded-full bg-purple-700 block pointer-events-none" />
                            )}
                          </div>
                        );
                      })}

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

                {/* AI Output Port on Room Card (top-right edge) */}
                {showAiLayer && (
                  <div
                    style={{ right: -9, top: 15 }}
                    title="방 데이터를 AI 노드로 연결 (드래그하거나 빈 공간에 놓아 AI 노드 생성)"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      const pt = getPipeSourcePortPosition(node.id) || {
                        x: node.x + CARD_SIZE,
                        y: node.y + 24,
                      };
                      setDragState({
                        kind: 'pipe-wire',
                        sourceNodeId: node.id,
                        sourceIsRoom: true,
                        fromSide: 'out',
                        startX: pt.x,
                        startY: pt.y,
                        curX: pt.x,
                        curY: pt.y,
                      });
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      completePipeWireToPort(node.id, 'out');
                    }}
                    className="absolute w-[18px] h-[18px] rounded-full bg-sky-600 border-2 border-white shadow hover:scale-125 hover:bg-blue-700 transition-transform cursor-crosshair flex items-center justify-center"
                  >
                    <Bot className="w-2.5 h-2.5 text-white" />
                  </div>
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

          {/* AI Pipeline Nodes */}
          {showAiLayer &&
            effectivePipelineNodes.map((node) => {
              const isRunning = node.runStatus === 'running';
              const isQueued = node.runStatus === 'queued';
              const isError = node.runStatus === 'error';
              const headerColors: Record<PipelineNodeType, string> = {
                text: 'bg-slate-50 border-slate-200 text-slate-800',
                image: 'bg-cyan-50 border-cyan-200 text-cyan-900',
                ai: 'bg-blue-50 border-blue-200 text-blue-900',
                'output-text': 'bg-emerald-50 border-emerald-200 text-emerald-900',
                'output-image': 'bg-violet-50 border-violet-200 text-violet-900',
              };

              return (
                <div
                  key={node.id}
                  style={{ left: node.x, top: node.y, width: node.width || 300 }}
                  onPointerDown={(e) => {
                    if (e.button === 2) {
                      const rect = containerRef.current?.getBoundingClientRect();
                      startRightPan(e, {
                        kind: 'pipe-node',
                        nodeId: node.id,
                        nodeType: node.type,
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
                      kind: 'pipe-node',
                      nodeId: node.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: node.x,
                      origY: node.y,
                    });
                  }}
                  className={`absolute bg-white rounded-xl border shadow-md flex flex-col ${
                    isRunning
                      ? 'border-blue-500 ring-2 ring-blue-500/25'
                      : isQueued
                        ? 'border-amber-400 ring-2 ring-amber-400/20'
                        : isError
                          ? 'border-red-400 ring-2 ring-red-400/20'
                          : 'border-[#d0d7de]'
                  }`}
                >
                  {/* Header */}
                  <div
                    onPointerDown={(e) => {
                      if (e.button !== 0 || (e.target as HTMLElement).closest('input, button')) {
                        return;
                      }
                      e.stopPropagation();
                      setDragState({
                        kind: 'pipe-node',
                        nodeId: node.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: node.x,
                        origY: node.y,
                      });
                    }}
                    className={`px-3 py-2.5 border-b rounded-t-xl flex items-center justify-between gap-2 cursor-move select-none ${headerColors[node.type]}`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      {node.type === 'text' && <FileText className="w-3.5 h-3.5 shrink-0" />}
                      {node.type === 'image' && (
                        <ImagePlus className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                      )}
                      {node.type === 'ai' && <Bot className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                      {node.type === 'output-text' && (
                        <FilePlus2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      {node.type === 'output-image' && (
                        <ImageIcon className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                      )}

                      {editingTitleNodeId === node.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={node.title}
                          onChange={(e) => patchPipeNode(node.id, { title: e.target.value })}
                          onBlur={() => setEditingTitleNodeId(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === 'Escape') {
                              setEditingTitleNodeId(null);
                            }
                          }}
                          className="font-bold text-xs bg-white border border-blue-500 rounded px-1.5 py-0.5 min-w-0 flex-1 focus:outline-none"
                        />
                      ) : (
                        <span
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingTitleNodeId(node.id);
                          }}
                          title="더블클릭하여 제목 수정 · 드래그하여 이동"
                          className="font-bold text-xs truncate flex-1 py-0.5"
                        >
                          {node.title}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {isRunning && (
                        <span className="px-1.5 py-0.5 mr-1 rounded-full bg-blue-600 text-white text-[9px] font-semibold inline-flex items-center gap-1">
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          실행중
                        </span>
                      )}
                      {isQueued && (
                        <span className="px-1.5 py-0.5 mr-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-semibold">
                          대기중
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingTitleNodeId(node.id);
                        }}
                        className="p-0.5 rounded hover:bg-black/10 text-[#656d76] cursor-pointer"
                        title="제목 편집"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removePipeNode(node.id)}
                        className="p-0.5 rounded hover:bg-black/10 text-[#656d76] cursor-pointer"
                        title="노드 삭제"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="p-3 space-y-2.5 text-xs select-text">
                    {node.type === 'text' && (
                      <MentionEditor
                        value={node.content}
                        onChange={(content) => patchPipeNode(node.id, { content })}
                        minHeight="90px"
                        compact
                        placeholder="텍스트 입력 또는 / 로 DB 객체 연결..."
                        onSelectEntity={onInspect}
                      />
                    )}

                    {node.type === 'image' && (
                      <div
                        className="space-y-2"
                        onPaste={(e) => {
                          const file = Array.from(e.clipboardData?.files || []).find((f) =>
                            f.type.startsWith('image/')
                          );
                          if (file) {
                            e.preventDefault();
                            void handleNodeImageUpload(node.id, file);
                          }
                        }}
                      >
                        <div className="min-h-[112px] rounded-lg bg-[#f9fafb] border border-[#e5e7eb] flex items-center justify-center overflow-hidden p-1.5 relative group">
                          {node.imageUrl ? (
                            <>
                              <img
                                src={node.imageUrl}
                                alt={node.title}
                                onClick={() => setLightboxUrl(node.imageUrl!)}
                                className="max-h-40 w-full object-contain cursor-zoom-in rounded"
                                title="클릭하여 확대 보기"
                              />
                              <button
                                type="button"
                                onClick={() => patchPipeNode(node.id, { imageUrl: undefined })}
                                className="absolute top-1.5 right-1.5 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 cursor-pointer"
                                title="이미지 제거"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-[#8c959f] text-center px-3">
                              이미지 업로드, Ctrl+V 붙여넣기 또는 아래 DB 참고 이미지를 선택하세요.
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <label className="px-2 py-1 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] text-[11px] font-medium text-[#1f2328] cursor-pointer shrink-0">
                            {uploadingNodeId === node.id ? '업로드 중...' : '+ 파일'}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handleNodeImageUpload(node.id, file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          <select
                            value=""
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val) return;
                              const [kind, rest] = val.split('::');
                              const [eid, imgIdxStr] = rest.split('#');
                              const idx = Number(imgIdxStr || 0);
                              if (kind === 'item') {
                                const it = items.find((x) => x.id === eid);
                                const url = it?.images?.[idx];
                                if (url) {
                                  patchPipeNode(node.id, {
                                    imageUrl: url,
                                    content: node.content.trim()
                                      ? node.content
                                      : `[[item:${it.id}]] 참고 이미지`,
                                  });
                                }
                              } else if (kind === 'room') {
                                const rm = rooms.find((x) => x.id === eid);
                                const url = rm?.images?.[idx];
                                if (url) {
                                  patchPipeNode(node.id, {
                                    imageUrl: url,
                                    content: node.content.trim()
                                      ? node.content
                                      : `[[room:${rm.id}]] 참고 이미지`,
                                  });
                                }
                              }
                            }}
                            className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-white border border-[#d0d7de] rounded"
                          >
                            <option value="">DB 참고 이미지...</option>
                            {items
                              .filter((i) => (i.images || []).length > 0)
                              .map((i) =>
                                (i.images || []).map((_, idx) => (
                                  <option key={`${i.id}-${idx}`} value={`item::${i.id}#${idx}`}>
                                    [아이템] {i.name} #{idx + 1}
                                  </option>
                                ))
                              )}
                            {rooms
                              .filter((r) => (r.images || []).length > 0)
                              .map((r) =>
                                (r.images || []).map((_, idx) => (
                                  <option key={`${r.id}-${idx}`} value={`room::${r.id}#${idx}`}>
                                    [방] {r.name} #{idx + 1}
                                  </option>
                                ))
                              )}
                          </select>
                        </div>

                        <input
                          type="text"
                          value={node.content}
                          onChange={(e) => patchPipeNode(node.id, { content: e.target.value })}
                          placeholder="이미지 설명/용도 메모 (선택)..."
                          className="w-full px-2 py-1 text-[11px] border border-[#d0d7de] rounded bg-white"
                        />
                      </div>
                    )}

                    {node.type === 'ai' && (
                      <>
                        <MentionEditor
                          value={node.content}
                          onChange={(content) => patchPipeNode(node.id, { content })}
                          minHeight="84px"
                          compact
                          placeholder="AI 프롬프트 입력 (/ 로 방·아이템·행위 지정, 왼쪽 입력 연결 가능)..."
                          onSelectEntity={onInspect}
                        />

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              patchPipeNode(node.id, { allowDbWrite: !node.allowDbWrite })
                            }
                            className={`px-2 py-0.5 rounded-full border flex items-center gap-1 cursor-pointer ${
                              node.allowDbWrite
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700 font-medium'
                                : 'bg-white border-[#d0d7de] text-[#656d76]'
                            }`}
                          >
                            <Database className="w-3 h-3" />
                            DB 수정 {node.allowDbWrite ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              patchPipeNode(node.id, { allowWebSearch: !node.allowWebSearch })
                            }
                            className={`px-2 py-0.5 rounded-full border flex items-center gap-1 cursor-pointer ${
                              node.allowWebSearch
                                ? 'bg-amber-50 border-amber-300 text-amber-800 font-medium'
                                : 'bg-white border-[#d0d7de] text-[#656d76]'
                            }`}
                          >
                            <Globe className="w-3 h-3" />
                            외부 검색 {node.allowWebSearch ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1 border-t border-[#eaeef2]">
                          {isRunning || isQueued ? (
                            <button
                              type="button"
                              onClick={() => void handleStopExecution()}
                              className="w-full px-2 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>
                                {isRunning ? '실행 중' : '대기 중'} ({node.runStartedBy || 'AI'}) · 클릭해 중단
                              </span>
                              <Square className="w-2.5 h-2.5 fill-current" />
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isAnyRunning}
                                onClick={() => void handleRunOnlyThis(node.id)}
                                className="flex-1 px-2 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] text-[11px] font-semibold text-[#1f2328] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                title="이전 노드의 캐시된 결과로 이 노드만 실행"
                              >
                                <SkipForward className="w-3 h-3 text-blue-600" />
                                이것만 실행
                              </button>
                              <button
                                type="button"
                                disabled={isAnyRunning}
                                onClick={() => void handleRunUpToHere(node.id)}
                                className="flex-1 px-2 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                title="연결된 이전 노드부터 이 노드까지 전부 실행"
                              >
                                <Play className="w-3 h-3" />
                                여기까지 실행
                              </button>
                            </>
                          )}
                        </div>

                        {isError && node.runError && (
                          <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700 whitespace-pre-wrap">
                            {node.runError}
                          </div>
                        )}

                        {node.cachedOutput && (
                          <div className="p-2 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb] space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-[#656d76]">
                              <span className="font-semibold text-emerald-700">
                                캐시됨 ({node.cachedAt ? new Date(node.cachedAt).toLocaleTimeString() : ''})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  patchPipeNode(node.id, {
                                    cachedOutput: undefined,
                                    cachedImageUrl: undefined,
                                    cachedAt: undefined,
                                    lastToolLogs: undefined,
                                    runStatus: 'idle',
                                    runError: undefined,
                                    runStartedBy: undefined,
                                    runStartedAt: undefined,
                                  })
                                }
                                className="hover:text-red-600 cursor-pointer"
                              >
                                캐시 비우기
                              </button>
                            </div>
                            <div className="ai-node-scroll max-h-32 overflow-y-auto text-[11px] text-[#1f2328] whitespace-pre-wrap">
                              {node.cachedOutput}
                            </div>
                            {node.lastToolLogs && node.lastToolLogs.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {node.lastToolLogs.map((tl, idx) => (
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
                      </>
                    )}

                    {node.type === 'output-text' && (
                      <>
                        <div className="ai-node-scroll min-h-[96px] max-h-60 overflow-y-auto p-2.5 rounded-lg bg-[#f9fafb] border border-[#e5e7eb] text-xs whitespace-pre-wrap text-[#1f2328]">
                          {node.cachedOutput || (
                            <span className="text-[#8c959f]">
                              연결된 방 또는 AI 노드를 실행하면 텍스트 결과가 여기에 표시됩니다.
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isAnyRunning}
                            onClick={() => void handleRunUpToHere(node.id)}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            실행
                          </button>
                          {node.cachedOutput && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(node.cachedOutput!);
                                  setCopiedNodeId(node.id);
                                  setTimeout(() => setCopiedNodeId(null), 1500);
                                }}
                                className="px-2 py-1 rounded border border-[#d0d7de] hover:bg-[#f6f8fa] text-[11px] flex items-center gap-1 cursor-pointer"
                              >
                                {copiedNodeId === node.id ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                복사
                              </button>
                              <button
                                type="button"
                                onClick={() => saveOutputAsIdeaDoc(node)}
                                className="ml-auto px-2 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                문서로 저장
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}

                    {node.type === 'output-image' && (
                      <>
                        <div className="min-h-[140px] rounded-lg bg-[#f9fafb] border border-[#e5e7eb] flex items-center justify-center overflow-hidden p-2">
                          {node.cachedImageUrl ? (
                            <img
                              src={node.cachedImageUrl}
                              alt={node.title}
                              onClick={() => setLightboxUrl(node.cachedImageUrl!)}
                              className="max-h-56 w-full object-contain cursor-zoom-in rounded"
                            />
                          ) : (
                            <span className="text-[11px] text-[#8c959f] text-center px-3">
                              AI 노드를 연결해 실행하면 생성된 도식/이미지가 표시됩니다.
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            disabled={isAnyRunning}
                            onClick={() => void handleRunUpToHere(node.id)}
                            className="px-2 py-1 rounded bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            실행
                          </button>
                          {node.cachedImageUrl && (
                            <a
                              href={node.cachedImageUrl}
                              download
                              className="text-[11px] text-blue-600 hover:underline"
                            >
                              이미지 다운로드
                            </a>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Input Port (Left) */}
                  {node.type !== 'text' && node.type !== 'image' && (
                    <div
                      style={{ left: -9, top: 35 }}
                      title="입력 포트 (드래그하거나 선을 여기로 연결)"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        const pt = getPipeTargetPortPosition(node.id) || {
                          x: node.x,
                          y: node.y + 44,
                        };
                        setDragState({
                          kind: 'pipe-wire',
                          sourceNodeId: node.id,
                          fromSide: 'in',
                          startX: pt.x,
                          startY: pt.y,
                          curX: pt.x,
                          curY: pt.y,
                        });
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        completePipeWireToPort(node.id, 'in');
                      }}
                      className="absolute w-[18px] h-[18px] rounded-full bg-slate-600 border-2 border-white shadow hover:scale-125 hover:bg-sky-600 transition-transform cursor-crosshair flex items-center justify-center"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    </div>
                  )}

                  {/* Output Port (Right) */}
                  {(node.type === 'text' || node.type === 'image' || node.type === 'ai') && (
                    <div
                      style={{ right: -9, top: 35 }}
                      title="출력 포트 (드래그해 연결하거나 빈 공간에 놓아 새 노드 추가)"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        const pt = getPipeSourcePortPosition(node.id) || {
                          x: node.x + (node.width || 300),
                          y: node.y + 44,
                        };
                        setDragState({
                          kind: 'pipe-wire',
                          sourceNodeId: node.id,
                          fromSide: 'out',
                          startX: pt.x,
                          startY: pt.y,
                          curX: pt.x,
                          curY: pt.y,
                        });
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        completePipeWireToPort(node.id, 'out');
                      }}
                      className="absolute w-[18px] h-[18px] rounded-full bg-sky-600 border-2 border-white shadow hover:scale-125 hover:bg-blue-700 transition-transform cursor-crosshair flex items-center justify-center"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    </div>
                  )}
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

        {/* ComfyUI-style Wire Drop Node Creation Menu */}
        {wireDropMenu && (
          <div
            style={{ left: wireDropMenu.screenX, top: wireDropMenu.screenY }}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute z-50 w-52 bg-white border border-[#d0d7de] rounded-xl shadow-2xl py-1.5 text-xs text-[#1f2328]"
          >
            <div className="px-3 py-1 text-[10px] font-bold text-[#656d76] border-b border-[#f0f2f4]">
              연결할 노드 추가
            </div>
            {wireDropMenu.fromSide === 'out' ? (
              <>
                <button
                  type="button"
                  onClick={() => addPipeNodeFromWireDrop('ai')}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-blue-600" />
                  AI 노드
                </button>
                <button
                  type="button"
                  onClick={() => addPipeNodeFromWireDrop('output-text')}
                  className="w-full px-3 py-1.5 text-left hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-emerald-600" />
                  텍스트 출력 노드
                </button>
                <button
                  type="button"
                  onClick={() => addPipeNodeFromWireDrop('output-image')}
                  className="w-full px-3 py-1.5 text-left hover:bg-violet-50 flex items-center gap-2 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-violet-600" />
                  이미지 출력 노드
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => addPipeNodeFromWireDrop('text')}
                  className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  텍스트 / DB 입력 노드
                </button>
                <button
                  type="button"
                  onClick={() => addPipeNodeFromWireDrop('image')}
                  className="w-full px-3 py-1.5 text-left hover:bg-cyan-50 flex items-center gap-2 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
                  참고 이미지 입력 노드
                </button>
                <button
                  type="button"
                  onClick={() => addPipeNodeFromWireDrop('ai')}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-blue-600" />
                  AI 노드
                </button>
              </>
            )}
          </div>
        )}

        {/* Unified Right-Click Context Menu */}
        {contextMenu && (
          <div
            style={{ left: contextMenu.screenX, top: contextMenu.screenY }}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute z-50 w-52 bg-white border border-[#d0d7de] rounded-xl shadow-2xl py-1.5 text-xs text-[#1f2328]"
          >
            {contextMenu.kind === 'canvas' && (
              <>
                <div className="px-3 py-1 text-[10px] font-bold text-[#656d76] border-b border-[#f0f2f4]">
                  레벨 요소
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleAddNewRoomAt(contextMenu.canvasX, contextMenu.canvasY);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-purple-50 flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-purple-600" />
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

                <div className="px-3 py-1 mt-1 text-[10px] font-bold text-[#656d76] border-y border-[#f0f2f4]">
                  AI 플로우 노드
                </div>
                <button
                  type="button"
                  onClick={() => {
                    addPipeNode('text', undefined, undefined, {
                      x: contextMenu.canvasX,
                      y: contextMenu.canvasY,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  텍스트 / DB 입력 노드
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addPipeNode('image', undefined, undefined, {
                      x: contextMenu.canvasX,
                      y: contextMenu.canvasY,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-cyan-50 flex items-center gap-2 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
                  참고 이미지 입력 노드
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addPipeNode('ai', undefined, undefined, {
                      x: contextMenu.canvasX,
                      y: contextMenu.canvasY,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-blue-600" />
                  AI 노드
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addPipeNode('output-text', undefined, undefined, {
                      x: contextMenu.canvasX,
                      y: contextMenu.canvasY,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-emerald-600" />
                  텍스트 출력 노드
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addPipeNode('output-image', undefined, undefined, {
                      x: contextMenu.canvasX,
                      y: contextMenu.canvasY,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-violet-50 flex items-center gap-2 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-violet-600" />
                  이미지 출력 노드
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
                {effectivePipelineNodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setContextMenu(null);
                      void handleRunAllAi();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 text-indigo-700 flex items-center gap-2 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    전체 AI 플로우 실행
                  </button>
                )}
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
                  11×11 방 에디터 열기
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
                            gridX: 10,
                            gridY: 5,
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

            {contextMenu.kind === 'pipe-node' && (
              <>
                {contextMenu.nodeType === 'ai' && (
                  <button
                    type="button"
                    onClick={() => {
                      const nid = contextMenu.nodeId;
                      setContextMenu(null);
                      void handleRunOnlyThis(nid);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-[#f6f8fa] flex items-center gap-2 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5 text-blue-600" />
                    이것만 실행
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const nid = contextMenu.nodeId;
                    setContextMenu(null);
                    void handleRunUpToHere(nid);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-blue-600" />
                  여기까지 실행
                </button>
                <button
                  type="button"
                  onClick={() => {
                    duplicatePipeNode(contextMenu.nodeId);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#f6f8fa] flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-[#57606a]" />
                  노드 복제
                </button>
                {contextMenu.nodeType === 'ai' && (
                  <button
                    type="button"
                    onClick={() => {
                      patchPipeNode(contextMenu.nodeId, {
                        cachedOutput: undefined,
                        cachedImageUrl: undefined,
                        cachedAt: undefined,
                        lastToolLogs: undefined,
                        runStatus: 'idle',
                        runError: undefined,
                        runStartedBy: undefined,
                        runStartedAt: undefined,
                      });
                      setContextMenu(null);
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-[#f6f8fa] flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#57606a]" />
                    캐시 비우기
                  </button>
                )}
                <div className="my-1 border-t border-[#e5e7eb]" />
                <button
                  type="button"
                  onClick={() => {
                    removePipeNode(contextMenu.nodeId);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  노드 삭제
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
                방 연결선 삭제
              </button>
            )}

            {contextMenu.kind === 'pipe-edge' && (
              <button
                type="button"
                onClick={() => {
                  removePipeEdge(contextMenu.edgeId);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                AI 연결선 삭제
              </button>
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

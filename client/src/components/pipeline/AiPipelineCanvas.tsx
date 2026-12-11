import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Database,
  FilePlus2,
  FileText,
  Globe,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Scan,
  SkipForward,
  Square,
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
  EntityType,
  PipelineEdge,
  PipelineNode,
  PipelineNodeType,
  PipelineRecord,
} from '../../types/workspace';
import { MentionEditor } from '../editor/MentionEditor';
import { ImageLightboxModal } from '../common/ImageLightboxModal';

const GRID_STEP = 24;

interface AiPipelineCanvasProps {
  pipelineId: string;
  pageContext: Record<string, unknown> | null;
  onInspect: (type: EntityType, id: string) => void;
  onOpenIdeaDoc: (docId: string, name: string) => void;
}

type PipelineContextMenu =
  | { kind: 'canvas'; canvasX: number; canvasY: number; screenX: number; screenY: number }
  | { kind: 'node'; nodeId: string; nodeType: PipelineNodeType; screenX: number; screenY: number }
  | { kind: 'edge'; edgeId: string; screenX: number; screenY: number };

interface WireDropMenuState {
  sourceNodeId: string;
  fromSide: 'in' | 'out';
  canvasX: number;
  canvasY: number;
  screenX: number;
  screenY: number;
}

export const AiPipelineCanvas: React.FC<AiPipelineCanvasProps> = ({
  pipelineId,
  pageContext,
  onInspect,
  onOpenIdeaDoc,
}) => {
  const {
    pipelines,
    items,
    attributes,
    actions,
    rooms,
    files,
    updatePipeline,
    upsertFile,
    updateIdeaDoc,
  } = useWorkspace();

  const pipeline: PipelineRecord = pipelines[pipelineId] || {
    id: pipelineId,
    nodes: [],
    edges: [],
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 48, y: 48 });
  const [zoom, setZoom] = useState(1);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;

  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [runningNodeIds, setRunningNodeIds] = useState<Record<string, boolean>>({});
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [copiedNodeId, setCopiedNodeId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [dbPickVal, setDbPickVal] = useState('');
  const [contextMenu, setContextMenu] = useState<PipelineContextMenu | null>(null);
  const [wireDropMenu, setWireDropMenu] = useState<WireDropMenuState | null>(null);
  const [editingTitleNodeId, setEditingTitleNodeId] = useState<string | null>(null);
  const [uploadingNodeId, setUploadingNodeId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const runCancelledRef = useRef(false);

  const [dragState, setDragState] = useState<
    | {
        kind: 'pan';
        isRightClick: boolean;
        startX: number;
        startY: number;
        origPanX: number;
        origPanY: number;
        rightTarget?: PipelineContextMenu;
      }
    | { kind: 'node'; nodeId: string; startX: number; startY: number; origX: number; origY: number }
    | {
        kind: 'wire';
        sourceNodeId: string;
        fromSide: 'in' | 'out';
        startX: number;
        startY: number;
        curX: number;
        curY: number;
      }
    | null
  >(null);

  const pipelineRef = useRef(pipeline);
  pipelineRef.current = pipeline;

  const snap = (v: number) => Math.round(v / GRID_STEP) * GRID_STEP;
  const isAnyRunning = Object.values(runningNodeIds).some(Boolean);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.mention-editor-content, textarea, select')) {
        return;
      }
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const curZoom = zoomRef.current;
      const curPan = panRef.current;
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const nextZoom = Math.min(1.8, Math.max(0.35, Number((curZoom * factor).toFixed(3))));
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
    if (!rect || pipeline.nodes.length === 0) {
      setZoom(1);
      setPan({ x: 48, y: 48 });
      return;
    }
    const minX = Math.min(...pipeline.nodes.map((n) => n.x));
    const minY = Math.min(...pipeline.nodes.map((n) => n.y));
    const maxX = Math.max(...pipeline.nodes.map((n) => n.x + (n.width || 300)));
    const maxY = Math.max(...pipeline.nodes.map((n) => n.y + 260));
    const padding = 56;
    const cw = Math.max(120, maxX - minX);
    const ch = Math.max(120, maxY - minY);
    const nextZoom = Math.min(
      1.2,
      Math.max(0.35, Math.min((rect.width - padding * 2) / cw, (rect.height - padding * 2) / ch))
    );
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: Math.round((rect.width - cw * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((rect.height - ch * nextZoom) / 2 - minY * nextZoom),
    });
  }, [pipeline.nodes]);

  const createNodeObject = (
    type: PipelineNodeType,
    x: number,
    y: number,
    initialTitle?: string,
    initialContent?: string
  ): PipelineNode => {
    const cur = pipelineRef.current;
    const defaults: Record<PipelineNodeType, { title: string; width: number }> = {
      text: { title: '텍스트 / DB 입력', width: 288 },
      image: { title: '참고 이미지 입력', width: 288 },
      ai: {
        title: `AI 프롬프트 ${cur.nodes.filter((n) => n.type === 'ai').length + 1}`,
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

  const addNode = (
    type: PipelineNodeType,
    initialTitle?: string,
    initialContent?: string,
    atPos?: { x: number; y: number }
  ) => {
    const cur = pipelineRef.current;
    const rect = containerRef.current?.getBoundingClientRect();
    const offset = (cur.nodes.length % 5) * 24;
    const cx = atPos
      ? atPos.x
      : rect
        ? (rect.width / 2 - pan.x) / zoom - 150 + offset
        : 120 + offset;
    const cy = atPos
      ? atPos.y
      : rect
        ? (rect.height / 2 - pan.y) / zoom - 100 + offset
        : 120 + offset;

    const node = createNodeObject(type, cx, cy, initialTitle, initialContent);
    updatePipeline({
      ...cur,
      nodes: [...cur.nodes, node],
    });
  };

  const addNodeFromWireDrop = (type: PipelineNodeType) => {
    if (!wireDropMenu) return;
    const cur = pipelineRef.current;
    const widthGuess = type === 'ai' ? 336 : type === 'text' || type === 'image' ? 288 : 312;
    const nx =
      wireDropMenu.fromSide === 'out'
        ? wireDropMenu.canvasX
        : wireDropMenu.canvasX - widthGuess;
    const ny = wireDropMenu.canvasY - 36;
    const newNode = createNodeObject(type, nx, ny);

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

    updatePipeline({
      ...cur,
      nodes: [...cur.nodes, newNode],
      edges: [...cur.edges, newEdge],
    });
    setWireDropMenu(null);
  };

  const duplicateNode = (nodeId: string) => {
    const cur = pipelineRef.current;
    const orig = cur.nodes.find((n) => n.id === nodeId);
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
    };
    updatePipeline({ ...cur, nodes: [...cur.nodes, copy] });
  };

  const handlePickDbEntity = (rawVal: string) => {
    if (!rawVal) return;
    const [type, id] = rawVal.split(':') as [EntityType, string];
    if (type === 'item') {
      const it = items.find((i) => i.id === id);
      if (it) {
        addNode(
          'text',
          `아이템: ${it.name}`,
          `[[item:${it.id}]]\n가치: ${it.value}\n설명: ${it.description || ''}`
        );
      }
    } else if (type === 'attr') {
      const at = attributes.find((a) => a.id === id);
      if (at) {
        addNode(
          'text',
          `속성: ${at.name}`,
          `[[attr:${at.id}]] (유형: ${at.type})\n설명: ${at.description || ''}`
        );
      }
    } else if (type === 'action') {
      const ac = actions.find((a) => a.id === id);
      if (ac) {
        addNode(
          'text',
          `행위: ${ac.name}`,
          `[[action:${ac.id}]] (${ac.category})\n설명: ${ac.description || ''}`
        );
      }
    } else if (type === 'room') {
      const rm = rooms.find((r) => r.id === id);
      if (rm) {
        addNode(
          'text',
          `방: ${rm.name}`,
          `[[room:${rm.id}]]\n배치 아이템 수: ${rm.itemIds.length}, 해법 수: ${rm.solutions?.length || 0}\n설명: ${rm.description || ''}`
        );
      }
    }
    setDbPickVal('');
  };

  const patchNode = (nodeId: string, patch: Partial<PipelineNode>) => {
    const cur = pipelineRef.current;
    updatePipeline({
      ...cur,
      nodes: cur.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
    });
  };

  const handleNodeImageUpload = async (nodeId: string, file: File) => {
    if (!file.type.startsWith('image/')) return;
    setUploadingNodeId(nodeId);
    try {
      const url = await uploadImageFile(file);
      patchNode(nodeId, { imageUrl: url });
    } catch (err) {
      setWarningMsg(err instanceof Error ? err.message : '이미지 업로드 실패');
    } finally {
      setUploadingNodeId(null);
    }
  };

  const removeNode = (nodeId: string) => {
    const cur = pipelineRef.current;
    updatePipeline({
      ...cur,
      nodes: cur.nodes.filter((n) => n.id !== nodeId),
      edges: cur.edges.filter((e) => e.sourceNodeId !== nodeId && e.targetNodeId !== nodeId),
    });
  };

  const removeEdge = (edgeId: string) => {
    const cur = pipelineRef.current;
    updatePipeline({
      ...cur,
      edges: cur.edges.filter((e) => e.id !== edgeId),
    });
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
  };

  const getPortPosition = (node: PipelineNode, side: 'in' | 'out') => {
    const w = node.width || 300;
    return {
      x: side === 'in' ? node.x : node.x + w,
      y: node.y + 44,
    };
  };

  const completeWireToPort = (targetNodeId: string, targetSide: 'in' | 'out') => {
    if (!dragState || dragState.kind !== 'wire') return;
    if (dragState.sourceNodeId === targetNodeId || dragState.fromSide === targetSide) {
      setDragState(null);
      return;
    }

    const sourceNodeId =
      dragState.fromSide === 'out' ? dragState.sourceNodeId : targetNodeId;
    const dstNodeId =
      dragState.fromSide === 'out' ? targetNodeId : dragState.sourceNodeId;

    const cur = pipelineRef.current;
    const exists = cur.edges.some(
      (e) => e.sourceNodeId === sourceNodeId && e.targetNodeId === dstNodeId
    );
    if (!exists) {
      updatePipeline({
        ...cur,
        edges: [
          ...cur.edges,
          {
            id: `pedge-${uuidv4().slice(0, 8)}`,
            sourceNodeId,
            targetNodeId: dstNodeId,
          },
        ],
      });
    }
    setDragState(null);
  };

  const handleStopExecution = () => {
    runCancelledRef.current = true;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunningNodeIds({});
    setWarningMsg('사용자에 의해 파이프라인 실행이 중단되었습니다.');
  };

  const executeSingleNodeWithState = async (
    node: PipelineNode,
    nodeStateMap: Map<string, PipelineNode>,
    edges: PipelineEdge[],
    signal: AbortSignal
  ): Promise<PipelineNode> => {
    const incoming = edges
      .filter((e) => e.targetNodeId === node.id)
      .map((e) => nodeStateMap.get(e.sourceNodeId))
      .filter((n): n is PipelineNode => Boolean(n));

    if (node.type === 'text') {
      const updated: PipelineNode = {
        ...node,
        cachedOutput: node.content,
        cachedAt: new Date().toISOString(),
      };
      nodeStateMap.set(node.id, updated);
      return updated;
    }

    if (node.type === 'image') {
      const imgSummary = [
        node.imageUrl ? `[참고 이미지 URL: ${node.imageUrl}]` : '',
        node.content ? `설명/메모: ${node.content}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const updated: PipelineNode = {
        ...node,
        cachedOutput: imgSummary,
        cachedImageUrl: node.imageUrl,
        cachedAt: new Date().toISOString(),
      };
      nodeStateMap.set(node.id, updated);
      return updated;
    }

    if (node.type === 'output-text' || node.type === 'output-image') {
      const texts = incoming
        .map((n) => {
          if (n.type === 'text') return n.content;
          if (n.type === 'image') {
            return [
              n.imageUrl ? `[참고 이미지 URL: ${n.imageUrl}]` : '',
              n.content || '',
            ]
              .filter(Boolean)
              .join('\n');
          }
          return n.cachedOutput || '';
        })
        .filter(Boolean);
      const imageUrl = incoming.map((n) => n.cachedImageUrl || n.imageUrl).find(Boolean);
      const updated: PipelineNode = {
        ...node,
        cachedOutput: texts.join('\n\n---\n\n'),
        cachedImageUrl: imageUrl,
        cachedAt: new Date().toISOString(),
      };
      nodeStateMap.set(node.id, updated);
      return updated;
    }

    const upstreamInputs = incoming.map((src) => ({
      label: src.title,
      content:
        src.type === 'text'
          ? src.content
          : src.type === 'image'
            ? [
                src.imageUrl ? `[참고 이미지 URL: ${src.imageUrl}]` : '',
                src.content ? `이미지 설명: ${src.content}` : '',
              ]
                .filter(Boolean)
                .join('\n')
            : [
                src.cachedOutput || '',
                src.cachedImageUrl ? `[이미지 URL: ${src.cachedImageUrl}]` : '',
              ]
                .filter(Boolean)
                .join('\n'),
    }));

    const downstreamNodes = edges
      .filter((e) => e.sourceNodeId === node.id)
      .map((e) => nodeStateMap.get(e.targetNodeId))
      .filter((n): n is PipelineNode => Boolean(n));

    const wantsImage = downstreamNodes.some((n) => n.type === 'output-image');

    const res = await runAiPipelineNodeApi(
      {
        prompt: node.content,
        upstreamInputs,
        pageContext,
        allowDbWrite: Boolean(node.allowDbWrite),
        allowWebSearch: Boolean(node.allowWebSearch),
        outputMode: wantsImage ? 'image' : 'text',
      },
      signal
    );

    const updated: PipelineNode = {
      ...node,
      cachedOutput: res.text,
      cachedImageUrl: res.imageUrl,
      cachedAt: new Date().toISOString(),
      lastToolLogs: res.toolLogs,
    };
    nodeStateMap.set(node.id, updated);

    for (const dst of downstreamNodes) {
      if (dst.type === 'output-text' || dst.type === 'output-image') {
        await executeSingleNodeWithState(dst, nodeStateMap, edges, signal);
      }
    }

    return updated;
  };

  const commitNodeStateMap = (nodeStateMap: Map<string, PipelineNode>) => {
    const cur = pipelineRef.current;
    updatePipeline({
      ...cur,
      nodes: cur.nodes.map((n) => nodeStateMap.get(n.id) || n),
    });
  };

  const handleRunOnlyThis = async (targetNodeId: string) => {
    setWarningMsg(null);
    const cur = pipelineRef.current;
    const nodeMap = new Map(cur.nodes.map((n) => [n.id, n]));
    const target = nodeMap.get(targetNodeId);
    if (!target) return;

    const missingCacheNames: string[] = [];
    const visited = new Set<string>();
    const checkAncestors = (id: string) => {
      for (const edge of cur.edges) {
        if (edge.targetNodeId === id && !visited.has(edge.sourceNodeId)) {
          visited.add(edge.sourceNodeId);
          const src = nodeMap.get(edge.sourceNodeId);
          if (src) {
            if (src.type === 'ai' && !src.cachedOutput) {
              missingCacheNames.push(src.title);
            } else if (src.type === 'text' && !src.content.trim()) {
              missingCacheNames.push(`${src.title}(비어있음)`);
            } else if (src.type === 'image' && !src.imageUrl && !src.content.trim()) {
              missingCacheNames.push(`${src.title}(이미지 없음)`);
            }
            checkAncestors(src.id);
          }
        }
      }
    };
    checkAncestors(targetNodeId);

    if (missingCacheNames.length > 0) {
      setWarningMsg(
        `이전 노드(${missingCacheNames.join(', ')})의 캐시된 결과가 없습니다. '여기까지 실행'을 눌러 전체 플로우를 먼저 실행해주세요.`
      );
      return;
    }

    runCancelledRef.current = false;
    const ac = new AbortController();
    abortRef.current = ac;
    setRunningNodeIds((prev) => ({ ...prev, [targetNodeId]: true }));
    try {
      await executeSingleNodeWithState(target, nodeMap, cur.edges, ac.signal);
      commitNodeStateMap(nodeMap);
    } catch (err) {
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      setWarningMsg(
        isAborted
          ? '사용자에 의해 실행이 중단되었습니다.'
          : err instanceof Error
            ? err.message
            : '노드 실행 중 오류가 발생했습니다.'
      );
    } finally {
      abortRef.current = null;
      setRunningNodeIds((prev) => ({ ...prev, [targetNodeId]: false }));
    }
  };

  const handleRunUpToHere = async (targetNodeId: string) => {
    setWarningMsg(null);
    const cur = pipelineRef.current;
    const nodeMap = new Map(cur.nodes.map((n) => [n.id, n]));
    if (!nodeMap.has(targetNodeId)) return;

    const order: string[] = [];
    const state = new Map<string, 'visiting' | 'visited'>();
    let hasCycle = false;

    const dfs = (id: string) => {
      const s = state.get(id);
      if (s === 'visited') return;
      if (s === 'visiting') {
        hasCycle = true;
        return;
      }
      state.set(id, 'visiting');
      for (const edge of cur.edges) {
        if (edge.targetNodeId === id) {
          dfs(edge.sourceNodeId);
        }
      }
      state.set(id, 'visited');
      order.push(id);
    };
    dfs(targetNodeId);

    if (hasCycle) {
      setWarningMsg('파이프라인에 순환 연결(Cycle)이 있어 실행할 수 없습니다.');
      return;
    }

    runCancelledRef.current = false;
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      for (const nid of order) {
        if (runCancelledRef.current || ac.signal.aborted) break;
        const node = nodeMap.get(nid);
        if (!node) continue;
        setRunningNodeIds((prev) => ({ ...prev, [nid]: true }));
        try {
          await executeSingleNodeWithState(node, nodeMap, cur.edges, ac.signal);
          commitNodeStateMap(nodeMap);
        } finally {
          setRunningNodeIds((prev) => ({ ...prev, [nid]: false }));
        }
      }
    } catch (err) {
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      setWarningMsg(
        isAborted
          ? '사용자에 의해 실행이 중단되었습니다.'
          : err instanceof Error
            ? err.message
            : '파이프라인 실행 중 오류가 발생했습니다.'
      );
    } finally {
      abortRef.current = null;
      setRunningNodeIds({});
    }
  };

  const handleRunAll = async () => {
    setWarningMsg(null);
    const cur = pipelineRef.current;
    const nodeMap = new Map(cur.nodes.map((n) => [n.id, n]));
    const order: string[] = [];
    const visited = new Set<string>();

    const dfs = (id: string) => {
      if (visited.has(id)) return;
      visited.add(id);
      for (const edge of cur.edges) {
        if (edge.targetNodeId === id) dfs(edge.sourceNodeId);
      }
      order.push(id);
    };
    for (const n of cur.nodes) dfs(n.id);

    runCancelledRef.current = false;
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      for (const nid of order) {
        if (runCancelledRef.current || ac.signal.aborted) break;
        const node = nodeMap.get(nid);
        if (!node) continue;
        setRunningNodeIds((prev) => ({ ...prev, [nid]: true }));
        try {
          await executeSingleNodeWithState(node, nodeMap, cur.edges, ac.signal);
          commitNodeStateMap(nodeMap);
        } finally {
          setRunningNodeIds((prev) => ({ ...prev, [nid]: false }));
        }
      }
    } catch (err) {
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      setWarningMsg(
        isAborted
          ? '사용자에 의해 실행이 중단되었습니다.'
          : err instanceof Error
            ? err.message
            : '전체 실행 중 오류가 발생했습니다.'
      );
    } finally {
      abortRef.current = null;
      setRunningNodeIds({});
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

  const startRightPan = (e: React.PointerEvent, rightTarget: PipelineContextMenu) => {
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

  const nodeMap = useMemo(
    () => new Map(pipeline.nodes.map((n) => [n.id, n])),
    [pipeline.nodes]
  );

  const minorStep = GRID_STEP * zoom;
  const majorStep = 240 * zoom;

  return (
    <div
      className="h-full flex flex-col bg-[#f8fafc] select-none"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Delete' && selectedEdgeId) {
          removeEdge(selectedEdgeId);
        }
        if (e.key === 'Escape') {
          setContextMenu(null);
          setWireDropMenu(null);
        }
      }}
    >
      {/* Toolbar */}
      <div className="px-4 py-2 bg-white border-b border-[#d0d7de] flex flex-wrap items-center justify-between gap-2 shrink-0 z-10">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => addNode('text')}
            className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 border border-[#d0d7de] text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-slate-600" />
            + 텍스트 노드
          </button>
          <button
            type="button"
            onClick={() => addNode('image')}
            className="px-2.5 py-1.5 bg-cyan-50 hover:bg-cyan-100 text-cyan-900 border border-cyan-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
            + 이미지 입력
          </button>
          <button
            type="button"
            onClick={() => addNode('ai')}
            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            + AI 노드
          </button>
          <button
            type="button"
            onClick={() => addNode('output-text')}
            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            + 텍스트 출력
          </button>
          <button
            type="button"
            onClick={() => addNode('output-image')}
            className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-xs font-medium rounded-lg flex items-center gap-1 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            + 이미지 출력
          </button>

          <select
            value={dbPickVal}
            onChange={(e) => handlePickDbEntity(e.target.value)}
            className="px-2 py-1.5 text-xs bg-white border border-[#d0d7de] rounded-lg max-w-[190px]"
          >
            <option value="">+ DB 요소 꺼내 배치...</option>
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
              실행 중단
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunAll}
              className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              전체 실행
            </button>
          )}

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
            핀 드래그→빈 곳에 놓아 노드 생성 · 휠클릭/우클릭 드래그: 이동 · 우클릭: 메뉴
          </span>
          <button
            type="button"
            onClick={fitView}
            className="px-2 py-1.5 rounded border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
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
            onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.1).toFixed(2))))}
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
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Warning Banner */}
      {warningMsg && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3 shrink-0 z-10">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{warningMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setWarningMsg(null)}
            className="p-0.5 rounded hover:bg-amber-200/60 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Grid Canvas */}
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
            setSelectedEdgeId(null);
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
        onPointerMove={(e) => {
          if (!dragState) return;
          if (dragState.kind === 'pan') {
            setPan({
              x: dragState.origPanX + (e.clientX - dragState.startX),
              y: dragState.origPanY + (e.clientY - dragState.startY),
            });
          } else if (dragState.kind === 'node') {
            const dx = (e.clientX - dragState.startX) / zoom;
            const dy = (e.clientY - dragState.startY) / zoom;
            patchNode(dragState.nodeId, {
              x: snap(dragState.origX + dx),
              y: snap(dragState.origY + dy),
            });
          } else if (dragState.kind === 'wire') {
            const pt = toCanvasCoords(e.clientX, e.clientY);
            setDragState({ ...dragState, curX: pt.x, curY: pt.y });
          }
        }}
        onPointerUp={(e) => {
          if (dragState?.kind === 'pan' && dragState.isRightClick && dragState.rightTarget) {
            const moved = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
            if (moved < 5) {
              setContextMenu(dragState.rightTarget);
            }
          } else if (dragState?.kind === 'wire') {
            const dist = Math.hypot(
              dragState.curX - dragState.startX,
              dragState.curY - dragState.startY
            );
            if (dist > 15) {
              const rect = containerRef.current?.getBoundingClientRect();
              const pt = toCanvasCoords(e.clientX, e.clientY);
              setWireDropMenu({
                sourceNodeId: dragState.sourceNodeId,
                fromSide: dragState.fromSide,
                canvasX: pt.x,
                canvasY: pt.y,
                screenX: rect ? e.clientX - rect.left : 100,
                screenY: rect ? e.clientY - rect.top : 100,
              });
            }
          }
          setDragState(null);
        }}
        style={{
          backgroundColor: '#f8fafc',
          backgroundImage: [
            `linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px)`,
            `linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)`,
            `linear-gradient(to right, rgba(148,163,184,0.10) 1px, transparent 1px)`,
            `linear-gradient(to bottom, rgba(148,163,184,0.10) 1px, transparent 1px)`,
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
          {/* SVG Wires */}
          <svg
            data-canvas-bg="true"
            className="overflow-visible absolute top-0 left-0 w-1 h-1 pointer-events-none"
          >
            {pipeline.edges.map((edge) => {
              const src = nodeMap.get(edge.sourceNodeId);
              const dst = nodeMap.get(edge.targetNodeId);
              if (!src || !dst) return null;
              const p1 = getPortPosition(src, 'out');
              const p2 = getPortPosition(dst, 'in');
              const dx = Math.max(60, Math.abs(p2.x - p1.x) * 0.45);
              const pathD = `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
              const selected = selectedEdgeId === edge.id;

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
                    d={pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    onPointerDown={onEdgePointerDown}
                  />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={selected ? '#dc2626' : '#3b82f6'}
                    strokeWidth={selected ? 3.5 : 2.5}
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

          {/* Empty state guide */}
          {pipeline.nodes.length === 0 && (
            <div className="absolute left-12 top-12 w-96 bg-white/90 border border-[#d0d7de] rounded-xl p-5 shadow-sm text-xs text-[#57606a] space-y-2 pointer-events-none">
              <p className="font-bold text-sm text-[#1f2328]">AI 파이프라인 캔버스</p>
              <p>1. 빈 캔버스를 우클릭하거나 상단에서 노드를 추가하세요.</p>
              <p>2. 노드의 포트를 끌어 빈 공간에 놓으면 연결할 새 노드를 바로 생성할 수 있습니다.</p>
              <p>3. <strong>여기까지 실행</strong> 또는 <strong>이것만 실행</strong>으로 결과를 확인하세요.</p>
            </div>
          )}

          {/* Pipeline Nodes */}
          {pipeline.nodes.map((node) => {
            const isRunning = !!runningNodeIds[node.id];
            const headerColors: Record<PipelineNodeType, string> = {
              text: 'bg-slate-50 border-slate-200 text-slate-800',
              image: 'bg-cyan-50 border-cyan-200 text-cyan-900',
              ai: 'bg-blue-50 border-blue-200 text-blue-900',
              'output-text': 'bg-emerald-50 border-emerald-200 text-emerald-900',
              'output-image': 'bg-purple-50 border-purple-200 text-purple-900',
            };

            return (
              <div
                key={node.id}
                style={{ left: node.x, top: node.y, width: node.width || 300 }}
                onPointerDown={(e) => {
                  if (e.button === 2) {
                    const rect = containerRef.current?.getBoundingClientRect();
                    startRightPan(e, {
                      kind: 'node',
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
                    kind: 'node',
                    nodeId: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: node.x,
                    origY: node.y,
                  });
                }}
                className={`absolute bg-white rounded-xl border shadow-md flex flex-col ${
                  isRunning ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-[#d0d7de]'
                }`}
              >
                {/* Header */}
                <div
                  onPointerDown={(e) => {
                    if (e.button !== 0 || (e.target as HTMLElement).closest('input, button')) return;
                    e.stopPropagation();
                    setDragState({
                      kind: 'node',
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
                    {node.type === 'image' && <ImagePlus className="w-3.5 h-3.5 text-cyan-600 shrink-0" />}
                    {node.type === 'ai' && <Bot className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                    {node.type === 'output-text' && (
                      <FilePlus2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    )}
                    {node.type === 'output-image' && (
                      <ImageIcon className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                    )}
                    {editingTitleNodeId === node.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={node.title}
                        onChange={(e) => patchNode(node.id, { title: e.target.value })}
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
                      onClick={() => removeNode(node.id)}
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
                      onChange={(content) => patchNode(node.id, { content })}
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
                              onClick={() => patchNode(node.id, { imageUrl: undefined })}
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
                                patchNode(node.id, {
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
                                patchNode(node.id, {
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
                        onChange={(e) => patchNode(node.id, { content: e.target.value })}
                        placeholder="이미지 설명/용도 메모 (선택)..."
                        className="w-full px-2 py-1 text-[11px] border border-[#d0d7de] rounded bg-white"
                      />
                    </div>
                  )}

                  {node.type === 'ai' && (
                    <>
                      <MentionEditor
                        value={node.content}
                        onChange={(content) => patchNode(node.id, { content })}
                        minHeight="84px"
                        compact
                        placeholder="AI 프롬프트 입력 (/ 로 대상 방·아이템·행위 지정 가능)..."
                        onSelectEntity={onInspect}
                      />

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            patchNode(node.id, { allowDbWrite: !node.allowDbWrite })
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
                            patchNode(node.id, { allowWebSearch: !node.allowWebSearch })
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
                        {isRunning ? (
                          <button
                            type="button"
                            onClick={handleStopExecution}
                            className="w-full px-2 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>실행 중... 클릭해 중단</span>
                            <Square className="w-2.5 h-2.5 fill-current" />
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isAnyRunning}
                              onClick={() => handleRunOnlyThis(node.id)}
                              className="flex-1 px-2 py-1.5 rounded-lg border border-[#d0d7de] bg-white hover:bg-[#f6f8fa] text-[11px] font-semibold text-[#1f2328] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                              title="이전 노드의 캐시된 결과로 이 노드만 실행"
                            >
                              <SkipForward className="w-3 h-3 text-blue-600" />
                              이것만 실행
                            </button>
                            <button
                              type="button"
                              disabled={isAnyRunning}
                              onClick={() => handleRunUpToHere(node.id)}
                              className="flex-1 px-2 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                              title="연결된 이전 노드부터 이 노드까지 전부 실행"
                            >
                              <Play className="w-3 h-3" />
                              여기까지 실행
                            </button>
                          </>
                        )}
                      </div>

                      {node.cachedOutput && (
                        <div className="p-2 rounded-lg bg-[#f8f9fa] border border-[#e5e7eb] space-y-1">
                          <div className="flex items-center justify-between text-[10px] text-[#656d76]">
                            <span className="font-semibold text-emerald-700">
                              캐시됨 ({node.cachedAt ? new Date(node.cachedAt).toLocaleTimeString() : ''})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                patchNode(node.id, {
                                  cachedOutput: undefined,
                                  cachedImageUrl: undefined,
                                  cachedAt: undefined,
                                  lastToolLogs: undefined,
                                })
                              }
                              className="hover:text-red-600 cursor-pointer"
                            >
                              캐시 비우기
                            </button>
                          </div>
                          <div className="text-[11px] text-[#1f2328] line-clamp-3 whitespace-pre-wrap">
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
                      <div className="min-h-[96px] max-h-60 overflow-y-auto p-2.5 rounded-lg bg-[#f9fafb] border border-[#e5e7eb] text-xs whitespace-pre-wrap text-[#1f2328]">
                        {node.cachedOutput || (
                          <span className="text-[#8c959f]">
                            연결된 AI 노드를 실행하면 텍스트 결과가 여기에 표시됩니다.
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isAnyRunning}
                          onClick={() => handleRunUpToHere(node.id)}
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
                          onClick={() => handleRunUpToHere(node.id)}
                          className="px-2 py-1 rounded bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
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
                      const pt = getPortPosition(node, 'in');
                      setDragState({
                        kind: 'wire',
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
                      completeWireToPort(node.id, 'in');
                    }}
                    className="absolute w-[18px] h-[18px] rounded-full bg-slate-600 border-2 border-white shadow hover:scale-125 hover:bg-blue-600 transition-transform cursor-crosshair flex items-center justify-center"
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
                      const pt = getPortPosition(node, 'out');
                      setDragState({
                        kind: 'wire',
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
                      completeWireToPort(node.id, 'out');
                    }}
                    className="absolute w-[18px] h-[18px] rounded-full bg-blue-600 border-2 border-white shadow hover:scale-125 hover:bg-indigo-600 transition-transform cursor-crosshair flex items-center justify-center"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  </div>
                )}
              </div>
            );
          })}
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
                  onClick={() => addNodeFromWireDrop('ai')}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-blue-600" />
                  AI 노드
                </button>
                <button
                  type="button"
                  onClick={() => addNodeFromWireDrop('output-text')}
                  className="w-full px-3 py-1.5 text-left hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-emerald-600" />
                  텍스트 출력 노드
                </button>
                <button
                  type="button"
                  onClick={() => addNodeFromWireDrop('output-image')}
                  className="w-full px-3 py-1.5 text-left hover:bg-purple-50 flex items-center gap-2 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-purple-600" />
                  이미지 출력 노드
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => addNodeFromWireDrop('text')}
                  className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  텍스트 / DB 입력 노드
                </button>
                <button
                  type="button"
                  onClick={() => addNodeFromWireDrop('image')}
                  className="w-full px-3 py-1.5 text-left hover:bg-cyan-50 flex items-center gap-2 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-cyan-600" />
                  참고 이미지 입력 노드
                </button>
                <button
                  type="button"
                  onClick={() => addNodeFromWireDrop('ai')}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 flex items-center gap-2 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-blue-600" />
                  AI 노드
                </button>
              </>
            )}
          </div>
        )}

        {/* Right-Click Context Menu */}
        {contextMenu && (
          <div
            style={{ left: contextMenu.screenX, top: contextMenu.screenY }}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute z-50 w-52 bg-white border border-[#d0d7de] rounded-xl shadow-2xl py-1.5 text-xs text-[#1f2328]"
          >
            {contextMenu.kind === 'canvas' && (
              <>
                <div className="px-3 py-1 text-[10px] font-bold text-[#656d76] border-b border-[#f0f2f4]">
                  여기에 노드 추가
                </div>
                <button
                  type="button"
                  onClick={() => {
                    addNode('text', undefined, undefined, {
                      x: contextMenu.canvasX,
                      y: contextMenu.canvasY,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  텍스트 노드
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addNode('image', undefined, undefined, {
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
                    addNode('ai', undefined, undefined, {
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
                    addNode('output-text', undefined, undefined, {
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
                    addNode('output-image', undefined, undefined, {
                      x: contextMenu.canvasX,
                      y: contextMenu.canvasY,
                    });
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-purple-50 flex items-center gap-2 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-purple-600" />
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
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    void handleRunAll();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-indigo-50 text-indigo-700 flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  전체 파이프라인 실행
                </button>
              </>
            )}

            {contextMenu.kind === 'node' && (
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
                    duplicateNode(contextMenu.nodeId);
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
                      patchNode(contextMenu.nodeId, {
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
                    캐시 비우기
                  </button>
                )}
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
                연결선 삭제
              </button>
            )}
          </div>
        )}
      </div>

      <ImageLightboxModal
        src={lightboxUrl}
        alt="파이프라인 이미지"
        onClose={() => setLightboxUrl(null)}
      />
    </div>
  );
};

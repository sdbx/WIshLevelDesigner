import { runAiAgent, type AiToolLog } from './aiService.js';
import { getLiveDoc } from './yjsServer.js';

export type PipelineContainerType = 'levelmap' | 'pipeline';
export type PipelineRunMode = 'only-this' | 'up-to-here' | 'all';

interface ServerPipelineNode {
  id: string;
  type: 'text' | 'image' | 'ai' | 'output-text' | 'output-image';
  title: string;
  x: number;
  y: number;
  width: number;
  content: string;
  imageUrl?: string;
  allowDbWrite?: boolean;
  allowWebSearch?: boolean;
  cachedOutput?: string;
  cachedImageUrl?: string;
  cachedAt?: string;
  lastToolLogs?: AiToolLog[];
  runStatus?: 'idle' | 'queued' | 'running' | 'error';
  runError?: string;
  runStartedBy?: string;
  runStartedAt?: string;
}

interface ServerPipelineEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
}

interface ServerLevelMapNode {
  id: string;
  roomId: string;
  x: number;
  y: number;
}

interface ServerLevelMapEdge {
  id: string;
  sourceNodeId: string;
  sourceDoorId: string;
  targetNodeId: string;
  targetDoorId: string;
}

interface ServerLevelMapRecord {
  id: string;
  nodes?: ServerLevelMapNode[];
  edges?: ServerLevelMapEdge[];
  annotations?: unknown[];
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
    lastToolLogs?: AiToolLog[];
  }>;
  pipelineNodes?: ServerPipelineNode[];
  pipelineEdges?: ServerPipelineEdge[];
}

interface ServerPipelineRecord {
  id: string;
  nodes?: ServerPipelineNode[];
  edges?: ServerPipelineEdge[];
}

interface ActiveRunEntry {
  abortController: AbortController;
  actorLabel: string;
  startedAt: string;
  order: string[];
}

const activeRuns = new Map<string, ActiveRunEntry>();

function makeRunKey(containerType: PipelineContainerType, containerId: string): string {
  return `${containerType}:${containerId}`;
}

function getEffectiveNodesAndEdges(
  containerType: PipelineContainerType,
  containerId: string
): { nodes: ServerPipelineNode[]; edges: ServerPipelineEdge[]; levelMap?: ServerLevelMapRecord } {
  const doc = getLiveDoc();
  if (containerType === 'levelmap') {
    const rec = doc.getMap('levelMaps').get(containerId) as ServerLevelMapRecord | undefined;
    if (!rec) {
      return { nodes: [], edges: [] };
    }
    const base = Array.isArray(rec.pipelineNodes) ? rec.pipelineNodes : [];
    const seenIds = new Set(base.map((n) => n.id));
    const legacy: ServerPipelineNode[] = (Array.isArray(rec.aiNodes) ? rec.aiNodes : [])
      .filter((a) => !seenIds.has(a.id))
      .map((a) => ({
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
      }));
    return {
      nodes: [...base, ...legacy],
      edges: Array.isArray(rec.pipelineEdges) ? rec.pipelineEdges : [],
      levelMap: rec,
    };
  }

  const rec = doc.getMap('pipelines').get(containerId) as ServerPipelineRecord | undefined;
  return {
    nodes: Array.isArray(rec?.nodes) ? rec.nodes : [],
    edges: Array.isArray(rec?.edges) ? rec.edges : [],
  };
}

function patchPipelineNodesInDoc(
  containerType: PipelineContainerType,
  containerId: string,
  updater: (nodes: ServerPipelineNode[], edges: ServerPipelineEdge[]) => {
    nodes: ServerPipelineNode[];
    edges?: ServerPipelineEdge[];
  }
): void {
  const doc = getLiveDoc();
  doc.transact(() => {
    if (containerType === 'levelmap') {
      const mapsMap = doc.getMap('levelMaps');
      const cur = mapsMap.get(containerId) as ServerLevelMapRecord | undefined;
      if (!cur) return;
      const base = Array.isArray(cur.pipelineNodes) ? cur.pipelineNodes : [];
      const seenIds = new Set(base.map((n) => n.id));
      const legacy: ServerPipelineNode[] = (Array.isArray(cur.aiNodes) ? cur.aiNodes : [])
        .filter((a) => !seenIds.has(a.id))
        .map((a) => ({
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
        }));
      const mergedNodes = [...base, ...legacy];
      const curEdges = Array.isArray(cur.pipelineEdges) ? cur.pipelineEdges : [];
      const next = updater(mergedNodes, curEdges);
      const nextRecord: ServerLevelMapRecord = {
        ...cur,
        pipelineNodes: next.nodes,
        pipelineEdges: next.edges ?? curEdges,
      };
      delete nextRecord.aiNodes;
      mapsMap.set(containerId, nextRecord);
    } else {
      const pipeMap = doc.getMap('pipelines');
      const cur = pipeMap.get(containerId) as ServerPipelineRecord | undefined;
      if (!cur) return;
      const curNodes = Array.isArray(cur.nodes) ? cur.nodes : [];
      const curEdges = Array.isArray(cur.edges) ? cur.edges : [];
      const next = updater(curNodes, curEdges);
      pipeMap.set(containerId, {
        ...cur,
        nodes: next.nodes,
        edges: next.edges ?? curEdges,
      });
    }
  }, 'ai-pipeline-runner');
}

export function clearStalePipelineRunStates(): void {
  const doc = getLiveDoc();
  doc.transact(() => {
    const levelMaps = doc.getMap('levelMaps');
    levelMaps.forEach((rawVal, mapId) => {
      const rec = rawVal as ServerLevelMapRecord;
      if (!Array.isArray(rec?.pipelineNodes)) return;
      const dirty = rec.pipelineNodes.some(
        (n) => n.runStatus === 'running' || n.runStatus === 'queued'
      );
      if (!dirty) return;
      levelMaps.set(mapId, {
        ...rec,
        pipelineNodes: rec.pipelineNodes.map((n) =>
          n.runStatus === 'running' || n.runStatus === 'queued'
            ? { ...n, runStatus: 'idle', runError: undefined }
            : n
        ),
      });
    });

    const pipelines = doc.getMap('pipelines');
    pipelines.forEach((rawVal, pipeId) => {
      const rec = rawVal as ServerPipelineRecord;
      if (!Array.isArray(rec?.nodes)) return;
      const dirty = rec.nodes.some(
        (n) => n.runStatus === 'running' || n.runStatus === 'queued'
      );
      if (!dirty) return;
      pipelines.set(pipeId, {
        ...rec,
        nodes: rec.nodes.map((n) =>
          n.runStatus === 'running' || n.runStatus === 'queued'
            ? { ...n, runStatus: 'idle', runError: undefined }
            : n
        ),
      });
    });
  }, 'ai-pipeline-startup-cleanup');
}

function serializeRoomNode(
  roomMapNode: ServerLevelMapNode,
  levelMap: ServerLevelMapRecord
): { label: string; content: string; imageUrl?: string } {
  const doc = getLiveDoc();
  const roomsMap = doc.getMap('rooms');
  const itemsMap = doc.getMap('items');
  const actionsMap = doc.getMap('actions');
  const levelNodes = Array.isArray(levelMap.nodes) ? levelMap.nodes : [];
  const levelEdges = Array.isArray(levelMap.edges) ? levelMap.edges : [];
  const levelNodeMap = new Map(levelNodes.map((n) => [n.id, n]));

  const room = roomsMap.get(roomMapNode.roomId) as
    | {
        id: string;
        name: string;
        description?: string;
        itemIds?: string[];
        solutions?: Array<{
          title: string;
          actionIds?: string[];
          itemIds?: string[];
          note?: string;
        }>;
        doors?: Array<{
          id: string;
          label: string;
          side: string;
          gridX: number;
          gridY: number;
        }>;
        images?: string[];
      }
    | undefined;

  if (!room) {
    return { label: `방 노드(${roomMapNode.id})`, content: '삭제된 방입니다.' };
  }

  const itemLines = (room.itemIds || []).map((iid) => {
    const it = itemsMap.get(iid) as
      | { id: string; name: string; value?: number; description?: string }
      | undefined;
    return it
      ? `- [[item:${it.id}]] ${it.name} (가치 ${it.value ?? 0}): ${it.description || ''}`
      : `- ${iid}`;
  });

  const solutionLines = (room.solutions || []).map((sol) => {
    const actNames = (sol.actionIds || [])
      .map((aid) => (actionsMap.get(aid) as { name?: string } | undefined)?.name || aid)
      .join(', ');
    const itNames = (sol.itemIds || [])
      .map((iid) => (itemsMap.get(iid) as { name?: string } | undefined)?.name || iid)
      .join(', ');
    return `- ${sol.title}: 행위=[${actNames || '없음'}], 아이템=[${itNames || '없음'}] ${sol.note || ''}`;
  });

  const doorLines = (room.doors || []).map((d) => {
    const linked = levelEdges
      .filter(
        (ed) =>
          (ed.sourceNodeId === roomMapNode.id && ed.sourceDoorId === d.id) ||
          (ed.targetNodeId === roomMapNode.id && ed.targetDoorId === d.id)
      )
      .map((ed) => {
        const otherId = ed.sourceNodeId === roomMapNode.id ? ed.targetNodeId : ed.sourceNodeId;
        const otherNode = levelNodeMap.get(otherId);
        const otherRoom = otherNode
          ? (roomsMap.get(otherNode.roomId) as { name?: string } | undefined)
          : undefined;
        return otherRoom?.name || otherId;
      });
    return `- ${d.label} (${d.side}, ${d.gridX},${d.gridY})${linked.length ? ` -> 연결: ${linked.join(', ')}` : ''}`;
  });

  const parts = [
    `방 이름: ${room.name} ([[room:${room.id}]])`,
    room.description ? `설명: ${room.description}` : '',
    itemLines.length ? `배치된 아이템:\n${itemLines.join('\n')}` : '배치된 아이템: 없음',
    solutionLines.length ? `해법:\n${solutionLines.join('\n')}` : '',
    doorLines.length ? `문 및 연결:\n${doorLines.join('\n')}` : '',
    room.images?.length ? `참고 이미지 URL:\n${room.images.join('\n')}` : '',
  ].filter(Boolean);

  return {
    label: `방: ${room.name}`,
    content: parts.join('\n\n'),
    imageUrl: room.images?.[0],
  };
}

function buildLevelContext(mapId: string, levelMap: ServerLevelMapRecord): Record<string, unknown> {
  const roomsMap = getLiveDoc().getMap('rooms');
  const levelNodes = Array.isArray(levelMap.nodes) ? levelMap.nodes : [];
  const levelEdges = Array.isArray(levelMap.edges) ? levelMap.edges : [];
  const levelNodeMap = new Map(levelNodes.map((n) => [n.id, n]));

  return {
    kind: 'levelmap',
    mapId,
    nodes: levelNodes.map((n) => {
      const r = roomsMap.get(n.roomId) as
        | { name?: string; itemIds?: unknown[]; doors?: unknown[] }
        | undefined;
      return {
        nodeId: n.id,
        roomId: n.roomId,
        roomName: r?.name || n.roomId,
        x: n.x,
        y: n.y,
        itemCount: r?.itemIds?.length || 0,
        doorCount: r?.doors?.length || 0,
      };
    }),
    edges: levelEdges.map((ed) => {
      const srcNode = levelNodeMap.get(ed.sourceNodeId);
      const dstNode = levelNodeMap.get(ed.targetNodeId);
      const srcRoom = srcNode
        ? (roomsMap.get(srcNode.roomId) as
            | { name?: string; doors?: Array<{ id: string; label: string }> }
            | undefined)
        : undefined;
      const dstRoom = dstNode
        ? (roomsMap.get(dstNode.roomId) as
            | { name?: string; doors?: Array<{ id: string; label: string }> }
            | undefined)
        : undefined;
      return {
        fromRoom: srcRoom?.name || ed.sourceNodeId,
        fromDoor: srcRoom?.doors?.find((d) => d.id === ed.sourceDoorId)?.label || ed.sourceDoorId,
        toRoom: dstRoom?.name || ed.targetNodeId,
        toDoor: dstRoom?.doors?.find((d) => d.id === ed.targetDoorId)?.label || ed.targetDoorId,
      };
    }),
  };
}

function applyOutputAggregation(
  targetNode: ServerPipelineNode,
  nodes: ServerPipelineNode[],
  edges: ServerPipelineEdge[],
  levelMap?: ServerLevelMapRecord
): Partial<ServerPipelineNode> {
  const pNodeMap = new Map(nodes.map((n) => [n.id, n]));
  const lNodeMap = new Map((levelMap?.nodes || []).map((n) => [n.id, n]));
  const incomingEdges = edges.filter((e) => e.targetNodeId === targetNode.id);

  const texts: string[] = [];
  let imageUrl: string | undefined;

  for (const e of incomingEdges) {
    const pSrc = pNodeMap.get(e.sourceNodeId);
    if (pSrc) {
      if (pSrc.type === 'text') {
        if (pSrc.content) texts.push(pSrc.content);
      } else if (pSrc.type === 'image') {
        const s = [
          pSrc.imageUrl ? `[참고 이미지 URL: ${pSrc.imageUrl}]` : '',
          pSrc.content || '',
        ]
          .filter(Boolean)
          .join('\n');
        if (s) texts.push(s);
        if (!imageUrl && (pSrc.cachedImageUrl || pSrc.imageUrl)) {
          imageUrl = pSrc.cachedImageUrl || pSrc.imageUrl;
        }
      } else {
        if (pSrc.cachedOutput) texts.push(pSrc.cachedOutput);
        if (!imageUrl && pSrc.cachedImageUrl) imageUrl = pSrc.cachedImageUrl;
      }
      continue;
    }

    const rSrc = lNodeMap.get(e.sourceNodeId);
    if (rSrc && levelMap) {
      const serialized = serializeRoomNode(rSrc, levelMap);
      texts.push(`### ${serialized.label}\n${serialized.content}`);
      if (!imageUrl && serialized.imageUrl) imageUrl = serialized.imageUrl;
    }
  }

  return {
    cachedOutput: texts.join('\n\n---\n\n'),
    cachedImageUrl: imageUrl,
    cachedAt: new Date().toISOString(),
    runStatus: 'idle',
    runError: undefined,
  };
}

export function startPipelineJob(params: {
  containerType: PipelineContainerType;
  containerId: string;
  mode: PipelineRunMode;
  targetNodeId?: string;
  actorLabel: string;
}): { runKey: string; order: string[] } {
  const { containerType, containerId, mode, targetNodeId, actorLabel } = params;
  const runKey = makeRunKey(containerType, containerId);

  if (activeRuns.has(runKey)) {
    throw new Error('이미 이 보드에서 AI 플로우가 실행 중입니다.');
  }

  const { nodes, edges, levelMap } = getEffectiveNodesAndEdges(containerType, containerId);
  if (nodes.length === 0) {
    throw new Error('실행할 AI 파이프라인 노드가 없습니다.');
  }

  const pipeNodeMap = new Map(nodes.map((n) => [n.id, n]));
  const roomNodeMap = new Map((levelMap?.nodes || []).map((n) => [n.id, n]));

  let order: string[] = [];

  if (mode === 'only-this') {
    if (!targetNodeId || !pipeNodeMap.has(targetNodeId)) {
      throw new Error('실행할 대상 노드를 찾을 수 없습니다.');
    }
    const missingCacheNames: string[] = [];
    const visited = new Set<string>();
    const checkAncestors = (id: string) => {
      for (const edge of edges) {
        if (edge.targetNodeId === id && !visited.has(edge.sourceNodeId)) {
          visited.add(edge.sourceNodeId);
          if (roomNodeMap.has(edge.sourceNodeId)) continue;
          const src = pipeNodeMap.get(edge.sourceNodeId);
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
      throw new Error(
        `이전 노드(${missingCacheNames.join(', ')})의 캐시된 결과가 없습니다. '여기까지 실행'을 눌러 전체 플로우를 먼저 실행해주세요.`
      );
    }
    order = [targetNodeId];
  } else if (mode === 'up-to-here') {
    if (!targetNodeId || !pipeNodeMap.has(targetNodeId)) {
      throw new Error('실행할 대상 노드를 찾을 수 없습니다.');
    }
    const state = new Map<string, 'visiting' | 'visited'>();
    let hasCycle = false;
    const dfs = (id: string) => {
      if (!pipeNodeMap.has(id)) return;
      const s = state.get(id);
      if (s === 'visited') return;
      if (s === 'visiting') {
        hasCycle = true;
        return;
      }
      state.set(id, 'visiting');
      for (const edge of edges) {
        if (edge.targetNodeId === id) dfs(edge.sourceNodeId);
      }
      state.set(id, 'visited');
      order.push(id);
    };
    dfs(targetNodeId);
    if (hasCycle) {
      throw new Error('AI 플로우에 순환 연결(Cycle)이 있어 실행할 수 없습니다.');
    }
  } else {
    const state = new Map<string, 'visiting' | 'visited'>();
    let hasCycle = false;
    const dfs = (id: string) => {
      if (!pipeNodeMap.has(id)) return;
      const s = state.get(id);
      if (s === 'visited') return;
      if (s === 'visiting') {
        hasCycle = true;
        return;
      }
      state.set(id, 'visiting');
      for (const edge of edges) {
        if (edge.targetNodeId === id) dfs(edge.sourceNodeId);
      }
      state.set(id, 'visited');
      order.push(id);
    };
    for (const n of nodes) dfs(n.id);
    if (hasCycle) {
      throw new Error('AI 플로우에 순환 연결(Cycle)이 있어 실행할 수 없습니다.');
    }
  }

  const now = new Date().toISOString();
  const orderSet = new Set(order);
  const ac = new AbortController();

  activeRuns.set(runKey, {
    abortController: ac,
    actorLabel,
    startedAt: now,
    order,
  });

  // Immediately broadcast queued status in Yjs so all users see it live
  patchPipelineNodesInDoc(containerType, containerId, (curNodes) => ({
    nodes: curNodes.map((n) =>
      orderSet.has(n.id)
        ? {
            ...n,
            runStatus: 'queued',
            runError: undefined,
            runStartedBy: actorLabel,
            runStartedAt: now,
          }
        : n
    ),
  }));

  void (async () => {
    try {
      for (const nid of order) {
        if (ac.signal.aborted) break;

        const latest = getEffectiveNodesAndEdges(containerType, containerId);
        const latestMap = new Map(latest.nodes.map((n) => [n.id, n]));
        const node = latestMap.get(nid);
        if (!node) continue;

        const stepStartedAt = new Date().toISOString();
        patchPipelineNodesInDoc(containerType, containerId, (curNodes) => ({
          nodes: curNodes.map((n) =>
            n.id === nid
              ? {
                  ...n,
                  runStatus: 'running',
                  runError: undefined,
                  runStartedBy: actorLabel,
                  runStartedAt: stepStartedAt,
                }
              : n
          ),
        }));

        try {
          if (node.type === 'text') {
            patchPipelineNodesInDoc(containerType, containerId, (curNodes) => ({
              nodes: curNodes.map((n) =>
                n.id === nid
                  ? {
                      ...n,
                      cachedOutput: n.content,
                      cachedAt: new Date().toISOString(),
                      runStatus: 'idle',
                      runError: undefined,
                    }
                  : n
              ),
            }));
            continue;
          }

          if (node.type === 'image') {
            const imgSummary = [
              node.imageUrl ? `[참고 이미지 URL: ${node.imageUrl}]` : '',
              node.content ? `설명/메모: ${node.content}` : '',
            ]
              .filter(Boolean)
              .join('\n');
            patchPipelineNodesInDoc(containerType, containerId, (curNodes) => ({
              nodes: curNodes.map((n) =>
                n.id === nid
                  ? {
                      ...n,
                      cachedOutput: imgSummary,
                      cachedImageUrl: n.imageUrl,
                      cachedAt: new Date().toISOString(),
                      runStatus: 'idle',
                      runError: undefined,
                    }
                  : n
              ),
            }));
            continue;
          }

          if (node.type === 'output-text' || node.type === 'output-image') {
            patchPipelineNodesInDoc(containerType, containerId, (curNodes, curEdges) => {
              const snap = getEffectiveNodesAndEdges(containerType, containerId);
              const target = curNodes.find((n) => n.id === nid);
              if (!target) return { nodes: curNodes };
              const patch = applyOutputAggregation(target, curNodes, curEdges, snap.levelMap);
              return {
                nodes: curNodes.map((n) => (n.id === nid ? { ...n, ...patch } : n)),
              };
            });
            continue;
          }

          // 'ai' node execution
          const curLevelNodeMap = new Map((latest.levelMap?.nodes || []).map((n) => [n.id, n]));
          const incomingEdges = latest.edges.filter((e) => e.targetNodeId === node.id);
          const upstreamInputs: Array<{ label: string; content: string }> = [];

          for (const e of incomingEdges) {
            const pSrc = latestMap.get(e.sourceNodeId);
            if (pSrc) {
              upstreamInputs.push({
                label: pSrc.title,
                content:
                  pSrc.type === 'text'
                    ? pSrc.content
                    : pSrc.type === 'image'
                      ? [
                          pSrc.imageUrl ? `[참고 이미지 URL: ${pSrc.imageUrl}]` : '',
                          pSrc.content ? `이미지 설명: ${pSrc.content}` : '',
                        ]
                          .filter(Boolean)
                          .join('\n')
                      : [
                          pSrc.cachedOutput || '',
                          pSrc.cachedImageUrl ? `[이미지 URL: ${pSrc.cachedImageUrl}]` : '',
                        ]
                          .filter(Boolean)
                          .join('\n'),
              });
              continue;
            }
            const rSrc = curLevelNodeMap.get(e.sourceNodeId);
            if (rSrc && latest.levelMap) {
              const serialized = serializeRoomNode(rSrc, latest.levelMap);
              upstreamInputs.push({
                label: serialized.label,
                content: serialized.content,
              });
            }
          }

          const downstreamOutputIds = new Set(
            latest.edges
              .filter((e) => e.sourceNodeId === node.id)
              .map((e) => latestMap.get(e.targetNodeId))
              .filter(
                (dst): dst is ServerPipelineNode =>
                  Boolean(dst && (dst.type === 'output-text' || dst.type === 'output-image'))
              )
              .map((dst) => dst.id)
          );

          const wantsImage = Array.from(downstreamOutputIds).some(
            (id) => latestMap.get(id)?.type === 'output-image'
          );

          const res = await runAiAgent({
            prompt: node.content.trim() || '전달된 입력 내용을 정리해 출력하세요.',
            inputs: upstreamInputs,
            pageContext:
              containerType === 'levelmap' && latest.levelMap
                ? buildLevelContext(containerId, latest.levelMap)
                : null,
            allowDbWrite: Boolean(node.allowDbWrite),
            allowWebSearch: Boolean(node.allowWebSearch),
            outputMode: wantsImage ? 'image' : 'text',
            actorLabel,
            sourceTag: 'ai-pipeline',
            signal: ac.signal,
          });

          const completedAt = new Date().toISOString();
          patchPipelineNodesInDoc(containerType, containerId, (curNodes, curEdges) => {
            const snap = getEffectiveNodesAndEdges(containerType, containerId);
            let nextNodes = curNodes.map((n) =>
              n.id === nid
                ? {
                    ...n,
                    cachedOutput: res.text,
                    cachedImageUrl: res.imageUrl,
                    cachedAt: completedAt,
                    lastToolLogs: res.toolLogs,
                    runStatus: 'idle' as const,
                    runError: undefined,
                  }
                : n
            );

            // Propagate result immediately to direct output nodes (even in 'only-this' mode)
            if (downstreamOutputIds.size > 0) {
              nextNodes = nextNodes.map((n) => {
                if (!downstreamOutputIds.has(n.id)) return n;
                const patch = applyOutputAggregation(n, nextNodes, curEdges, snap.levelMap);
                return { ...n, ...patch };
              });
            }
            return { nodes: nextNodes };
          });
        } catch (err) {
          const aborted =
            ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
          const errMsg = aborted
            ? undefined
            : err instanceof Error
              ? err.message
              : '노드 실행 중 오류가 발생했습니다.';
          patchPipelineNodesInDoc(containerType, containerId, (curNodes) => ({
            nodes: curNodes.map((n) => {
              if (n.id === nid) {
                return {
                  ...n,
                  runStatus: aborted ? 'idle' : 'error',
                  runError: errMsg,
                };
              }
              if (orderSet.has(n.id) && (n.runStatus === 'queued' || n.runStatus === 'running')) {
                return { ...n, runStatus: 'idle' };
              }
              return n;
            }),
          }));
          break;
        }
      }
    } finally {
      activeRuns.delete(runKey);
      patchPipelineNodesInDoc(containerType, containerId, (curNodes) => ({
        nodes: curNodes.map((n) =>
          orderSet.has(n.id) && (n.runStatus === 'running' || n.runStatus === 'queued')
            ? { ...n, runStatus: 'idle' }
            : n
        ),
      }));
    }
  })();

  return { runKey, order };
}

export function stopPipelineJob(
  containerType: PipelineContainerType,
  containerId: string
): { stopped: boolean } {
  const runKey = makeRunKey(containerType, containerId);
  const entry = activeRuns.get(runKey);
  if (entry) {
    entry.abortController.abort();
    activeRuns.delete(runKey);
  }

  patchPipelineNodesInDoc(containerType, containerId, (curNodes) => ({
    nodes: curNodes.map((n) =>
      n.runStatus === 'running' || n.runStatus === 'queued'
        ? { ...n, runStatus: 'idle', runError: undefined }
        : n
    ),
  }));

  return { stopped: Boolean(entry) };
}

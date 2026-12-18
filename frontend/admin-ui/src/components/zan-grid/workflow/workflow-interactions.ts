import type {
  AlignmentGuide,
  WorkflowClipboardFragment,
  WorkflowEdge,
  WorkflowGroup,
  WorkflowNode,
  WorkflowNodeTemplate,
  WorkflowPortDataType,
  WorkflowViewport,
  ZanWorkflowGraph
} from './workflow-types';
import {
  DEFAULT_NODE_WIDTH,
  addEdgeSafe,
  canConnectPortTypes,
  estimateNodeHeight,
  findPort,
  getPortAnchor,
  screenToWorld,
  snapCoord
} from './workflow-engine';

export const LOD_OVERVIEW_ZOOM = 0.45;

export function isLodOverview(zoom: number): boolean {
  return zoom < LOD_OVERVIEW_ZOOM;
}

/** 视口虚拟化裁剪：判断节点是否与可见世界坐标区域（含 margin 缓冲带）相交。 */
export function isNodeInViewport(
  node: WorkflowNode,
  viewport: WorkflowViewport,
  viewW: number,
  viewH: number,
  margin = 180
): boolean {
  if (viewW <= 0 || viewH <= 0) return true;
  const tl = screenToWorld(-margin, -margin, viewport);
  const br = screenToWorld(viewW + margin, viewH + margin, viewport);
  const nw = node.w || DEFAULT_NODE_WIDTH;
  const nh = estimateNodeHeight(node);
  return node.x + nw >= tl.x && node.x <= br.x && node.y + nh >= tl.y && node.y <= br.y;
}

/** 视口边裁剪：判断连线包围盒是否与可见世界区域相交。 */
export function isEdgeInViewport(
  src: WorkflowNode,
  dst: WorkflowNode,
  viewport: WorkflowViewport,
  viewW: number,
  viewH: number,
  margin = 220
): boolean {
  if (viewW <= 0 || viewH <= 0) return true;
  const tl = screenToWorld(-margin, -margin, viewport);
  const br = screenToWorld(viewW + margin, viewH + margin, viewport);
  const minX = Math.min(src.x, dst.x) - 120;
  const maxX = Math.max(src.x + (src.w || DEFAULT_NODE_WIDTH), dst.x + (dst.w || DEFAULT_NODE_WIDTH)) + 120;
  const minY = Math.min(src.y, dst.y) - 40;
  const maxY = Math.max(src.y + estimateNodeHeight(src), dst.y + estimateNodeHeight(dst)) + 40;
  return maxX >= tl.x && minX <= br.x && maxY >= tl.y && minY <= br.y;
}

/** Figma 级智能对齐吸附：计算拖动节点与邻近节点左/中/右、顶/中/底的对齐参考线。 */
export function computeSmartSnap(
  movingNode: WorkflowNode,
  rawX: number,
  rawY: number,
  allNodes: WorkflowNode[],
  excludeIds: Set<string>,
  threshold = 7
): { x: number; y: number; guides: AlignmentGuide[]; snappedX: boolean; snappedY: boolean } {
  const mw = movingNode.w || DEFAULT_NODE_WIDTH;
  const mh = estimateNodeHeight(movingNode);
  let bestDx = threshold + 1;
  let bestDy = threshold + 1;
  let x = rawX;
  let y = rawY;
  let guideX: AlignmentGuide | null = null;
  let guideY: AlignmentGuide | null = null;

  const mXs = [rawX, rawX + mw / 2, rawX + mw];
  const mYs = [rawY, rawY + mh / 2, rawY + mh];

  for (const other of allNodes) {
    if (excludeIds.has(other.id)) continue;
    const ow = other.w || DEFAULT_NODE_WIDTH;
    const oh = estimateNodeHeight(other);
    const oXs = [other.x, other.x + ow / 2, other.x + ow];
    const oYs = [other.y, other.y + oh / 2, other.y + oh];

    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        const diff = oXs[j] - mXs[i];
        const abs = Math.abs(diff);
        if (abs <= threshold && abs < bestDx) {
          bestDx = abs;
          x = rawX + diff;
          guideX = {
            axis: 'x',
            coord: oXs[j],
            from: Math.min(rawY, other.y) - 24,
            to: Math.max(rawY + mh, other.y + oh) + 24
          };
        }
      }
    }

    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        const diff = oYs[j] - mYs[i];
        const abs = Math.abs(diff);
        if (abs <= threshold && abs < bestDy) {
          bestDy = abs;
          y = rawY + diff;
          guideY = {
            axis: 'y',
            coord: oYs[j],
            from: Math.min(rawX, other.x) - 24,
            to: Math.max(rawX + mw, other.x + ow) + 24
          };
        }
      }
    }
  }

  const guides: AlignmentGuide[] = [];
  if (guideX) guides.push(guideX);
  if (guideY) guides.push(guideY);
  return { x, y, guides, snappedX: Boolean(guideX), snappedY: Boolean(guideY) };
}

/** 2D 线段相交判定（Alt 划断连线手势核心）。 */
export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (ry - py) * (qx - px) - (qy - py) * (rx - px);
  const d1 = ccw(ax, ay, bx, by, cx, cy);
  const d2 = ccw(ax, ay, bx, by, dx, dy);
  const d3 = ccw(cx, cy, dx, dy, ax, ay);
  const d4 = ccw(cx, cy, dx, dy, bx, by);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

/** 采样三次贝塞尔曲线为折线段，判断是否被“剪刀划断线段”穿过。 */
export function findEdgesCrossedByLine(
  graph: ZanWorkflowGraph,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string[] {
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const hitIds: string[] = [];

  for (const e of graph.edges) {
    const src = byId.get(e.fromNode);
    const dst = byId.get(e.toNode);
    if (!src || !dst) continue;
    const p0 = getPortAnchor(src, 'out', e.fromPort);
    const p3 = getPortAnchor(dst, 'in', e.toPort);
    const dx = p3.x - p0.x;
    const offset =
      dx >= 0
        ? Math.max(48, Math.min(220, Math.abs(dx) * 0.48))
        : Math.max(84, Math.min(260, Math.abs(dx) * 0.45 + Math.abs(p3.y - p0.y) * 0.25));
    const cx1 = p0.x + offset;
    const cx2 = p3.x - offset;

    let prevX = p0.x;
    let prevY = p0.y;
    const steps = 16;
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const it = 1 - t;
      const curX = it * it * it * p0.x + 3 * it * it * t * cx1 + 3 * it * t * t * cx2 + t * t * t * p3.x;
      const curY = it * it * it * p0.y + 3 * it * it * t * p0.y + 3 * it * t * t * p3.y + t * t * t * p3.y;
      if (segmentsIntersect(x1, y1, x2, y2, prevX, prevY, curX, curY)) {
        hitIds.push(e.id);
        break;
      }
      prevX = curX;
      prevY = curY;
    }
  }
  return hitIds;
}

/** 查找距离拖动中节点中心最近、且输入/输出端口兼容的可“插队”连线。 */
export function findSpliceableEdgeForNode(
  graph: ZanWorkflowGraph,
  node: WorkflowNode,
  maxDist = 34
): WorkflowEdge | null {
  if (node.inputs.length === 0 || node.outputs.length === 0) return null;
  const nw = node.w || DEFAULT_NODE_WIDTH;
  const nh = estimateNodeHeight(node);
  const cx = node.x + nw / 2;
  const cy = node.y + nh / 2;
  const byId = new Map(graph.nodes.map(n => [n.id, n]));

  let bestEdge: WorkflowEdge | null = null;
  let bestD2 = maxDist * maxDist;

  for (const e of graph.edges) {
    if (e.fromNode === node.id || e.toNode === node.id) continue;
    const src = byId.get(e.fromNode);
    const dst = byId.get(e.toNode);
    if (!src || !dst) continue;
    const srcPort = findPort(src, 'out', e.fromPort);
    const dstPort = findPort(dst, 'in', e.toPort);
    if (!srcPort || !dstPort) continue;
    const compatIn = node.inputs.find(p => canConnectPortTypes(srcPort.dataType, p.dataType));
    const compatOut = node.outputs.find(p => canConnectPortTypes(p.dataType, dstPort.dataType));
    if (!compatIn || !compatOut) continue;

    const p0 = getPortAnchor(src, 'out', e.fromPort);
    const p3 = getPortAnchor(dst, 'in', e.toPort);
    const offset = Math.max(48, Math.min(220, Math.abs(p3.x - p0.x) * 0.48));
    const cx1 = p0.x + offset;
    const cx2 = p3.x - offset;
    for (let s = 1; s < 16; s += 1) {
      const t = s / 16;
      const it = 1 - t;
      const bx = it * it * it * p0.x + 3 * it * it * t * cx1 + 3 * it * t * t * cx2 + t * t * t * p3.x;
      const by = it * it * it * p0.y + 3 * it * it * t * p0.y + 3 * it * t * t * p3.y + t * t * t * p3.y;
      const d2 = (bx - cx) * (bx - cx) + (by - cy) * (by - cy);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestEdge = e;
      }
    }
  }
  return bestEdge;
}

/** 节点插队：把 nodeId 串入已有连线 edgeId，变为 A -> node -> B。 */
export function spliceNodeIntoEdge(
  graph: ZanWorkflowGraph,
  nodeId: string,
  edgeId: string
): { ok: boolean; edges: WorkflowEdge[] } {
  const edge = graph.edges.find(e => e.id === edgeId);
  const node = graph.nodes.find(n => n.id === nodeId);
  const src = edge ? graph.nodes.find(n => n.id === edge.fromNode) : undefined;
  const dst = edge ? graph.nodes.find(n => n.id === edge.toNode) : undefined;
  if (!edge || !node || !src || !dst) return { ok: false, edges: graph.edges };

  const srcPort = findPort(src, 'out', edge.fromPort);
  const dstPort = findPort(dst, 'in', edge.toPort);
  const compatIn = srcPort ? node.inputs.find(p => canConnectPortTypes(srcPort.dataType, p.dataType)) : undefined;
  const compatOut = dstPort ? node.outputs.find(p => canConnectPortTypes(p.dataType, dstPort.dataType)) : undefined;
  if (!compatIn || !compatOut) return { ok: false, edges: graph.edges };

  const withoutOld: ZanWorkflowGraph = {
    ...graph,
    edges: graph.edges.filter(e => e.id !== edgeId)
  };
  const r1 = addEdgeSafe(withoutOld, {
    fromNode: edge.fromNode,
    fromPort: edge.fromPort,
    toNode: node.id,
    toPort: compatIn.id,
    label: edge.label
  });
  if (!r1.ok) return { ok: false, edges: graph.edges };
  const r2 = addEdgeSafe(
    { ...withoutOld, edges: r1.edges },
    {
      fromNode: node.id,
      fromPort: compatOut.id,
      toNode: edge.toNode,
      toPort: edge.toPort
    }
  );
  if (!r2.ok) return { ok: false, edges: graph.edges };
  return { ok: true, edges: r2.edges };
}

/** 缝合删除（Shift+Delete）：删除选中节点并自动把兼容的上下游重新缝合连接。 */
export function deleteNodesWithStitch(
  graph: ZanWorkflowGraph,
  removedIds: Set<string>
): { nodes: WorkflowNode[]; edges: WorkflowEdge[]; stitchedCount: number } {
  if (removedIds.size === 0) {
    return { nodes: graph.nodes, edges: graph.edges, stitchedCount: 0 };
  }
  const incoming = graph.edges.filter(e => !removedIds.has(e.fromNode) && removedIds.has(e.toNode));
  const outgoing = graph.edges.filter(e => removedIds.has(e.fromNode) && !removedIds.has(e.toNode));
  const remainingNodes = graph.nodes.filter(n => !removedIds.has(n.id));
  let curEdges = graph.edges.filter(e => !removedIds.has(e.fromNode) && !removedIds.has(e.toNode));
  let stitchedCount = 0;

  for (const inE of incoming) {
    for (const outE of outgoing) {
      if (inE.toNode !== outE.fromNode) continue;
      const res = addEdgeSafe(
        { ...graph, nodes: remainingNodes, edges: curEdges },
        {
          fromNode: inE.fromNode,
          fromPort: inE.fromPort,
          toNode: outE.toNode,
          toPort: outE.toPort
        }
      );
      if (res.ok) {
        curEdges = res.edges;
        stitchedCount += 1;
      }
    }
  }
  return { nodes: remainingNodes, edges: curEdges, stitchedCount };
}

/** 拖线落空快捷加节点：只过滤拥有与源端口类型兼容输入口的模板。 */
export function filterCompatibleTemplates(
  catalog: WorkflowNodeTemplate[],
  fromDataType: WorkflowPortDataType | string,
  keyword = ''
): Array<{ template: WorkflowNodeTemplate; targetPortId: string }> {
  const kw = keyword.trim().toLowerCase();
  const out: Array<{ template: WorkflowNodeTemplate; targetPortId: string }> = [];
  for (const tpl of catalog) {
    const compat = tpl.inputs.find(p => canConnectPortTypes(fromDataType, p.dataType));
    if (!compat) continue;
    if (
      kw &&
      !tpl.title.toLowerCase().includes(kw) &&
      !tpl.subtitle.toLowerCase().includes(kw) &&
      !tpl.type.toLowerCase().includes(kw)
    ) {
      continue;
    }
    out.push({ template: tpl, targetPortId: compat.id });
  }
  return out;
}

/** 提取选中节点及其内部连线为跨端剪贴板片段（可粘贴到 AdminUI 或桌面 Zan.Gui.Workflow）。 */
export function extractClipboardFragment(
  graph: ZanWorkflowGraph,
  selectedIds: Set<string>
): WorkflowClipboardFragment | null {
  if (selectedIds.size === 0) return null;
  const nodes = graph.nodes.filter(n => selectedIds.has(n.id)).map(n => JSON.parse(JSON.stringify(n)) as WorkflowNode);
  if (nodes.length === 0) return null;
  const edges = graph.edges
    .filter(e => selectedIds.has(e.fromNode) && selectedIds.has(e.toNode))
    .map(e => JSON.parse(JSON.stringify(e)) as WorkflowEdge);
  return { kind: 'zan-workflow-fragment', version: 1, nodes, edges };
}

/** 解析并粘贴跨端剪贴板片段，自动重映射 ID 并按偏移量落位。 */
export function pasteClipboardFragment(
  rawText: string,
  offsetX = 40,
  offsetY = 40,
  snap = true
): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } | null {
  try {
    const parsed = JSON.parse(rawText) as Partial<WorkflowClipboardFragment & ZanWorkflowGraph>;
    if (!parsed || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) return null;
    const idMap = new Map<string, string>();
    const stamp = Date.now().toString(36);
    const nodes: WorkflowNode[] = parsed.nodes.map((raw: any, idx) => {
      const oldId = String(raw.id || `old_${idx}`);
      const newId = `n_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
      idMap.set(oldId, newId);
      const copy = JSON.parse(JSON.stringify(raw)) as WorkflowNode;
      copy.id = newId;
      copy.type = String(raw.type || raw.kind || 'generic');
      copy.w = Number(raw.w ?? raw.width) || DEFAULT_NODE_WIDTH;
      copy.x = snapCoord((Number(raw.x) || 0) + offsetX, snap);
      copy.y = snapCoord((Number(raw.y) || 0) + offsetY, snap);
      copy.status = 'idle';
      copy.progress = 0;
      return copy;
    });
    const edges: WorkflowEdge[] = Array.isArray(parsed.edges)
      ? parsed.edges
          .filter(e => idMap.has(String(e.fromNode)) && idMap.has(String(e.toNode)))
          .map((e, idx) => ({
            id: `e_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
            fromNode: idMap.get(String(e.fromNode))!,
            fromPort: String(e.fromPort),
            toNode: idMap.get(String(e.toNode))!,
            toPort: String(e.toPort),
            label: e.label ? String(e.label) : '',
            animated: false
          }))
      : [];
    return { nodes, edges };
  } catch {
    return null;
  }
}

/** 一键将选中的节点编组为泳道分组（Ctrl+G）。 */
export function groupSelectedNodes(
  graph: ZanWorkflowGraph,
  selectedIds: Set<string>,
  title?: string
): WorkflowGroup | null {
  const targets = graph.nodes.filter(n => selectedIds.has(n.id));
  if (targets.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const n of targets) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + (n.w || DEFAULT_NODE_WIDTH));
    maxY = Math.max(maxY, n.y + estimateNodeHeight(n));
  }
  const padX = 28;
  const padTop = 44;
  const padBottom = 24;
  return {
    id: `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    title: title || `分组 ${graph.groups.length + 1}`,
    x: snapCoord(minX - padX, true),
    y: snapCoord(minY - padTop, true),
    w: snapCoord(maxX - minX + padX * 2, true),
    h: snapCoord(maxY - minY + padTop + padBottom, true),
    color: '',
    collapsed: false
  };
}

/** 计算节点确定性缓存签名（上游输出签名 + 自身类型/参数），供增量断点续跑跳过未变化节点。 */
export function computeNodeCacheKey(
  node: WorkflowNode,
  upstreamKeys: Record<string, string>
): string {
  const sortedParams = Object.keys(node.params || {})
    .sort()
    .map(k => `${k}=${JSON.stringify(node.params[k])}`)
    .join('&');
  const sortedUp = Object.keys(upstreamKeys)
    .sort()
    .map(k => `${k}:${upstreamKeys[k]}`)
    .join('|');
  const raw = `${node.type}|${sortedParams}|${sortedUp}`;
  // FNV-1a 32-bit hash (deterministic, zero deps)
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** 计算折叠分组的子图折叠视图：隐藏组内节点，并把跨组连线临时收束到折叠分组胶囊两侧。 */
export function computeCollapsedGroupView(graph: ZanWorkflowGraph): {
  hiddenNodeIds: Set<string>;
  nodeToCollapsedGroup: Map<string, WorkflowGroup>;
} {
  const hiddenNodeIds = new Set<string>();
  const nodeToCollapsedGroup = new Map<string, WorkflowGroup>();
  const collapsedGroups = graph.groups.filter(g => g.collapsed);
  if (collapsedGroups.length === 0) {
    return { hiddenNodeIds, nodeToCollapsedGroup };
  }
  for (const n of graph.nodes) {
    const cx = n.x + (n.w || DEFAULT_NODE_WIDTH) / 2;
    const cy = n.y + estimateNodeHeight(n) / 2;
    for (const g of collapsedGroups) {
      if (cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h) {
        hiddenNodeIds.add(n.id);
        nodeToCollapsedGroup.set(n.id, g);
        break;
      }
    }
  }
  return { hiddenNodeIds, nodeToCollapsedGroup };
}

export interface WorkflowSseEvent {
  event: string;
  nodeId: string;
  status: 'idle' | 'running' | 'done' | 'error';
  progress: number;
  durationMs: number;
  cacheHit: boolean;
  preview: string;
  error: string;
}

/** 增量解析标准 SSE 帧（兼容 Zan.Workflow.WorkflowRunEvent.ToSseFrame() 输出）。 */
export function parseSseChunk(buffer: string): { events: WorkflowSseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: WorkflowSseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) continue;
    try {
      const payload = JSON.parse(dataLines.join('\n')) as Record<string, any>;
      events.push({
        event: String(payload.event || eventName),
        nodeId: String(payload.nodeId || ''),
        status: (payload.status || 'idle') as WorkflowSseEvent['status'],
        progress: Number(payload.progress) || 0,
        durationMs: Number(payload.durationMs) || 0,
        cacheHit: Boolean(payload.cacheHit),
        preview: String(payload.preview || ''),
        error: String(payload.error || '')
      });
    } catch {
      // Ignore malformed SSE data lines
    }
  }
  return { events, rest };
}

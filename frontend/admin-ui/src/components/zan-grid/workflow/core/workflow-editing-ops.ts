import type {
  WorkflowClipboardFragment,
  WorkflowEdge,
  WorkflowGroup,
  WorkflowNode,
  WorkflowNodeTemplate,
  WorkflowPortDataType,
  ZanWorkflowGraph
} from './workflow-types';
import {
  DEFAULT_NODE_WIDTH,
  addEdgeSafe,
  canConnectPortTypes,
  estimateNodeHeight,
  findPort,
  getPortAnchor,
  snapCoord
} from './workflow-engine';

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

/** 采样三次贝塞尔连线折点（统一前向与回环连线控制点公式）。 */
export function sampleCubicEdgePoints(
  p0: { x: number; y: number },
  p3: { x: number; y: number },
  steps = 16
): Array<{ x: number; y: number }> {
  const dx = p3.x - p0.x;
  const offset =
    dx >= 0
      ? Math.max(48, Math.min(220, Math.abs(dx) * 0.48))
      : Math.max(84, Math.min(260, Math.abs(dx) * 0.45 + Math.abs(p3.y - p0.y) * 0.25));
  const cx1 = p0.x + offset;
  const cx2 = p3.x - offset;
  const pts: Array<{ x: number; y: number }> = [{ x: p0.x, y: p0.y }];
  for (let s = 1; s <= steps; s += 1) {
    const t = s / steps;
    const it = 1 - t;
    pts.push({
      x: it * it * it * p0.x + 3 * it * it * t * cx1 + 3 * it * t * t * cx2 + t * t * t * p3.x,
      y: it * it * it * p0.y + 3 * it * it * t * p0.y + 3 * it * t * t * p3.y + t * t * t * p3.y
    });
  }
  return pts;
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
    const pts = sampleCubicEdgePoints(p0, p3, 16);
    for (let i = 1; i < pts.length; i += 1) {
      if (segmentsIntersect(x1, y1, x2, y2, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y)) {
        hitIds.push(e.id);
        break;
      }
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
    const pts = sampleCubicEdgePoints(p0, p3, 16);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const d2 = (pts[i].x - cx) * (pts[i].x - cx) + (pts[i].y - cy) * (pts[i].y - cy);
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
    const nodes: WorkflowNode[] = parsed.nodes.map((raw: WorkflowNode & { kind?: string; width?: number }, idx) => {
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

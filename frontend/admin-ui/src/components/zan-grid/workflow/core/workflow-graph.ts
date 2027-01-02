import {
  PORT_TYPE_META,
  type WorkflowEdge,
  type WorkflowGroup,
  type WorkflowNode,
  type WorkflowNodeStatus,
  type WorkflowPort,
  type WorkflowPortDataType,
  type ZanWorkflowGraph
} from './workflow-types';
import { clampZoom, DEFAULT_NODE_WIDTH, estimateNodeHeight, snapCoord } from './workflow-geometry';

type UnknownRecord = Record<string, unknown>;

export function canConnectPortTypes(
  fromType: WorkflowPortDataType | string | undefined,
  toType: WorkflowPortDataType | string | undefined
): boolean {
  const a = (fromType || 'any').toLowerCase();
  const b = (toType || 'any').toLowerCase();
  return a === 'any' || b === 'any' || a === b;
}

/** 检查新增 fromNode -> toNode 后是否会在有向图中成环。 */
export function wouldCreateCycle(
  edges: WorkflowEdge[],
  fromNode: string,
  toNode: string
): boolean {
  if (!fromNode || !toNode) return false;
  if (fromNode === toNode) return true;
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.fromNode);
    if (list) list.push(e.toNode);
    else adj.set(e.fromNode, [e.toNode]);
  }
  const visited = new Set<string>();
  const queue: string[] = [toNode];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === fromNode) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const next = adj.get(cur);
    if (next) {
      for (const n of next) {
        if (!visited.has(n)) queue.push(n);
      }
    }
  }
  return false;
}

export function findPort(node: WorkflowNode | undefined, dir: 'in' | 'out', portId: string): WorkflowPort | undefined {
  if (!node) return undefined;
  const list = dir === 'in' ? node.inputs : node.outputs;
  return list.find(p => p.id === portId);
}

export interface ConnectResult {
  ok: boolean;
  reason?: string;
  edges: WorkflowEdge[];
  added?: WorkflowEdge;
}

/** 安全新增连线：校验节点/端口存在、类型兼容、DAG 成环，单输入口自动替换旧入边。 */
export function addEdgeSafe(
  graph: ZanWorkflowGraph,
  candidate: { fromNode: string; fromPort: string; toNode: string; toPort: string; label?: string },
  options?: { allowCycles?: boolean }
): ConnectResult {
  if (candidate.fromNode === candidate.toNode) {
    return { ok: false, reason: '不能连接同一节点的输入与输出', edges: graph.edges };
  }
  const srcNode = graph.nodes.find(n => n.id === candidate.fromNode);
  const dstNode = graph.nodes.find(n => n.id === candidate.toNode);
  const srcPort = findPort(srcNode, 'out', candidate.fromPort);
  const dstPort = findPort(dstNode, 'in', candidate.toPort);
  if (!srcPort || !dstPort) {
    return { ok: false, reason: '源或目标端口不存在', edges: graph.edges };
  }
  if (!canConnectPortTypes(srcPort.dataType, dstPort.dataType)) {
    const a = PORT_TYPE_META[srcPort.dataType]?.label || srcPort.dataType;
    const b = PORT_TYPE_META[dstPort.dataType]?.label || dstPort.dataType;
    return { ok: false, reason: `端口类型不兼容：${a} → ${b}`, edges: graph.edges };
  }
  const dup = graph.edges.find(
    e =>
      e.fromNode === candidate.fromNode &&
      e.fromPort === candidate.fromPort &&
      e.toNode === candidate.toNode &&
      e.toPort === candidate.toPort
  );
  if (dup) {
    return { ok: false, reason: '该连线已存在', edges: graph.edges };
  }
  if (!options?.allowCycles && wouldCreateCycle(graph.edges, candidate.fromNode, candidate.toNode)) {
    return { ok: false, reason: '不能形成闭环依赖', edges: graph.edges };
  }
  const baseEdges = dstPort.multiple
    ? [...graph.edges]
    : graph.edges.filter(e => !(e.toNode === candidate.toNode && e.toPort === candidate.toPort));
  const added: WorkflowEdge = {
    id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    fromNode: candidate.fromNode,
    fromPort: candidate.fromPort,
    toNode: candidate.toNode,
    toPort: candidate.toPort,
    label: candidate.label || '',
    animated: false
  };
  baseEdges.push(added);
  return { ok: true, edges: baseEdges, added };
}

/** Kahn 拓扑排序，返回各层级节点 ID（同时用于一键自动排版与工作流按序试跑）。 */
export function topologicalLayers(nodes: WorkflowNode[], edges: WorkflowEdge[]): string[][] {
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const nodeIds = new Set<string>();
  for (const n of nodes) {
    nodeIds.add(n.id);
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeIds.has(e.fromNode) || !nodeIds.has(e.toNode)) continue;
    adj.get(e.fromNode)!.push(e.toNode);
    inDeg.set(e.toNode, (inDeg.get(e.toNode) || 0) + 1);
  }
  const layers: string[][] = [];
  let frontier = nodes.filter(n => (inDeg.get(n.id) || 0) === 0).map(n => n.id);
  const placed = new Set<string>();

  while (frontier.length > 0) {
    layers.push(frontier);
    const next: string[] = [];
    for (const id of frontier) {
      placed.add(id);
      for (const dst of adj.get(id) || []) {
        const d = (inDeg.get(dst) || 0) - 1;
        inDeg.set(dst, d);
        if (d === 0 && !placed.has(dst)) {
          next.push(dst);
        }
      }
    }
    frontier = next;
  }
  const remaining = nodes.filter(n => !placed.has(n.id)).map(n => n.id);
  if (remaining.length > 0) layers.push(remaining);
  return layers;
}

/** 一键 DAG 自动排版（横向按拓扑分层，居中对齐）。 */
export function autoLayoutDag(graph: ZanWorkflowGraph, colGap = 110, rowGap = 44): WorkflowNode[] {
  const layers = topologicalLayers(graph.nodes, graph.edges);
  const byId = new Map<string, WorkflowNode>(graph.nodes.map(n => [n.id, { ...n }]));
  let curX = 80;
  for (const layer of layers) {
    let maxW = DEFAULT_NODE_WIDTH;
    const heights = layer.map(id => {
      const n = byId.get(id)!;
      maxW = Math.max(maxW, n.w || DEFAULT_NODE_WIDTH);
      return estimateNodeHeight(n);
    });
    const totalH = heights.reduce((acc, h) => acc + h, 0) + Math.max(0, layer.length - 1) * rowGap;
    let curY = Math.round(320 - totalH / 2);
    if (curY < 60) curY = 60;
    layer.forEach((id, idx) => {
      const n = byId.get(id)!;
      n.x = snapCoord(curX, true);
      n.y = snapCoord(curY, true);
      curY += heights[idx] + rowGap;
    });
    curX += maxW + colGap;
  }
  return graph.nodes.map(n => byId.get(n.id) || n);
}

export function cloneGraph(graph: ZanWorkflowGraph): ZanWorkflowGraph {
  return JSON.parse(JSON.stringify(graph)) as ZanWorkflowGraph;
}

function normalizePort(raw: unknown, prefix: string, fallbackLabel: string, defaultMultiple: boolean, index: number): WorkflowPort {
  const p = (raw && typeof raw === 'object' ? raw : {}) as UnknownRecord;
  return {
    id: String(p.id || `${prefix}_${index}`),
    label: String(p.label || fallbackLabel),
    dataType: (p.dataType || 'any') as WorkflowPortDataType,
    multiple: defaultMultiple ? p.multiple !== false : Boolean(p.multiple)
  };
}

export function normalizeWorkflowGraph(raw: Partial<ZanWorkflowGraph> | null | undefined): ZanWorkflowGraph {
  const vp = raw?.viewport;
  const nodes: WorkflowNode[] = Array.isArray(raw?.nodes)
    ? raw!.nodes.map((entry, idx) => {
        const n = (entry && typeof entry === 'object' ? entry : {}) as UnknownRecord;
        const rawW = Number(n.w ?? n.width);
        const rawH = Number(n.h ?? n.height);
        const rawPreview = n.preview;
        const preview: WorkflowNode['preview'] =
          typeof rawPreview === 'string'
            ? rawPreview
              ? { kind: 'text' as const, value: rawPreview }
              : undefined
            : (rawPreview as WorkflowNode['preview']);
        return {
          id: String(n.id || `n_${idx + 1}`),
          type: String(n.type || n.kind || 'generic'),
          category: String(n.category || 'general'),
          title: String(n.title || `节点 ${idx + 1}`),
          subtitle: n.subtitle ? String(n.subtitle) : '',
          x: Number.isFinite(Number(n.x)) ? Number(n.x) : 80 + idx * 280,
          y: Number.isFinite(Number(n.y)) ? Number(n.y) : 140,
          w: Number.isFinite(rawW) && rawW >= 140 ? rawW : DEFAULT_NODE_WIDTH,
          h: Number.isFinite(rawH) && rawH > 0 ? rawH : undefined,
          color: n.color ? String(n.color) : '',
          collapsed: Boolean(n.collapsed),
          inputs: Array.isArray(n.inputs)
            ? n.inputs.map((p, pi) => normalizePort(p, 'in', '输入', false, pi))
            : [],
          outputs: Array.isArray(n.outputs)
            ? n.outputs.map((p, pi) => normalizePort(p, 'out', '输出', true, pi))
            : [],
          params: n.params && typeof n.params === 'object' ? { ...(n.params as UnknownRecord) } : {},
          paramSchema: Array.isArray(n.paramSchema) ? (n.paramSchema as WorkflowNode['paramSchema']) : undefined,
          status: (n.status || 'idle') as WorkflowNodeStatus,
          progress: Number.isFinite(Number(n.progress)) ? Number(n.progress) : 0,
          durationMs: Number.isFinite(Number(n.durationMs)) ? Number(n.durationMs) : 0,
          preview
        };
      })
    : [];

  const nodeSet = new Set(nodes.map(n => n.id));
  const edges: WorkflowEdge[] = Array.isArray(raw?.edges)
    ? raw!.edges
        .filter(e => e && nodeSet.has(String(e.fromNode)) && nodeSet.has(String(e.toNode)))
        .map((e, idx) => ({
          id: String(e.id || `e_${idx + 1}`),
          fromNode: String(e.fromNode),
          fromPort: String(e.fromPort),
          toNode: String(e.toNode),
          toPort: String(e.toPort),
          label: e.label ? String(e.label) : '',
          animated: Boolean(e.animated)
        }))
    : [];

  const groups: WorkflowGroup[] = Array.isArray(raw?.groups)
    ? raw!.groups.map((entry, idx) => {
        const g = (entry && typeof entry === 'object' ? entry : {}) as UnknownRecord;
        return {
          id: String(g.id || `g_${idx + 1}`),
          title: String(g.title || `分组 ${idx + 1}`),
          x: Number(g.x) || 40,
          y: Number(g.y) || 40,
          w: Math.max(160, Number(g.w ?? g.width) || 420),
          h: Math.max(120, Number(g.h ?? g.height) || 260),
          color: g.color ? String(g.color) : '',
          collapsed: Boolean(g.collapsed)
        };
      })
    : [];

  return {
    version: 1,
    name: String(raw?.name || 'Zan 工作流'),
    viewport: {
      x: Number.isFinite(Number(vp?.x)) ? Number(vp?.x) : 0,
      y: Number.isFinite(Number(vp?.y)) ? Number(vp?.y) : 0,
      zoom: clampZoom(Number(vp?.zoom) || 1)
    },
    nodes,
    edges,
    groups
  };
}

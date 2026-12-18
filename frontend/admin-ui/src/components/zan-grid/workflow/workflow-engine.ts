import {
  PORT_TYPE_META,
  type WorkflowEdge,
  type WorkflowGroup,
  type WorkflowNode,
  type WorkflowNodeTemplate,
  type WorkflowPort,
  type WorkflowPortDataType,
  type WorkflowViewport,
  type ZanWorkflowGraph
} from './workflow-types';

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2.5;
export const GRID_SNAP = 20;
export const DEFAULT_NODE_WIDTH = 248;
export const NODE_HEADER_HEIGHT = 44;
export const PORT_ROW_HEIGHT = 26;
export const PORT_AREA_TOP = 54;

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 1000) / 1000));
}

export function snapCoord(value: number, enabled: boolean, grid = GRID_SNAP): number {
  if (!enabled || grid <= 1) return Math.round(value);
  return Math.round(value / grid) * grid;
}

export function screenToWorld(
  screenX: number,
  screenY: number,
  viewport: WorkflowViewport
): { x: number; y: number } {
  const z = viewport.zoom || 1;
  return {
    x: (screenX - viewport.x) / z,
    y: (screenY - viewport.y) / z
  };
}

export function worldToScreen(
  worldX: number,
  worldY: number,
  viewport: WorkflowViewport
): { x: number; y: number } {
  const z = viewport.zoom || 1;
  return {
    x: worldX * z + viewport.x,
    y: worldY * z + viewport.y
  };
}

/** 以鼠标指针（相对于画布左上角）为锚点缩放，保持指针下世界坐标不动。 */
export function zoomAtPoint(
  viewport: WorkflowViewport,
  nextZoomRaw: number,
  anchorX: number,
  anchorY: number
): WorkflowViewport {
  const nextZoom = clampZoom(nextZoomRaw);
  const world = screenToWorld(anchorX, anchorY, viewport);
  return {
    x: anchorX - world.x * nextZoom,
    y: anchorY - world.y * nextZoom,
    zoom: nextZoom
  };
}

export function portTypeColor(dataType: WorkflowPortDataType | string | undefined): string {
  const key = (dataType || 'any') as WorkflowPortDataType;
  return PORT_TYPE_META[key]?.color || PORT_TYPE_META.any.color;
}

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

/** 估算节点在世界坐标系中的高度（与卡片布局保持一致，供连线锚点与小地图使用）。 */
export function estimateNodeHeight(node: WorkflowNode): number {
  if (node.h && node.h > 0) return node.h;
  if (node.collapsed) return NODE_HEADER_HEIGHT + 8;
  const rows = Math.max(node.inputs.length, node.outputs.length, 1);
  let h = PORT_AREA_TOP + rows * PORT_ROW_HEIGHT + 14;
  if (node.preview && (node.preview.value || node.preview.imageUrl)) {
    h += node.preview.kind === 'image' ? 92 : 48;
  }
  if (node.status === 'running' || (node.progress && node.progress > 0 && node.progress < 100)) {
    h += 18;
  }
  return h;
}

export function getPortAnchor(
  node: WorkflowNode,
  dir: 'in' | 'out',
  portId: string
): { x: number; y: number } {
  const w = node.w || DEFAULT_NODE_WIDTH;
  const x = dir === 'in' ? node.x : node.x + w;
  if (node.collapsed) {
    return { x, y: node.y + NODE_HEADER_HEIGHT / 2 };
  }
  const list = dir === 'in' ? node.inputs : node.outputs;
  const idx = Math.max(
    0,
    list.findIndex(p => p.id === portId)
  );
  const y = node.y + PORT_AREA_TOP + idx * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2;
  return { x, y };
}

/** 计算水平三次贝塞尔连线 SVG path（回绕边自动抬升弯曲半径，避免硬折角）。 */
export function computeCubicEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { d: string; midX: number; midY: number } {
  const dx = x2 - x1;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(y2 - y1);
  const offset = dx >= 0 ? Math.max(48, Math.min(220, absDx * 0.48)) : Math.max(84, Math.min(260, absDx * 0.45 + absDy * 0.25));
  const cx1 = x1 + offset;
  const cy1 = y1;
  const cx2 = x2 - offset;
  const cy2 = y2;
  const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  const midX = 0.125 * x1 + 0.375 * cx1 + 0.375 * cx2 + 0.125 * x2;
  const midY = 0.125 * y1 + 0.375 * cy1 + 0.375 * cy2 + 0.125 * y2;
  return { d, midX, midY };
}

/** 计算将所有节点/分组居中纳入视口的目标 Viewport。 */
export function computeFitViewport(
  graph: ZanWorkflowGraph,
  viewW: number,
  viewH: number,
  padding = 64
): WorkflowViewport {
  if (viewW <= 0 || viewH <= 0 || (graph.nodes.length === 0 && graph.groups.length === 0)) {
    return { x: 0, y: 0, zoom: 1 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const n of graph.nodes) {
    const nw = n.w || DEFAULT_NODE_WIDTH;
    const nh = estimateNodeHeight(n);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + nw);
    maxY = Math.max(maxY, n.y + nh);
  }
  for (const g of graph.groups) {
    minX = Math.min(minX, g.x);
    minY = Math.min(minY, g.y);
    maxX = Math.max(maxX, g.x + g.w);
    maxY = Math.max(maxY, g.y + g.h);
  }
  const contentW = Math.max(120, maxX - minX);
  const contentH = Math.max(80, maxY - minY);
  const availW = Math.max(100, viewW - padding * 2);
  const availH = Math.max(100, viewH - padding * 2);
  const zoom = clampZoom(Math.min(1.15, availW / contentW, availH / contentH));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    x: Math.round(viewW / 2 - cx * zoom),
    y: Math.round(viewH / 2 - cy * zoom),
    zoom
  };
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

export function normalizeWorkflowGraph(raw: Partial<ZanWorkflowGraph> | null | undefined): ZanWorkflowGraph {
  const vp = raw?.viewport;
  const nodes: WorkflowNode[] = Array.isArray(raw?.nodes)
    ? raw!.nodes.map((n: any, idx) => {
        const rawW = Number(n?.w ?? n?.width);
        const rawH = Number(n?.h ?? n?.height);
        const rawPreview = n?.preview;
        const preview =
          typeof rawPreview === 'string'
            ? rawPreview
              ? { kind: 'text' as const, value: rawPreview }
              : undefined
            : rawPreview;
        return {
          id: String(n?.id || `n_${idx + 1}`),
          type: String(n?.type || n?.kind || 'generic'),
          category: String(n?.category || 'general'),
          title: String(n?.title || `节点 ${idx + 1}`),
          subtitle: n?.subtitle ? String(n.subtitle) : '',
          x: Number.isFinite(Number(n?.x)) ? Number(n.x) : 80 + idx * 280,
          y: Number.isFinite(Number(n?.y)) ? Number(n.y) : 140,
          w: Number.isFinite(rawW) && rawW >= 140 ? rawW : DEFAULT_NODE_WIDTH,
          h: Number.isFinite(rawH) && rawH > 0 ? rawH : undefined,
          color: n?.color ? String(n.color) : '',
          collapsed: Boolean(n?.collapsed),
          inputs: Array.isArray(n?.inputs)
            ? n.inputs.map((p: any, pi: number) => ({
                id: String(p?.id || `in_${pi}`),
                label: String(p?.label || '输入'),
                dataType: (p?.dataType || 'any') as WorkflowPortDataType,
                multiple: Boolean(p?.multiple)
              }))
            : [],
          outputs: Array.isArray(n?.outputs)
            ? n.outputs.map((p: any, pi: number) => ({
                id: String(p?.id || `out_${pi}`),
                label: String(p?.label || '输出'),
                dataType: (p?.dataType || 'any') as WorkflowPortDataType,
                multiple: p?.multiple !== false
              }))
            : [],
          params: n?.params && typeof n.params === 'object' ? { ...n.params } : {},
          paramSchema: Array.isArray(n?.paramSchema) ? n.paramSchema : undefined,
          status: n?.status || 'idle',
          progress: Number.isFinite(Number(n?.progress)) ? Number(n.progress) : 0,
          durationMs: Number.isFinite(Number(n?.durationMs)) ? Number(n.durationMs) : 0,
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
    ? raw!.groups.map((g: any, idx) => ({
        id: String(g?.id || `g_${idx + 1}`),
        title: String(g?.title || `分组 ${idx + 1}`),
        x: Number(g?.x) || 40,
        y: Number(g?.y) || 40,
        w: Math.max(160, Number(g?.w ?? g?.width) || 420),
        h: Math.max(120, Number(g?.h ?? g?.height) || 260),
        color: g?.color ? String(g.color) : '',
        collapsed: Boolean(g?.collapsed)
      }))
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

/** 通用多领域节点目录（AI / 多模态剪辑 / 业务自动化 / IoT 与数据管线）。 */
export function createDefaultNodeCatalog(): WorkflowNodeTemplate[] {
  return [
    {
      type: 'trigger.input',
      category: 'trigger',
      categoryLabel: '触发与输入',
      title: '任务触发器',
      subtitle: 'Webhook / 定时 / 手动',
      color: '#0284c7',
      inputs: [],
      outputs: [
        { id: 'flow', label: '触发信号', dataType: 'flow', multiple: true },
        { id: 'payload', label: '输入载荷', dataType: 'json', multiple: true }
      ],
      defaultParams: { mode: 'manual', cron: '' },
      paramSchema: [
        {
          key: 'mode',
          label: '触发方式',
          kind: 'select',
          options: [
            { label: '手动执行', value: 'manual' },
            { label: 'Webhook 回调', value: 'webhook' },
            { label: '定时调度', value: 'cron' }
          ]
        },
        { key: 'cron', label: 'Cron 表达式', kind: 'text', placeholder: '0 */15 * * *' }
      ]
    },
    {
      type: 'ai.llm',
      category: 'ai',
      categoryLabel: 'AI 与智能体',
      title: '大语言模型',
      subtitle: '提示词推理 / 结构化输出',
      color: '#285ec7',
      inputs: [
        { id: 'prompt', label: '提示词', dataType: 'text' },
        { id: 'context', label: '上下文', dataType: 'any' }
      ],
      outputs: [
        { id: 'text', label: '生成文本', dataType: 'text', multiple: true },
        { id: 'json', label: '结构化数据', dataType: 'json', multiple: true }
      ],
      defaultParams: { model: 'gemini-2.5-pro', temperature: 0.7, systemPrompt: '你是专业的企业智能助手。' },
      paramSchema: [
        {
          key: 'model',
          label: '模型',
          kind: 'select',
          options: [
            { label: 'Gemini 2.5 Pro', value: 'gemini-2.5-pro' },
            { label: 'Gemini 2.5 Flash', value: 'gemini-2.5-flash' },
            { label: 'DeepSeek-V3', value: 'deepseek-v3' },
            { label: '本地 Ollama', value: 'ollama-local' }
          ]
        },
        { key: 'temperature', label: '温度', kind: 'number', min: 0, max: 2, step: 0.1 },
        { key: 'systemPrompt', label: '系统提示词', kind: 'textarea', placeholder: '设定角色与输出要求...' }
      ]
    },
    {
      type: 'ai.rag',
      category: 'ai',
      categoryLabel: 'AI 与智能体',
      title: '知识库检索',
      subtitle: '向量召回 / 重排',
      color: '#7c3aed',
      inputs: [{ id: 'query', label: '检索问句', dataType: 'text' }],
      outputs: [{ id: 'docs', label: '命中片段', dataType: 'json', multiple: true }],
      defaultParams: { collection: 'enterprise_docs', topK: 5 },
      paramSchema: [
        { key: 'collection', label: '知识库集合', kind: 'text' },
        { key: 'topK', label: 'Top-K', kind: 'number', min: 1, max: 20, step: 1 }
      ]
    },
    {
      type: 'media.clip',
      category: 'media',
      categoryLabel: '音视频与多模态',
      title: '视频素材加载',
      subtitle: '读取本地/对象存储媒体',
      color: '#e11d48',
      inputs: [{ id: 'trigger', label: '触发', dataType: 'flow' }],
      outputs: [
        { id: 'video', label: '视频轨', dataType: 'video', multiple: true },
        { id: 'audio', label: '音频轨', dataType: 'audio', multiple: true }
      ],
      defaultParams: { source: 'assets/raw_clip.mp4', fps: 30 },
      paramSchema: [
        { key: 'source', label: '素材路径/URL', kind: 'text' },
        { key: 'fps', label: '目标帧率', kind: 'number', min: 15, max: 60, step: 1 }
      ]
    },
    {
      type: 'media.asr',
      category: 'media',
      categoryLabel: '音视频与多模态',
      title: 'ASR 语音转字幕',
      subtitle: '自动切分时间轴与字幕',
      color: '#d97706',
      inputs: [{ id: 'audio', label: '音频输入', dataType: 'audio' }],
      outputs: [{ id: 'script', label: '字幕文本', dataType: 'text', multiple: true }],
      defaultParams: { language: 'zh-CN', diarize: true },
      paramSchema: [
        { key: 'language', label: '识别语种', kind: 'text' },
        { key: 'diarize', label: '区分说话人', kind: 'boolean' }
      ]
    },
    {
      type: 'media.compose',
      category: 'media',
      categoryLabel: '音视频与多模态',
      title: '视频合成导出',
      subtitle: '字幕烧录 / 转场 / MP4 编码',
      color: '#e11d48',
      inputs: [
        { id: 'video', label: '视频轨', dataType: 'video' },
        { id: 'script', label: '分镜/字幕', dataType: 'text' }
      ],
      outputs: [{ id: 'out', label: '成片输出', dataType: 'video', multiple: true }],
      defaultParams: { resolution: '1920x1080', codec: 'h264' },
      paramSchema: [
        {
          key: 'resolution',
          label: '分辨率',
          kind: 'select',
          options: [
            { label: '1080P (16:9)', value: '1920x1080' },
            { label: '竖屏 1080P (9:16)', value: '1080x1920' },
            { label: '4K UHD', value: '3840x2160' }
          ]
        },
        { key: 'codec', label: '编码器', kind: 'text' }
      ]
    },
    {
      type: 'logic.branch',
      category: 'logic',
      categoryLabel: '流程与数据',
      title: '条件路由',
      subtitle: '按表达式分流下游分支',
      color: '#0284c7',
      inputs: [{ id: 'input', label: '输入数据', dataType: 'any' }],
      outputs: [
        { id: 'true', label: '满足条件', dataType: 'any', multiple: true },
        { id: 'false', label: '否则分支', dataType: 'any', multiple: true }
      ],
      defaultParams: { expression: 'score >= 80' },
      paramSchema: [{ key: 'expression', label: '条件表达式', kind: 'text', placeholder: 'amount > 10000' }]
    },
    {
      type: 'action.webhook',
      category: 'action',
      categoryLabel: '输出与集成',
      title: 'Webhook / 通知',
      subtitle: 'HTTP 回调 / 站内通知 / 写库',
      color: '#16a34a',
      inputs: [{ id: 'payload', label: '输出内容', dataType: 'any' }],
      outputs: [],
      defaultParams: { url: '/api/hooks/notify', method: 'POST' },
      paramSchema: [
        { key: 'url', label: '目标地址', kind: 'text' },
        {
          key: 'method',
          label: 'HTTP 方法',
          kind: 'select',
          options: [
            { label: 'POST', value: 'POST' },
            { label: 'PUT', value: 'PUT' }
          ]
        }
      ]
    }
  ];
}

export function instantiateNode(
  tpl: WorkflowNodeTemplate,
  x: number,
  y: number,
  indexHint = 1
): WorkflowNode {
  return {
    id: `n_${Date.now().toString(36)}_${indexHint}_${Math.random().toString(36).slice(2, 5)}`,
    type: tpl.type,
    category: tpl.category,
    title: tpl.title,
    subtitle: tpl.subtitle,
    x: snapCoord(x, true),
    y: snapCoord(y, true),
    w: tpl.w || DEFAULT_NODE_WIDTH,
    color: tpl.color || '',
    collapsed: false,
    inputs: tpl.inputs.map(p => ({ ...p })),
    outputs: tpl.outputs.map(p => ({ ...p })),
    params: { ...tpl.defaultParams },
    paramSchema: tpl.paramSchema ? tpl.paramSchema.map(f => ({ ...f })) : undefined,
    status: 'idle',
    progress: 0,
    durationMs: 0
  };
}

/** 内置 4 套跨领域工作流范例（一键切换体验）。 */
export function createScenarioPreset(scenario: string): ZanWorkflowGraph {
  const catalog = createDefaultNodeCatalog();
  const pick = (type: string) => catalog.find(c => c.type === type) || catalog[0];

  if (scenario === 'ai-agent') {
    const n1 = { ...instantiateNode(pick('trigger.input'), 80, 180, 1), id: 'n_in', title: '用户提问入口', subtitle: 'Chat / API 请求' };
    n1.outputs = [{ id: 'query', label: '用户问题', dataType: 'text', multiple: true }];
    const n2 = { ...instantiateNode(pick('ai.rag'), 400, 120, 2), id: 'n_rag' };
    const n3 = { ...instantiateNode(pick('ai.llm'), 740, 160, 3), id: 'n_llm', title: 'Agent 推理回复' };
    const n4 = { ...instantiateNode(pick('action.webhook'), 1080, 160, 4), id: 'n_out', title: '流式回复输出' };
    return {
      version: 1,
      name: 'AI Agent 知识库问答编排',
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [n1, n2, n3, n4],
      edges: [
        { id: 'e1', fromNode: 'n_in', fromPort: 'query', toNode: 'n_rag', toPort: 'query' },
        { id: 'e2', fromNode: 'n_in', fromPort: 'query', toNode: 'n_llm', toPort: 'prompt' },
        { id: 'e3', fromNode: 'n_rag', fromPort: 'docs', toNode: 'n_llm', toPort: 'context' },
        { id: 'e4', fromNode: 'n_llm', fromPort: 'text', toNode: 'n_out', toPort: 'payload' }
      ],
      groups: [
        { id: 'g1', title: '检索增强生成（RAG）', x: 360, y: 70, w: 660, h: 270, color: '#285ec7' }
      ]
    };
  }

  if (scenario === 'iot-rule') {
    const n1 = { ...instantiateNode(pick('trigger.input'), 80, 180, 1), id: 'n_mqtt', title: 'MQTT 主题订阅', subtitle: 'sensors/+/telemetry' };
    const n2 = { ...instantiateNode(pick('logic.branch'), 420, 180, 2), id: 'n_filter', title: '温度阈值过滤', subtitle: 'temp > 75.0' };
    const n3 = { ...instantiateNode(pick('action.webhook'), 780, 100, 3), id: 'n_alert', title: '高危告警推送', subtitle: '钉钉 / 企微 / 铃铛' };
    const n4 = { ...instantiateNode(pick('action.webhook'), 780, 280, 4), id: 'n_store', title: '时序数据归档', subtitle: '写入 SQLite / DB' };
    return {
      version: 1,
      name: 'IoT 设备遥测规则流转',
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [n1, n2, n3, n4],
      edges: [
        { id: 'e1', fromNode: 'n_mqtt', fromPort: 'payload', toNode: 'n_filter', toPort: 'input' },
        { id: 'e2', fromNode: 'n_filter', fromPort: 'true', toNode: 'n_alert', toPort: 'payload', label: '越限' },
        { id: 'e3', fromNode: 'n_filter', fromPort: 'false', toNode: 'n_store', toPort: 'payload', label: '正常' }
      ],
      groups: []
    };
  }

  // 默认：AI 视频剪辑工作流
  const n1 = { ...instantiateNode(pick('media.clip'), 80, 180, 1), id: 'n_clip' };
  const n2 = { ...instantiateNode(pick('media.asr'), 400, 260, 2), id: 'n_asr' };
  const n3 = { ...instantiateNode(pick('ai.llm'), 720, 260, 3), id: 'n_script', title: 'AI 分镜与高光剪辑' };
  const n4 = { ...instantiateNode(pick('media.compose'), 1060, 180, 4), id: 'n_compose' };
  return {
    version: 1,
    name: 'AI 视频自动剪辑管线',
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [n1, n2, n3, n4],
    edges: [
      { id: 'e1', fromNode: 'n_clip', fromPort: 'audio', toNode: 'n_asr', toPort: 'audio' },
      { id: 'e2', fromNode: 'n_asr', fromPort: 'script', toNode: 'n_script', toPort: 'prompt' },
      { id: 'e3', fromNode: 'n_clip', fromPort: 'video', toNode: 'n_compose', toPort: 'video' },
      { id: 'e4', fromNode: 'n_script', fromPort: 'text', toNode: 'n_compose', toPort: 'script' }
    ],
    groups: [
      { id: 'g1', title: 'AI 字幕与脚本理解', x: 360, y: 200, w: 640, h: 220, color: '#7c3aed' }
    ]
  };
}

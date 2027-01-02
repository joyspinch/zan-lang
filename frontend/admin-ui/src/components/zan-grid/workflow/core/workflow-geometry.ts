import { PORT_TYPE_META, type WorkflowNode, type WorkflowPortDataType, type WorkflowViewport, type ZanWorkflowGraph } from './workflow-types';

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

import type { AlignmentGuide, WorkflowGroup, WorkflowNode, WorkflowViewport, ZanWorkflowGraph } from './workflow-types';
import { DEFAULT_NODE_WIDTH, estimateNodeHeight, screenToWorld } from './workflow-engine';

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

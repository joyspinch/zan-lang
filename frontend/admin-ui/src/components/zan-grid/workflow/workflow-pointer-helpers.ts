import {
  PORT_TYPE_META,
  type WorkflowGroup,
  type WorkflowNode,
  type WorkflowViewport
} from './workflow-types';
import { DEFAULT_NODE_WIDTH, estimateNodeHeight, screenToWorld } from './workflow-engine';

export interface MarqueeBox {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

export function computeMarqueeRect(marquee: MarqueeBox) {
  const x1 = Math.min(marquee.startX, marquee.curX);
  const y1 = Math.min(marquee.startY, marquee.curY);
  const x2 = Math.max(marquee.startX, marquee.curX);
  const y2 = Math.max(marquee.startY, marquee.curY);
  return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
}

export function formatMarqueeStyle(marquee: MarqueeBox | null): Record<string, string> {
  if (!marquee) return {};
  const { x1, y1, w, h } = computeMarqueeRect(marquee);
  return { left: `${x1}px`, top: `${y1}px`, width: `${w}px`, height: `${h}px` };
}

export function findNodesInMarquee(
  nodes: WorkflowNode[],
  marquee: MarqueeBox,
  viewport: WorkflowViewport
): Set<string> {
  const { x1, y1, x2, y2 } = computeMarqueeRect(marquee);
  const w1 = screenToWorld(x1, y1, viewport);
  const w2 = screenToWorld(x2, y2, viewport);
  const hit = new Set<string>();
  for (const n of nodes) {
    const nw = n.w || DEFAULT_NODE_WIDTH;
    const nh = estimateNodeHeight(n);
    if (n.x + nw >= w1.x && n.x <= w2.x && n.y + nh >= w1.y && n.y <= w2.y) {
      hit.add(n.id);
    }
  }
  return hit;
}

export function clampPopupPosition(
  sx: number,
  sy: number,
  stageWidth: number,
  stageHeight: number,
  reserveRight: number,
  reserveBottom: number
): { screenX: number; screenY: number } {
  return {
    screenX: Math.min(sx, Math.max(20, stageWidth - reserveRight)),
    screenY: Math.min(sy, Math.max(20, stageHeight - reserveBottom))
  };
}

export function formatPortIncompatibilityReason(
  fromNodeId: string,
  fromType: string,
  targetNodeId: string,
  targetType: string
): string {
  if (fromNodeId === targetNodeId) return '不能连接到同一节点';
  const fromLabel = PORT_TYPE_META[fromType as keyof typeof PORT_TYPE_META]?.label || fromType;
  const targetLabel = PORT_TYPE_META[targetType as keyof typeof PORT_TYPE_META]?.label || targetType;
  return `${fromLabel} 不可接入 ${targetLabel}`;
}

export function collectGroupChildOrigins(
  nodes: WorkflowNode[],
  grp: WorkflowGroup
): Map<string, { x: number; y: number }> {
  const childOrigins = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    const cx = n.x + (n.w || DEFAULT_NODE_WIDTH) / 2;
    const cy = n.y + estimateNodeHeight(n) / 2;
    if (cx >= grp.x && cx <= grp.x + grp.w && cy >= grp.y && cy <= grp.y + grp.h) {
      childOrigins.set(n.id, { x: n.x, y: n.y });
    }
  }
  return childOrigins;
}

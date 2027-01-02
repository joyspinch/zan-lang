import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clampPopupPosition,
  collectGroupChildOrigins,
  computeMarqueeRect,
  findNodesInMarquee,
  formatMarqueeStyle,
  formatPortIncompatibilityReason
} from './workflow-pointer-helpers';

test('computeMarqueeRect and formatMarqueeStyle normalize reverse drags', () => {
  const box = { startX: 200, startY: 150, curX: 80, curY: 50 };
  assert.deepEqual(computeMarqueeRect(box), { x1: 80, y1: 50, x2: 200, y2: 150, w: 120, h: 100 });
  assert.deepEqual(formatMarqueeStyle(box), { left: '80px', top: '50px', width: '120px', height: '100px' });
  assert.deepEqual(formatMarqueeStyle(null), {});
});

test('findNodesInMarquee returns intersecting node IDs in world coordinates', () => {
  const nodes = [
    { id: 'inside', x: 100, y: 100, w: 180, inputs: [], outputs: [] },
    { id: 'outside', x: 500, y: 500, w: 180, inputs: [], outputs: [] }
  ] as any[];
  const hit = findNodesInMarquee(
    nodes,
    { startX: 50, startY: 50, curX: 220, curY: 200 },
    { x: 0, y: 0, zoom: 1 }
  );
  assert.deepEqual(Array.from(hit), ['inside']);
});

test('clampPopupPosition clamps against right/bottom stage edges with 20px minimum', () => {
  assert.deepEqual(clampPopupPosition(900, 700, 1000, 800, 180, 220), { screenX: 820, screenY: 580 });
  assert.deepEqual(clampPopupPosition(100, 100, 120, 150, 180, 220), { screenX: 20, screenY: 20 });
});

test('formatPortIncompatibilityReason explains self-loops and mismatched port types', () => {
  assert.equal(formatPortIncompatibilityReason('n1', 'flow', 'n1', 'flow'), '不能连接到同一节点');
  const mismatch = formatPortIncompatibilityReason('n1', 'unknownA', 'n2', 'unknownB');
  assert.equal(mismatch, 'unknownA 不可接入 unknownB');
});

test('collectGroupChildOrigins selects nodes whose centers lie inside the group box', () => {
  const grp = { id: 'g1', x: 0, y: 0, w: 300, h: 300 } as any;
  const nodes = [
    { id: 'in', x: 50, y: 50, w: 100, inputs: [], outputs: [] },
    { id: 'out', x: 400, y: 400, w: 100, inputs: [], outputs: [] }
  ] as any[];
  const origins = collectGroupChildOrigins(nodes, grp);
  assert.deepEqual(Array.from(origins.keys()), ['in']);
  assert.deepEqual(origins.get('in'), { x: 50, y: 50 });
});

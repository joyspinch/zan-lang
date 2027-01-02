import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildRenderedEdges,
  cloneSelectedNodes,
  createDynamicOutputPort,
  groupCatalogTemplates
} from './workflow-graph-actions-helpers';

test('groupCatalogTemplates groups by category and filters by title, subtitle, or type', () => {
  const catalog = [
    { type: 'http', title: 'HTTP 请求', subtitle: '调用接口', category: 'net', categoryLabel: '网络' },
    { type: 'delay', title: '延时等待', subtitle: '暂停流程', category: 'ctrl', categoryLabel: '控制' },
    { type: 'webhook', title: 'Webhook', subtitle: 'HTTP 回调', category: 'net', categoryLabel: '网络' }
  ] as any[];

  const all = groupCatalogTemplates(catalog, '');
  assert.equal(all.length, 2);
  assert.equal(all[0].items.length, 2);
  assert.equal(all[1].items.length, 1);

  const filtered = groupCatalogTemplates(catalog, 'http');
  assert.equal(filtered.length, 1);
  assert.deepEqual(filtered[0].items.map(i => i.type), ['http', 'webhook']);
});

test('createDynamicOutputPort appends numbered branch inheriting first port dataType', () => {
  const port = createDynamicOutputPort({
    outputs: [{ id: 'out_1', label: '主输出', dataType: 'json' }]
  } as any);
  assert.deepEqual(port, {
    id: 'branch_2',
    label: '分支 2',
    dataType: 'json',
    multiple: true
  });

  const fallback = createDynamicOutputPort({ outputs: [] } as any);
  assert.equal(fallback.id, 'branch_1');
  assert.equal(fallback.dataType, 'flow');
});

test('cloneSelectedNodes offsets positions, resets runtime status, and generates new IDs', () => {
  const src = {
    id: 'n1',
    x: 100,
    y: 200,
    status: 'running',
    progress: 80,
    title: 'Node 1'
  } as any;
  const nodeById = new Map([['n1', src]]);
  const { copies, nextSelectedIds } = cloneSelectedNodes(nodeById, new Set(['n1', 'missing']), false);

  assert.equal(copies.length, 1);
  assert.notEqual(copies[0].id, 'n1');
  assert.equal(copies[0].x, 140);
  assert.equal(copies[0].y, 240);
  assert.equal(copies[0].status, 'idle');
  assert.equal(copies[0].progress, 0);
  assert.ok(nextSelectedIds.has(copies[0].id));
});

test('buildRenderedEdges hides intra-group collapsed edges and marks selected/splice highlights', () => {
  const n1 = { id: 'n1', x: 0, y: 0, w: 180, inputs: [], outputs: [{ id: 'out', label: 'out', dataType: 'flow' }] } as any;
  const n2 = { id: 'n2', x: 300, y: 0, w: 180, inputs: [{ id: 'in', label: 'in', dataType: 'flow' }], outputs: [] } as any;
  const edge = { id: 'e1', fromNode: 'n1', fromPort: 'out', toNode: 'n2', toPort: 'in' } as any;
  const nodeById = new Map([['n1', n1], ['n2', n2]]);
  const graph = { nodes: [n1, n2], edges: [edge], groups: [], viewport: { x: 0, y: 0, zoom: 1 } } as any;

  const visible = buildRenderedEdges({
    graph,
    nodeById,
    nodeToCollapsedGroup: new Map(),
    viewport: graph.viewport,
    stageWidth: 1000,
    stageHeight: 600,
    selectedEdgeId: 'e1',
    spliceEdgeId: 'e1'
  });
  assert.equal(visible.length, 1);
  assert.equal(visible[0].selected, true);
  assert.equal(visible[0].spliceHighlight, true);
  assert.ok(visible[0].d.startsWith('M '));

  const grp = { id: 'g1', x: 0, y: 0, w: 200, h: 100 } as any;
  const hidden = buildRenderedEdges({
    graph,
    nodeById,
    nodeToCollapsedGroup: new Map([['n1', grp], ['n2', grp]]),
    viewport: graph.viewport,
    stageWidth: 1000,
    stageHeight: 600,
    selectedEdgeId: '',
    spliceEdgeId: ''
  });
  assert.equal(hidden.length, 0);
});

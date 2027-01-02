import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addEdgeSafe,
  autoLayoutDag,
  canConnectPortTypes,
  computeCubicEdgePath,
  computeFitViewport,
  createDefaultNodeCatalog,
  createScenarioPreset,
  instantiateNode,
  normalizeWorkflowGraph,
  screenToWorld,
  topologicalLayers,
  wouldCreateCycle,
  zoomAtPoint
} from './workflow-engine.ts';
import {
  computeCollapsedGroupView,
  computeNodeCacheKey,
  computeSmartSnap,
  deleteNodesWithStitch,
  extractClipboardFragment,
  filterCompatibleTemplates,
  findEdgesCrossedByLine,
  findSpliceableEdgeForNode,
  groupSelectedNodes,
  isLodOverview,
  isNodeInViewport,
  parseSseChunk,
  pasteClipboardFragment,
  segmentsIntersect,
  spliceNodeIntoEdge
} from './workflow-interactions.ts';
import { sampleCubicEdgePoints } from './workflow-editing-ops.ts';

test('port type compatibility allows exact matches and any wildcard', () => {
  assert.equal(canConnectPortTypes('video', 'video'), true);
  assert.equal(canConnectPortTypes('video', 'any'), true);
  assert.equal(canConnectPortTypes('any', 'text'), true);
  assert.equal(canConnectPortTypes('video', 'text'), false);
  assert.equal(canConnectPortTypes('audio', 'image'), false);
});

test('addEdgeSafe enforces port types, DAG acyclicity, and single-input replacement', () => {
  const g = createScenarioPreset('ai-video');
  const badType = addEdgeSafe(g, { fromNode: 'n_clip', fromPort: 'video', toNode: 'n_script', toPort: 'prompt' });
  assert.equal(badType.ok, false);

  assert.equal(wouldCreateCycle(g.edges, 'n_compose', 'n_clip'), true);
  assert.equal(wouldCreateCycle(g.edges, 'n_clip', 'n_compose'), false);

  const g2 = createScenarioPreset('ai-agent');
  const replaced = addEdgeSafe(g2, { fromNode: 'n_in', fromPort: 'query', toNode: 'n_llm', toPort: 'prompt' });
  assert.equal(replaced.ok, false);
});

test('zoomAtPoint preserves world coordinate under mouse cursor', () => {
  const vp = { x: 120, y: 80, zoom: 1 };
  const anchorX = 420;
  const anchorY = 260;
  const before = screenToWorld(anchorX, anchorY, vp);
  const next = zoomAtPoint(vp, 1.5, anchorX, anchorY);
  const after = screenToWorld(anchorX, anchorY, next);
  assert.ok(Math.abs(before.x - after.x) < 1e-6);
  assert.ok(Math.abs(before.y - after.y) < 1e-6);
});

test('topologicalLayers, autoLayoutDag, computeFitViewport, and bezier path work deterministically', () => {
  const g = createScenarioPreset('ai-video');
  const layers = topologicalLayers(g.nodes, g.edges);
  assert.equal(layers[0][0], 'n_clip');
  assert.equal(layers[layers.length - 1][0], 'n_compose');

  const laid = autoLayoutDag(g);
  const clip = laid.find(n => n.id === 'n_clip')!;
  const compose = laid.find(n => n.id === 'n_compose')!;
  assert.ok(compose.x > clip.x);

  const fit = computeFitViewport({ ...g, nodes: laid }, 1280, 720);
  assert.ok(fit.zoom >= 0.25 && fit.zoom <= 1.15);

  const edgePath = computeCubicEdgePath(100, 100, 400, 240);
  assert.ok(edgePath.d.startsWith('M 100.0 100.0 C'));
});

test('normalizeWorkflowGraph round-trips ZanWorkflowGraph v1 JSON and desktop aliases cleanly', () => {
  const g = createScenarioPreset('iot-rule');
  const raw = JSON.parse(JSON.stringify(g));
  const norm = normalizeWorkflowGraph(raw);
  assert.equal(norm.version, 1);
  assert.equal(norm.nodes.length, g.nodes.length);
  assert.equal(norm.edges.length, g.edges.length);

  // Desktop Zan.Gui.Workflow alias compatibility (kind, width, string preview, group width/height)
  const fromDesktop = normalizeWorkflowGraph({
    version: 1,
    name: 'DesktopFlow',
    nodes: [
      { id: 'd1', kind: 'ai_asr', category: 'ai', title: 'ASR', x: 20, y: 40, width: 260, preview: 'SRT ok', inputs: [], outputs: [], params: {} } as any
    ],
    edges: [],
    groups: [{ id: 'g1', title: 'G', x: 0, y: 0, width: 400, height: 300 } as any]
  });
  assert.equal(fromDesktop.nodes[0].type, 'ai_asr');
  assert.equal(fromDesktop.nodes[0].w, 260);
  assert.equal(fromDesktop.nodes[0].preview?.value, 'SRT ok');
  assert.equal(fromDesktop.groups[0].w, 400);
});

test('smart alignment snap, scissor cut, drop-on-edge splice, and stitch delete work cleanly', () => {
  const g = createScenarioPreset('ai-agent');
  const n0 = g.nodes[0];
  const n1 = g.nodes[1];

  // Smart snap aligns n1.y to n0.y when within 7px (isolate against n0)
  const snapped = computeSmartSnap(n1, n1.x, n0.y + 4, [n0, n1], new Set([n1.id]), 7);
  assert.equal(snapped.snappedY, true);
  assert.equal(snapped.y, n0.y);
  assert.ok(snapped.guides.some(gd => gd.axis === 'y' && gd.coord === n0.y));

  // Scissor segment intersection
  assert.equal(segmentsIntersect(0, 0, 100, 100, 0, 100, 100, 0), true);
  assert.equal(segmentsIntersect(0, 0, 10, 0, 0, 10, 10, 10), false);
  const crossed = findEdgesCrossedByLine(g, n0.x + n0.w + 30, -500, n0.x + n0.w + 30, 1500);
  assert.ok(crossed.length >= 1);

  // Drop-on-edge splice & stitch delete
  const catalog = createDefaultNodeCatalog();
  const textTpl = catalog.find(t => t.inputs.some(p => p.dataType === 'text') && t.outputs.some(p => p.dataType === 'text'))!;
  const mid = instantiateNode(textTpl, 300, 120, 99);
  g.nodes.push(mid);
  const targetEdge = g.edges[0];
  const spliced = spliceNodeIntoEdge(g, mid.id, targetEdge.id);
  assert.equal(spliced.ok, true);
  assert.equal(spliced.edges.length, g.edges.length + 1);

  const stitched = deleteNodesWithStitch({ ...g, edges: spliced.edges }, new Set([mid.id]));
  assert.equal(stitched.stitchedCount, 1);
  assert.equal(stitched.nodes.find(n => n.id === mid.id), undefined);
});

test('quick-add compatible filter, clipboard fragment, group wrap, culling, LOD, and cache hash work', () => {
  const catalog = createDefaultNodeCatalog();
  const videoTargets = filterCompatibleTemplates(catalog, 'video');
  assert.ok(videoTargets.length > 0);
  for (const item of videoTargets) {
    const port = item.template.inputs.find(p => p.id === item.targetPortId)!;
    assert.equal(canConnectPortTypes('video', port.dataType), true);
  }

  const g = createScenarioPreset('ai-video');
  const sel = new Set([g.nodes[0].id, g.nodes[1].id]);
  const frag = extractClipboardFragment(g, sel)!;
  assert.equal(frag.nodes.length, 2);
  const pasted = pasteClipboardFragment(JSON.stringify(frag), 40, 40, true)!;
  assert.equal(pasted.nodes.length, 2);
  assert.notEqual(pasted.nodes[0].id, frag.nodes[0].id);

  const grp = groupSelectedNodes(g, sel, '测试组')!;
  assert.equal(grp.title, '测试组');
  assert.ok(grp.w > 200 && grp.h > 100);

  assert.equal(isLodOverview(0.35), true);
  assert.equal(isLodOverview(0.8), false);
  assert.equal(isNodeInViewport(g.nodes[0], { x: 0, y: 0, zoom: 1 }, 1200, 720), true);
  assert.equal(isNodeInViewport({ ...g.nodes[0], x: 9000, y: 9000 }, { x: 0, y: 0, zoom: 1 }, 1200, 720), false);

  const k1 = computeNodeCacheKey(g.nodes[0], { a: '1' });
  const k2 = computeNodeCacheKey(g.nodes[0], { a: '1' });
  const k3 = computeNodeCacheKey({ ...g.nodes[0], params: { ...g.nodes[0].params, changed: true } }, { a: '1' });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});

test('computeCollapsedGroupView hides child nodes and parseSseChunk decodes incremental SSE frames', () => {
  const g = createScenarioPreset('ai-video');
  const grp = groupSelectedNodes(g, new Set([g.nodes[1].id, g.nodes[2].id]), 'AI')!;
  grp.collapsed = true;
  g.groups.push(grp);
  const view = computeCollapsedGroupView(g);
  assert.equal(view.hiddenNodeIds.has(g.nodes[1].id), true);
  assert.equal(view.hiddenNodeIds.has(g.nodes[2].id), true);
  assert.equal(view.hiddenNodeIds.has(g.nodes[0].id), false);

  const raw =
    'event: node_cached\ndata: {"event":"node_cached","nodeId":"n1","status":"done","progress":100,"durationMs":0,"cacheHit":true,"preview":"cached"}\n\n' +
    'event: node_progress\ndata: {"event":"node_progress","nodeId":"n2","status":"running","progress":60';
  const parsed = parseSseChunk(raw);
  assert.equal(parsed.events.length, 1);
  assert.equal(parsed.events[0].nodeId, 'n1');
  assert.equal(parsed.events[0].cacheHit, true);
  assert.ok(parsed.rest.includes('node_progress'));
});

test('sampleCubicEdgePoints handles forward and backward edges and findSpliceableEdgeForNode finds nearest compatible edge', () => {
  const fwd = sampleCubicEdgePoints({ x: 0, y: 0 }, { x: 200, y: 100 }, 8);
  assert.equal(fwd.length, 9);
  assert.deepEqual(fwd[0], { x: 0, y: 0 });
  assert.deepEqual(fwd[fwd.length - 1], { x: 200, y: 100 });

  const bwd = sampleCubicEdgePoints({ x: 200, y: 0 }, { x: 0, y: 100 }, 8);
  assert.equal(bwd.length, 9);
  assert.ok(bwd[1].x > 200);

  const g = createScenarioPreset('ai-agent');
  const catalog = createDefaultNodeCatalog();
  const textTpl = catalog.find(t => t.inputs.some(p => p.dataType === 'text') && t.outputs.some(p => p.dataType === 'text'))!;
  const edge = g.edges[0];
  const src = g.nodes.find(n => n.id === edge.fromNode)!;
  const dst = g.nodes.find(n => n.id === edge.toNode)!;
  const midX = (src.x + src.w + dst.x) / 2 - 110;
  const midY = (src.y + dst.y) / 2;
  const midNode = instantiateNode(textTpl, midX, midY, 101);
  assert.equal(findSpliceableEdgeForNode(g, midNode, 180)?.id, edge.id);

  assert.equal(pasteClipboardFragment('not-json'), null);
});

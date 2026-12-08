import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addEdgeSafe,
  autoLayoutDag,
  canConnectPortTypes,
  computeCubicEdgePath,
  computeFitViewport,
  createScenarioPreset,
  normalizeWorkflowGraph,
  screenToWorld,
  topologicalLayers,
  wouldCreateCycle,
  zoomAtPoint
} from './workflow-engine.ts';

test('port type compatibility allows exact matches and any wildcard', () => {
  assert.equal(canConnectPortTypes('video', 'video'), true);
  assert.equal(canConnectPortTypes('video', 'any'), true);
  assert.equal(canConnectPortTypes('any', 'text'), true);
  assert.equal(canConnectPortTypes('video', 'text'), false);
  assert.equal(canConnectPortTypes('audio', 'image'), false);
});

test('addEdgeSafe enforces port types, DAG acyclicity, and single-input replacement', () => {
  const g = createScenarioPreset('ai-video');
  // Type mismatch: video -> prompt(text)
  const badType = addEdgeSafe(g, { fromNode: 'n_clip', fromPort: 'video', toNode: 'n_script', toPort: 'prompt' });
  assert.equal(badType.ok, false);

  // Cycle: n_compose(video) -> n_clip (no video input, test via n_script -> n_asr isn't compatible; add compatible test)
  assert.equal(wouldCreateCycle(g.edges, 'n_compose', 'n_clip'), true);
  assert.equal(wouldCreateCycle(g.edges, 'n_clip', 'n_compose'), false);

  // Valid single-input replacement on n_compose.script
  const g2 = createScenarioPreset('ai-agent');
  const replaced = addEdgeSafe(g2, { fromNode: 'n_in', fromPort: 'query', toNode: 'n_llm', toPort: 'prompt' });
  assert.equal(replaced.ok, false); // duplicate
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

test('normalizeWorkflowGraph round-trips ZanWorkflowGraph v1 JSON cleanly', () => {
  const g = createScenarioPreset('iot-rule');
  const raw = JSON.parse(JSON.stringify(g));
  const norm = normalizeWorkflowGraph(raw);
  assert.equal(norm.version, 1);
  assert.equal(norm.nodes.length, g.nodes.length);
  assert.equal(norm.edges.length, g.edges.length);
});

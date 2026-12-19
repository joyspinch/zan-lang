<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { isTopLayer } from 'zan-layer';
import { handleSaveShortcut } from './forms/form-interaction';
import { useEventListener } from '@vueuse/core';
import {
  NButton,
  NButtonGroup,
  NInput,
  NInputNumber,
  NSelect,
  NSwitch,
  NTag,
  NTooltip
} from 'naive-ui';
import { request } from '@/service/request';
import {
  PORT_TYPE_META,
  type AlignmentGuide,
  type WorkflowEdge,
  type WorkflowGroup,
  type WorkflowNode,
  type WorkflowNodeTemplate,
  type WorkflowPageConf,
  type WorkflowPort,
  type WorkflowViewport,
  type ZanWorkflowGraph
} from './workflow/workflow-types';
import {
  DEFAULT_NODE_WIDTH,
  addEdgeSafe,
  autoLayoutDag,
  canConnectPortTypes,
  cloneGraph,
  computeCubicEdgePath,
  computeFitViewport,
  createDefaultNodeCatalog,
  createScenarioPreset,
  estimateNodeHeight,
  findPort,
  getPortAnchor,
  instantiateNode,
  normalizeWorkflowGraph,
  portTypeColor,
  screenToWorld,
  snapCoord,
  topologicalLayers,
  zoomAtPoint
} from './workflow/workflow-engine';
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
  isEdgeInViewport,
  isLodOverview,
  isNodeInViewport,
  parseSseChunk,
  pasteClipboardFragment,
  spliceNodeIntoEdge
} from './workflow/workflow-interactions';

defineOptions({ name: 'WorkflowCanvasPage' });

interface Props {
  apiObj?: string;
  conf?: WorkflowPageConf;
}

const props = withDefaults(defineProps<Props>(), {
  apiObj: '',
  conf: () => ({})
});

const stageRef = ref<HTMLElement | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);

const catalog = computed<WorkflowNodeTemplate[]>(() =>
  Array.isArray(props.conf?.catalog) && props.conf!.catalog!.length > 0
    ? props.conf!.catalog!
    : createDefaultNodeCatalog()
);

const readOnly = computed(() => Boolean(props.conf?.readOnly));
const allowCycles = computed(() => Boolean(props.conf?.allowCycles));

const graph = ref<ZanWorkflowGraph>(
  props.conf?.graph
    ? normalizeWorkflowGraph(props.conf.graph)
    : createScenarioPreset(props.conf?.scenario || 'ai-video')
);

const activeScenario = ref(props.conf?.scenario || 'ai-video');
const paletteSearch = ref('');
const showPalette = ref(true);
const showInspector = ref(true);
const snapEnabled = ref(true);
const wheelMode = ref<'mouse' | 'trackpad'>('mouse');
const running = ref(false);
const saving = ref(false);

// Selection state
const selectedNodeIds = ref<Set<string>>(new Set());
const selectedEdgeId = ref<string>('');
const selectedGroupId = ref<string>('');

// Stage dimensions (for viewport virtualization culling)
const stageWidth = ref(1200);
const stageHeight = ref(720);
const lodOverview = computed(() => isLodOverview(graph.value.viewport.zoom));

// Smart alignment guides, splice highlight, Alt-scissor blade, drop-wire quick-add & context menu
const alignmentGuides = ref<AlignmentGuide[]>([]);
const spliceEdgeId = ref<string>('');
const scissorLine = ref<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
const quickAddPopup = ref<{
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  fromNode: string;
  fromPort: string;
  fromType: string;
  keyword: string;
} | null>(null);
const contextMenu = ref<{
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  targetKind: 'stage' | 'node' | 'edge' | 'group';
  targetId: string;
} | null>(null);
const wireWarning = ref<{ screenX: number; screenY: number; text: string } | null>(null);
const groupDrag = ref<{
  groupId: string;
  mode: 'move' | 'resize';
  startWorldX: number;
  startWorldY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  childOrigins: Map<string, { x: number; y: number }>;
  moved: boolean;
} | null>(null);

// Node execution cache (maps nodeId -> { cacheKey, durationMs, preview })
const runCache = ref<Map<string, { cacheKey: string; durationMs: number; previewValue: string }>>(new Map());
let memoryClipboard = '';
let cameraRaf = 0;

function animateViewportTo(target: WorkflowViewport, durationMs = 180) {
  if (cameraRaf) cancelAnimationFrame(cameraRaf);
  const startVp = { ...graph.value.viewport };
  const startAt = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - startAt) / durationMs);
    const ease = 1 - (1 - t) ** 3;
    graph.value.viewport = {
      x: startVp.x + (target.x - startVp.x) * ease,
      y: startVp.y + (target.y - startVp.y) * ease,
      zoom: startVp.zoom + (target.zoom - startVp.zoom) * ease
    };
    if (t < 1) {
      cameraRaf = requestAnimationFrame(step);
    } else {
      cameraRaf = 0;
    }
  };
  cameraRaf = requestAnimationFrame(step);
}

// Undo / redo history stack
const historyPast = ref<ZanWorkflowGraph[]>([]);
const historyFuture = ref<ZanWorkflowGraph[]>([]);
const MAX_HISTORY = 60;

function pushHistory() {
  historyPast.value.push(cloneGraph(graph.value));
  if (historyPast.value.length > MAX_HISTORY) historyPast.value.shift();
  historyFuture.value = [];
}

function undo() {
  if (historyPast.value.length === 0) return;
  historyFuture.value.push(cloneGraph(graph.value));
  graph.value = historyPast.value.pop()!;
  selectedNodeIds.value = new Set();
  selectedEdgeId.value = '';
}

function redo() {
  if (historyFuture.value.length === 0) return;
  historyPast.value.push(cloneGraph(graph.value));
  graph.value = historyFuture.value.pop()!;
  selectedNodeIds.value = new Set();
  selectedEdgeId.value = '';
}

// Interaction state
const spaceHeld = ref(false);
const panDrag = ref<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
const nodeDrag = ref<{
  startWorldX: number;
  startWorldY: number;
  origins: Map<string, { x: number; y: number }>;
  moved: boolean;
} | null>(null);
const marquee = ref<{ startX: number; startY: number; curX: number; curY: number } | null>(null);
const wiring = ref<{
  fromNode: string;
  fromPort: string;
  fromType: string;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
} | null>(null);

const hoveredPort = ref<{ nodeId: string; portId: string; dir: 'in' | 'out' } | null>(null);

// Grouped catalog for left sidebar
const filteredCatalogGroups = computed(() => {
  const kw = paletteSearch.value.trim().toLowerCase();
  const map = new Map<string, { key: string; label: string; items: WorkflowNodeTemplate[] }>();
  for (const item of catalog.value) {
    if (kw && !item.title.toLowerCase().includes(kw) && !item.subtitle.toLowerCase().includes(kw) && !item.type.toLowerCase().includes(kw)) {
      continue;
    }
    let grp = map.get(item.category);
    if (!grp) {
      grp = { key: item.category, label: item.categoryLabel || item.category, items: [] };
      map.set(item.category, grp);
    }
    grp.items.push(item);
  }
  return Array.from(map.values());
});

const selectedNode = computed<WorkflowNode | null>(() => {
  if (selectedNodeIds.value.size !== 1) return null;
  const [id] = Array.from(selectedNodeIds.value);
  return graph.value.nodes.find(n => n.id === id) || null;
});

const selectedEdge = computed<WorkflowEdge | null>(() => {
  if (!selectedEdgeId.value) return null;
  return graph.value.edges.find(e => e.id === selectedEdgeId.value) || null;
});

const selectedGroup = computed<WorkflowGroup | null>(() => {
  if (!selectedGroupId.value) return null;
  return graph.value.groups.find(g => g.id === selectedGroupId.value) || null;
});

const quickAddOptions = computed(() => {
  if (!quickAddPopup.value) return [];
  return filterCompatibleTemplates(catalog.value, quickAddPopup.value.fromType, quickAddPopup.value.keyword);
});

const collapsedView = computed(() => computeCollapsedGroupView(graph.value));

const visibleNodes = computed(() => {
  const hidden = collapsedView.value.hiddenNodeIds;
  const activeNodes = hidden.size > 0 ? graph.value.nodes.filter(n => !hidden.has(n.id)) : graph.value.nodes;
  if (activeNodes.length <= 120) return activeNodes;
  return activeNodes.filter(n => isNodeInViewport(n, graph.value.viewport, stageWidth.value, stageHeight.value, 220));
});

const nodeById = computed(() => {
  const m = new Map<string, WorkflowNode>();
  for (const n of graph.value.nodes) m.set(n.id, n);
  return m;
});

// Dot grid background synced with viewport pan/zoom
const stageGridStyle = computed(() => {
  const z = graph.value.viewport.zoom;
  const step = Math.max(10, 20 * z);
  const bx = ((graph.value.viewport.x % step) + step) % step;
  const by = ((graph.value.viewport.y % step) + step) % step;
  return {
    backgroundSize: `${step.toFixed(2)}px ${step.toFixed(2)}px`,
    backgroundPosition: `${bx.toFixed(2)}px ${by.toFixed(2)}px`
  };
});

const worldTransformStyle = computed(() => {
  const { x, y, zoom } = graph.value.viewport;
  return {
    transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${zoom})`
  };
});

const zoomPercent = computed(() => `${Math.round(graph.value.viewport.zoom * 100)}%`);

// Rendered SVG edges (with viewport AABB culling + collapsed group anchor redirection)
const renderedEdges = computed(() => {
  const cull = graph.value.edges.length > 120;
  const grpMap = collapsedView.value.nodeToCollapsedGroup;
  return graph.value.edges
    .map(edge => {
      const src = nodeById.value.get(edge.fromNode);
      const dst = nodeById.value.get(edge.toNode);
      if (!src || !dst) return null;
      const srcGrp = grpMap.get(edge.fromNode);
      const dstGrp = grpMap.get(edge.toNode);
      // 同一折叠分组内部的边隐藏
      if (srcGrp && dstGrp && srcGrp.id === dstGrp.id) return null;
      if (cull && !srcGrp && !dstGrp && !isEdgeInViewport(src, dst, graph.value.viewport, stageWidth.value, stageHeight.value, 240)) {
        return null;
      }
      const p1 = srcGrp ? { x: srcGrp.x + srcGrp.w, y: srcGrp.y + 21 } : getPortAnchor(src, 'out', edge.fromPort);
      const p2 = dstGrp ? { x: dstGrp.x, y: dstGrp.y + 21 } : getPortAnchor(dst, 'in', edge.toPort);
      const { d, midX, midY } = computeCubicEdgePath(p1.x, p1.y, p2.x, p2.y);
      const srcPort = findPort(src, 'out', edge.fromPort);
      const stroke = portTypeColor(srcPort?.dataType);
      return {
        edge,
        d,
        midX,
        midY,
        stroke,
        selected: selectedEdgeId.value === edge.id,
        spliceHighlight: spliceEdgeId.value === edge.id
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
});

const draftWirePath = computed(() => {
  if (!wiring.value) return '';
  return computeCubicEdgePath(wiring.value.startX, wiring.value.startY, wiring.value.curX, wiring.value.curY).d;
});

const marqueeStyle = computed(() => {
  if (!marquee.value) return {};
  const x = Math.min(marquee.value.startX, marquee.value.curX);
  const y = Math.min(marquee.value.startY, marquee.value.curY);
  const w = Math.abs(marquee.value.curX - marquee.value.startX);
  const h = Math.abs(marquee.value.curY - marquee.value.startY);
  return { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` };
});

// Minimap projection
const MINIMAP_W = 168;
const MINIMAP_H = 104;

const minimapData = computed(() => {
  const nodes = graph.value.nodes;
  let minX = 0;
  let minY = 0;
  let maxX = 1200;
  let maxY = 720;
  if (nodes.length > 0) {
    minX = Math.min(...nodes.map(n => n.x)) - 120;
    minY = Math.min(...nodes.map(n => n.y)) - 120;
    maxX = Math.max(...nodes.map(n => n.x + (n.w || DEFAULT_NODE_WIDTH))) + 120;
    maxY = Math.max(...nodes.map(n => n.y + estimateNodeHeight(n))) + 120;
  }
  const spanX = Math.max(400, maxX - minX);
  const spanY = Math.max(260, maxY - minY);
  const scale = Math.min(MINIMAP_W / spanX, MINIMAP_H / spanY);
  const items = nodes.map(n => ({
    id: n.id,
    x: (n.x - minX) * scale,
    y: (n.y - minY) * scale,
    w: Math.max(6, (n.w || DEFAULT_NODE_WIDTH) * scale),
    h: Math.max(4, estimateNodeHeight(n) * scale),
    color: n.color || 'rgb(var(--primary-color))',
    selected: selectedNodeIds.value.has(n.id)
  }));
  const stageW = stageRef.value?.clientWidth || 1000;
  const stageH = stageRef.value?.clientHeight || 600;
  const topLeft = screenToWorld(0, 0, graph.value.viewport);
  const botRight = screenToWorld(stageW, stageH, graph.value.viewport);
  const vpRect = {
    x: (topLeft.x - minX) * scale,
    y: (topLeft.y - minY) * scale,
    w: Math.max(12, (botRight.x - topLeft.x) * scale),
    h: Math.max(8, (botRight.y - topLeft.y) * scale)
  };
  return { minX, minY, scale, items, vpRect };
});

function getStageLocalPoint(ev: PointerEvent | WheelEvent | DragEvent): { x: number; y: number } {
  const rect = stageRef.value?.getBoundingClientRect();
  if (!rect) return { x: 0, y: 0 };
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
}

function fitToView(animate = true) {
  const el = stageRef.value;
  if (!el) return;
  stageWidth.value = el.clientWidth;
  stageHeight.value = el.clientHeight;
  const target = computeFitViewport(graph.value, el.clientWidth, el.clientHeight, 64);
  if (animate) animateViewportTo(target, 180);
  else graph.value.viewport = target;
}

function stepZoom(factor: number) {
  const el = stageRef.value;
  const cx = el ? el.clientWidth / 2 : 500;
  const cy = el ? el.clientHeight / 2 : 300;
  animateViewportTo(zoomAtPoint(graph.value.viewport, graph.value.viewport.zoom * factor, cx, cy), 130);
}

function resetZoom() {
  const el = stageRef.value;
  const cx = el ? el.clientWidth / 2 : 500;
  const cy = el ? el.clientHeight / 2 : 300;
  animateViewportTo(zoomAtPoint(graph.value.viewport, 1, cx, cy), 160);
}

function handleWheel(ev: WheelEvent) {
  ev.preventDefault();
  if (cameraRaf) {
    cancelAnimationFrame(cameraRaf);
    cameraRaf = 0;
  }
  const pt = getStageLocalPoint(ev);
  // 鼠标模式：纵向滚轮稳定缩放（避免 Windows 高精度鼠标被误判为触控板），仅横向 deltaX 或 Shift+滚轮平移；
  // 触控板模式：双指无 ctrlKey 平移，捏合（ctrlKey）缩放。
  const isTrackpadPan =
    wheelMode.value === 'trackpad'
      ? !ev.ctrlKey && !ev.metaKey
      : !ev.ctrlKey && !ev.metaKey && (Math.abs(ev.deltaX) > 0 || ev.shiftKey);
  if (isTrackpadPan) {
    const dx = ev.shiftKey && ev.deltaX === 0 ? ev.deltaY : ev.deltaX;
    const dy = ev.shiftKey && ev.deltaX === 0 ? 0 : ev.deltaY;
    graph.value.viewport.x -= dx;
    graph.value.viewport.y -= dy;
    return;
  }
  const factor = ev.deltaY < 0 ? 1.1 : 1 / 1.1;
  graph.value.viewport = zoomAtPoint(graph.value.viewport, graph.value.viewport.zoom * factor, pt.x, pt.y);
}

function handleQuickAddEnter() {
  const first = quickAddOptions.value[0];
  if (first) {
    createNodeFromQuickAdd(first.template, first.targetPortId);
  }
}

let inspectorUndoArmed = false;
function beginInspectorEdit() {
  if (!inspectorUndoArmed && !readOnly.value) {
    pushHistory();
    inspectorUndoArmed = true;
  }
}
function endInspectorEdit() {
  inspectorUndoArmed = false;
}

function handleStagePointerDown(ev: PointerEvent) {
  quickAddPopup.value = null;
  contextMenu.value = null;
  const pt = getStageLocalPoint(ev);
  selectedEdgeId.value = '';
  selectedGroupId.value = '';

  // Alt + 左键拖动：划断连线刀切手势
  if (ev.altKey && ev.button === 0 && !readOnly.value) {
    const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
    scissorLine.value = { x1: wpt.x, y1: wpt.y, x2: wpt.x, y2: wpt.y };
    return;
  }

  if (ev.button === 1 || spaceHeld.value || (!ev.shiftKey && ev.button === 0)) {
    if (!ev.shiftKey && ev.button === 0) {
      selectedNodeIds.value = new Set();
    }
    panDrag.value = {
      startX: ev.clientX,
      startY: ev.clientY,
      origX: graph.value.viewport.x,
      origY: graph.value.viewport.y
    };
    return;
  }
  if (ev.shiftKey && ev.button === 0) {
    marquee.value = { startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
  }
}

function openContextMenu(ev: MouseEvent, targetKind: 'stage' | 'node' | 'edge' | 'group', targetId = '') {
  ev.preventDefault();
  ev.stopPropagation();
  const rect = stageRef.value?.getBoundingClientRect();
  if (!rect) return;
  const sx = ev.clientX - rect.left;
  const sy = ev.clientY - rect.top;
  const wpt = screenToWorld(sx, sy, graph.value.viewport);
  if (targetKind === 'node' && !selectedNodeIds.value.has(targetId)) {
    selectedNodeIds.value = new Set([targetId]);
    selectedEdgeId.value = '';
    selectedGroupId.value = '';
  } else if (targetKind === 'edge') {
    selectedEdgeId.value = targetId;
    selectedNodeIds.value = new Set();
    selectedGroupId.value = '';
  } else if (targetKind === 'group') {
    selectedGroupId.value = targetId;
    selectedNodeIds.value = new Set();
    selectedEdgeId.value = '';
  }
  contextMenu.value = {
    screenX: Math.min(sx, Math.max(20, rect.width - 180)),
    screenY: Math.min(sy, Math.max(20, rect.height - 220)),
    worldX: wpt.x,
    worldY: wpt.y,
    targetKind,
    targetId
  };
}

function handleGroupPointerDown(ev: PointerEvent, grp: WorkflowGroup, mode: 'move' | 'resize') {
  if (ev.button !== 0 || readOnly.value) return;
  ev.stopPropagation();
  selectedGroupId.value = grp.id;
  selectedNodeIds.value = new Set();
  selectedEdgeId.value = '';
  const pt = getStageLocalPoint(ev);
  const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
  const childOrigins = new Map<string, { x: number; y: number }>();
  if (mode === 'move') {
    for (const n of graph.value.nodes) {
      const cx = n.x + (n.w || DEFAULT_NODE_WIDTH) / 2;
      const cy = n.y + estimateNodeHeight(n) / 2;
      if (cx >= grp.x && cx <= grp.x + grp.w && cy >= grp.y && cy <= grp.y + grp.h) {
        childOrigins.set(n.id, { x: n.x, y: n.y });
      }
    }
  }
  groupDrag.value = {
    groupId: grp.id,
    mode,
    startWorldX: wpt.x,
    startWorldY: wpt.y,
    origX: grp.x,
    origY: grp.y,
    origW: grp.w,
    origH: grp.h,
    childOrigins,
    moved: false
  };
}

function handleGroupSelected() {
  if (readOnly.value || selectedNodeIds.value.size === 0) return;
  const created = groupSelectedNodes(graph.value, selectedNodeIds.value);
  if (!created) return;
  pushHistory();
  graph.value.groups.push(created);
  selectedGroupId.value = created.id;
  contextMenu.value = null;
  window.$message?.success(`已创建分组：${created.title}`);
}

function handlePortHoverEnter(ev: PointerEvent, node: WorkflowNode, port: WorkflowPort, dir: 'in' | 'out') {
  hoveredPort.value = { nodeId: node.id, portId: port.id, dir };
  if (dir === 'in' && wiring.value && !isPortCompatibleTarget(node, port)) {
    const pt = getStageLocalPoint(ev);
    const reason =
      wiring.value.fromNode === node.id
        ? '不能连接到同一节点'
        : `${PORT_TYPE_META[wiring.value.fromType as keyof typeof PORT_TYPE_META]?.label || wiring.value.fromType} 不可接入 ${PORT_TYPE_META[port.dataType]?.label || port.dataType}`;
    wireWarning.value = { screenX: pt.x + 14, screenY: pt.y - 12, text: reason };
  }
}

function handlePortHoverLeave() {
  hoveredPort.value = null;
  wireWarning.value = null;
}

function createNodeFromQuickAdd(tpl: WorkflowNodeTemplate, targetPortId: string) {
  if (!quickAddPopup.value) return;
  const pop = quickAddPopup.value;
  quickAddPopup.value = null;
  pushHistory();
  const created = instantiateNode(tpl, pop.worldX, pop.worldY - 56, graph.value.nodes.length + 1);
  graph.value.nodes.push(created);
  const res = addEdgeSafe(
    graph.value,
    { fromNode: pop.fromNode, fromPort: pop.fromPort, toNode: created.id, toPort: targetPortId },
    { allowCycles: allowCycles.value }
  );
  if (res.ok) graph.value.edges = res.edges;
  selectedNodeIds.value = new Set([created.id]);
  selectedEdgeId.value = '';
}

function addDynamicOutputPort(node: WorkflowNode) {
  if (readOnly.value) return;
  pushHistory();
  const idx = node.outputs.length + 1;
  node.outputs.push({
    id: `branch_${idx}`,
    label: `分支 ${idx}`,
    dataType: node.outputs[0]?.dataType || 'flow',
    multiple: true
  });
}

function removeDynamicOutputPort(node: WorkflowNode, portId: string) {
  if (readOnly.value || node.outputs.length <= 1) return;
  pushHistory();
  node.outputs = node.outputs.filter(p => p.id !== portId);
  graph.value.edges = graph.value.edges.filter(e => !(e.fromNode === node.id && e.fromPort === portId));
}

async function copySelectionToClipboard() {
  const frag = extractClipboardFragment(graph.value, selectedNodeIds.value);
  if (!frag) return;
  const text = JSON.stringify(frag, null, 2);
  memoryClipboard = text;
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // fallback to in-memory clipboard
  }
  window.$message?.success(`已复制 ${frag.nodes.length} 个节点（可跨端粘贴到 Zan.Gui 桌面画布）`);
}

async function pasteFromClipboard(offsetX = 40, offsetY = 40) {
  if (readOnly.value) return;
  let text = memoryClipboard;
  try {
    const clip = await navigator.clipboard?.readText();
    if (clip && clip.trim().startsWith('{')) text = clip;
  } catch {
    // use memoryClipboard
  }
  if (!text) return;
  const pasted = pasteClipboardFragment(text, offsetX, offsetY, snapEnabled.value);
  if (!pasted) return;
  pushHistory();
  graph.value.nodes.push(...pasted.nodes);
  graph.value.edges.push(...pasted.edges);
  selectedNodeIds.value = new Set(pasted.nodes.map(n => n.id));
  selectedEdgeId.value = '';
  window.$message?.success(`已粘贴 ${pasted.nodes.length} 个节点`);
}

function handleNodePointerDown(ev: PointerEvent, node: WorkflowNode) {
  if (ev.button !== 0 || spaceHeld.value) return;
  ev.stopPropagation();
  selectedEdgeId.value = '';

  const nextSel = new Set(selectedNodeIds.value);
  if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
    if (nextSel.has(node.id)) nextSel.delete(node.id);
    else nextSel.add(node.id);
    selectedNodeIds.value = nextSel;
  } else if (!nextSel.has(node.id)) {
    selectedNodeIds.value = new Set([node.id]);
  }

  if (readOnly.value) return;
  const pt = getStageLocalPoint(ev);
  const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
  const origins = new Map<string, { x: number; y: number }>();
  for (const id of selectedNodeIds.value) {
    const target = nodeById.value.get(id);
    if (target) origins.set(id, { x: target.x, y: target.y });
  }
  nodeDrag.value = { startWorldX: wpt.x, startWorldY: wpt.y, origins, moved: false };
}

function handleOutputPortPointerDown(ev: PointerEvent, node: WorkflowNode, port: WorkflowPort) {
  if (readOnly.value || ev.button !== 0) return;
  ev.stopPropagation();
  const anchor = getPortAnchor(node, 'out', port.id);
  wiring.value = {
    fromNode: node.id,
    fromPort: port.id,
    fromType: port.dataType,
    startX: anchor.x,
    startY: anchor.y,
    curX: anchor.x,
    curY: anchor.y
  };
}

function handleInputPortPointerUp(ev: PointerEvent, node: WorkflowNode, port: WorkflowPort) {
  if (!wiring.value) return;
  ev.stopPropagation();
  const draft = wiring.value;
  wiring.value = null;
  const res = addEdgeSafe(
    graph.value,
    { fromNode: draft.fromNode, fromPort: draft.fromPort, toNode: node.id, toPort: port.id },
    { allowCycles: allowCycles.value }
  );
  if (!res.ok) {
    window.$message?.warning(res.reason || '无法建立连线');
    return;
  }
  pushHistory();
  graph.value.edges = res.edges;
}

function isPortCompatibleTarget(node: WorkflowNode, port: WorkflowPort): boolean {
  if (!wiring.value) return false;
  if (wiring.value.fromNode === node.id) return false;
  return canConnectPortTypes(wiring.value.fromType, port.dataType);
}

useEventListener(window, 'pointermove', (ev: PointerEvent) => {
  if (panDrag.value) {
    graph.value.viewport.x = panDrag.value.origX + (ev.clientX - panDrag.value.startX);
    graph.value.viewport.y = panDrag.value.origY + (ev.clientY - panDrag.value.startY);
    return;
  }
  if (scissorLine.value) {
    const pt = getStageLocalPoint(ev);
    const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
    scissorLine.value.x2 = wpt.x;
    scissorLine.value.y2 = wpt.y;
    return;
  }
  if (groupDrag.value) {
    const pt = getStageLocalPoint(ev);
    const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
    const dx = wpt.x - groupDrag.value.startWorldX;
    const dy = wpt.y - groupDrag.value.startWorldY;
    if (!groupDrag.value.moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
      pushHistory();
      groupDrag.value.moved = true;
    }
    const grp = graph.value.groups.find(g => g.id === groupDrag.value!.groupId);
    if (grp && groupDrag.value.moved) {
      if (groupDrag.value.mode === 'move') {
        const nextX = snapCoord(groupDrag.value.origX + dx, snapEnabled.value);
        const nextY = snapCoord(groupDrag.value.origY + dy, snapEnabled.value);
        const realDx = nextX - groupDrag.value.origX;
        const realDy = nextY - groupDrag.value.origY;
        grp.x = nextX;
        grp.y = nextY;
        for (const [nid, orig] of groupDrag.value.childOrigins.entries()) {
          const child = nodeById.value.get(nid);
          if (child) {
            child.x = orig.x + realDx;
            child.y = orig.y + realDy;
          }
        }
      } else {
        grp.w = Math.max(180, snapCoord(groupDrag.value.origW + dx, snapEnabled.value));
        grp.h = Math.max(120, snapCoord(groupDrag.value.origH + dy, snapEnabled.value));
      }
    }
    return;
  }
  if (nodeDrag.value) {
    const pt = getStageLocalPoint(ev);
    const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
    const dx = wpt.x - nodeDrag.value.startWorldX;
    const dy = wpt.y - nodeDrag.value.startWorldY;
    if (!nodeDrag.value.moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
      pushHistory();
      nodeDrag.value.moved = true;
    }
    if (nodeDrag.value.moved) {
      alignmentGuides.value = [];
      spliceEdgeId.value = '';
      if (nodeDrag.value.origins.size === 1) {
        const [[id, orig]] = Array.from(nodeDrag.value.origins.entries());
        const target = nodeById.value.get(id);
        if (target) {
          const rawX = orig.x + dx;
          const rawY = orig.y + dy;
          const smart = computeSmartSnap(target, rawX, rawY, graph.value.nodes, selectedNodeIds.value, 7);
          target.x = smart.snappedX ? smart.x : snapCoord(rawX, snapEnabled.value);
          target.y = smart.snappedY ? smart.y : snapCoord(rawY, snapEnabled.value);
          alignmentGuides.value = smart.guides;
          const splice = findSpliceableEdgeForNode(graph.value, target, 34);
          spliceEdgeId.value = splice ? splice.id : '';
        }
      } else {
        for (const [id, orig] of nodeDrag.value.origins.entries()) {
          const target = nodeById.value.get(id);
          if (target) {
            target.x = snapCoord(orig.x + dx, snapEnabled.value);
            target.y = snapCoord(orig.y + dy, snapEnabled.value);
          }
        }
      }
    }
    return;
  }
  if (wiring.value) {
    const pt = getStageLocalPoint(ev);
    const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
    wiring.value.curX = wpt.x;
    wiring.value.curY = wpt.y;
    return;
  }
  if (marquee.value) {
    const pt = getStageLocalPoint(ev);
    marquee.value.curX = pt.x;
    marquee.value.curY = pt.y;
  }
});

useEventListener(window, 'pointerup', (ev: PointerEvent) => {
  if (scissorLine.value) {
    const line = scissorLine.value;
    scissorLine.value = null;
    const crossed = findEdgesCrossedByLine(graph.value, line.x1, line.y1, line.x2, line.y2);
    if (crossed.length > 0) {
      pushHistory();
      const cutSet = new Set(crossed);
      graph.value.edges = graph.value.edges.filter(e => !cutSet.has(e.id));
      window.$message?.success(`已划断 ${crossed.length} 条连线`);
    }
  }
  if (nodeDrag.value && nodeDrag.value.moved && spliceEdgeId.value && nodeDrag.value.origins.size === 1) {
    const [nodeId] = Array.from(nodeDrag.value.origins.keys());
    const spliced = spliceNodeIntoEdge(graph.value, nodeId, spliceEdgeId.value);
    if (spliced.ok) {
      graph.value.edges = spliced.edges;
      window.$message?.success('节点已自动串入连线');
    }
  }
  if (wiring.value) {
    // 拖线落空到画布空白区：原地弹出只过滤兼容端口类型的快速建节点菜单
    const draft = wiring.value;
    wiring.value = null;
    wireWarning.value = null;
    const dist = Math.hypot(draft.curX - draft.startX, draft.curY - draft.startY);
    if (dist > 28 && stageRef.value) {
      const rect = stageRef.value.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      if (sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height) {
        quickAddPopup.value = {
          screenX: Math.min(sx, Math.max(20, rect.width - 230)),
          screenY: Math.min(sy, Math.max(20, rect.height - 240)),
          worldX: draft.curX,
          worldY: draft.curY,
          fromNode: draft.fromNode,
          fromPort: draft.fromPort,
          fromType: draft.fromType,
          keyword: ''
        };
      }
    }
  }
  if (marquee.value) {
    const x1 = Math.min(marquee.value.startX, marquee.value.curX);
    const y1 = Math.min(marquee.value.startY, marquee.value.curY);
    const x2 = Math.max(marquee.value.startX, marquee.value.curX);
    const y2 = Math.max(marquee.value.startY, marquee.value.curY);
    const w1 = screenToWorld(x1, y1, graph.value.viewport);
    const w2 = screenToWorld(x2, y2, graph.value.viewport);
    const hit = new Set<string>();
    for (const n of graph.value.nodes) {
      const nw = n.w || DEFAULT_NODE_WIDTH;
      const nh = estimateNodeHeight(n);
      if (n.x + nw >= w1.x && n.x <= w2.x && n.y + nh >= w1.y && n.y <= w2.y) {
        hit.add(n.id);
      }
    }
    selectedNodeIds.value = hit;
    marquee.value = null;
  }
  alignmentGuides.value = [];
  spliceEdgeId.value = '';
  panDrag.value = null;
  nodeDrag.value = null;
  groupDrag.value = null;
});

function addNodeFromTemplate(tpl: WorkflowNodeTemplate, worldX?: number, worldY?: number) {
  if (readOnly.value) return;
  const el = stageRef.value;
  let x = worldX;
  let y = worldY;
  if (x === undefined || y === undefined) {
    const center = screenToWorld((el?.clientWidth || 900) / 2, (el?.clientHeight || 540) / 2, graph.value.viewport);
    const jitter = (graph.value.nodes.length % 5) * 28;
    x = center.x - DEFAULT_NODE_WIDTH / 2 + jitter;
    y = center.y - 80 + jitter;
  }
  pushHistory();
  const created = instantiateNode(tpl, x, y, graph.value.nodes.length + 1);
  graph.value.nodes.push(created);
  selectedNodeIds.value = new Set([created.id]);
  selectedEdgeId.value = '';
}

function handlePaletteDragStart(ev: DragEvent, tpl: WorkflowNodeTemplate) {
  ev.dataTransfer?.setData('application/zan-workflow-node', tpl.type);
}

function handleStageDrop(ev: DragEvent) {
  const type = ev.dataTransfer?.getData('application/zan-workflow-node');
  if (!type) return;
  const tpl = catalog.value.find(c => c.type === type);
  if (!tpl) return;
  const pt = getStageLocalPoint(ev);
  const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
  addNodeFromTemplate(tpl, wpt.x - DEFAULT_NODE_WIDTH / 2, wpt.y - 24);
}

function deleteSelected(stitch = false) {
  if (readOnly.value) return;
  contextMenu.value = null;
  if (selectedGroupId.value) {
    pushHistory();
    graph.value.groups = graph.value.groups.filter(g => g.id !== selectedGroupId.value);
    selectedGroupId.value = '';
    return;
  }
  if (selectedEdgeId.value) {
    pushHistory();
    graph.value.edges = graph.value.edges.filter(e => e.id !== selectedEdgeId.value);
    selectedEdgeId.value = '';
    return;
  }
  if (selectedNodeIds.value.size === 0) return;
  pushHistory();
  if (stitch) {
    const res = deleteNodesWithStitch(graph.value, selectedNodeIds.value);
    graph.value.nodes = res.nodes;
    graph.value.edges = res.edges;
    if (res.stitchedCount > 0) {
      window.$message?.success(`已缝合重连 ${res.stitchedCount} 条上下游连线`);
    }
  } else {
    const removed = selectedNodeIds.value;
    graph.value.nodes = graph.value.nodes.filter(n => !removed.has(n.id));
    graph.value.edges = graph.value.edges.filter(e => !removed.has(e.fromNode) && !removed.has(e.toNode));
  }
  selectedNodeIds.value = new Set();
}

function duplicateSelected() {
  if (readOnly.value || selectedNodeIds.value.size === 0) return;
  pushHistory();
  const nextSel = new Set<string>();
  const copies: WorkflowNode[] = [];
  for (const id of selectedNodeIds.value) {
    const src = nodeById.value.get(id);
    if (!src) continue;
    const copy = JSON.parse(JSON.stringify(src)) as WorkflowNode;
    copy.id = `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    copy.x = snapCoord(src.x + 40, snapEnabled.value);
    copy.y = snapCoord(src.y + 40, snapEnabled.value);
    copy.status = 'idle';
    copy.progress = 0;
    copies.push(copy);
    nextSel.add(copy.id);
  }
  graph.value.nodes.push(...copies);
  selectedNodeIds.value = nextSel;
}

function handleAutoLayout() {
  if (readOnly.value) return;
  pushHistory();
  graph.value.nodes = autoLayoutDag(graph.value);
  nextTick(() => fitToView());
}

function handleSwitchScenario(key: string) {
  activeScenario.value = key;
  pushHistory();
  graph.value = createScenarioPreset(key);
  selectedNodeIds.value = new Set();
  selectedEdgeId.value = '';
  nextTick(() => fitToView());
}

function handleMinimapClick(ev: MouseEvent) {
  const el = ev.currentTarget as HTMLElement | null;
  if (!el || !stageRef.value) return;
  const rect = el.getBoundingClientRect();
  const mx = ev.clientX - rect.left;
  const my = ev.clientY - rect.top;
  const worldX = mx / minimapData.value.scale + minimapData.value.minX;
  const worldY = my / minimapData.value.scale + minimapData.value.minY;
  const z = graph.value.viewport.zoom;
  animateViewportTo(
    {
      x: Math.round(stageRef.value.clientWidth / 2 - worldX * z),
      y: Math.round(stageRef.value.clientHeight / 2 - worldY * z),
      zoom: z
    },
    160
  );
}

async function handleSave() {
  if (saving.value) return;
  saving.value = true;
  try {
    const payload = cloneGraph(graph.value);
    if (props.conf?.saveUrl) {
      const res = await request({ url: props.conf.saveUrl, method: 'post', data: payload });
      if (res?.error) {
        window.$message?.error((res.error as any)?.message || '保存工作流失败');
        return;
      }
      window.$message?.success('工作流已保存到服务端');
      return;
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(payload.name || 'workflow').replace(/[\\/:*?"<>|]+/g, '_')}.zanflow.json`;
    a.click();
    URL.revokeObjectURL(url);
    window.$message?.success('已导出 .zanflow.json（可与 Zan.Gui 桌面端互通）');
  } finally {
    saving.value = false;
  }
}

function triggerImportFile() {
  fileInputRef.value?.click();
}

async function handleImportFile(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    pushHistory();
    graph.value = normalizeWorkflowGraph(raw);
    selectedNodeIds.value = new Set();
    selectedEdgeId.value = '';
    nextTick(() => fitToView());
    window.$message?.success(`已导入工作流：${graph.value.name}`);
  } catch {
    window.$message?.error('无效的 .zanflow.json 文件');
  } finally {
    input.value = '';
  }
}

let runCancelled = false;
let runAbortCtrl: AbortController | null = null;

function applySseEventToGraph(evt: ReturnType<typeof parseSseChunk>['events'][number]) {
  if (!evt.nodeId) return;
  const node = nodeById.value.get(evt.nodeId);
  if (!node) return;
  node.status = evt.status;
  node.progress = evt.progress;
  node.durationMs = evt.durationMs;
  if (evt.cacheHit) {
    node.preview = { kind: 'text', value: '缓存命中 · 0ms' };
  } else if (evt.error) {
    node.preview = { kind: 'text', value: evt.error };
  } else if (evt.preview) {
    node.preview = { kind: 'text', value: evt.preview };
  }
  for (const e of graph.value.edges) {
    if (e.toNode === evt.nodeId) {
      e.animated = evt.status === 'running';
    }
  }
}

async function handleRun() {
  if (running.value) {
    runCancelled = true;
    runAbortCtrl?.abort();
    runAbortCtrl = null;
    running.value = false;
    return;
  }
  runCancelled = false;
  running.value = true;

  for (const n of graph.value.nodes) {
    n.status = 'idle';
    n.progress = 0;
    n.durationMs = 0;
  }
  for (const e of graph.value.edges) e.animated = false;

  if (props.conf?.runUrl) {
    runAbortCtrl = new AbortController();
    try {
      const resp = await fetch(props.conf.runUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
        body: JSON.stringify(cloneGraph(graph.value)),
        signal: runAbortCtrl.signal
      });
      if (!resp.ok) {
        window.$message?.error(`工作流运行失败（HTTP ${resp.status}）`);
        return;
      }
      const ctype = resp.headers.get('content-type') || '';
      if (ctype.includes('text/event-stream') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let cacheHits = 0;
        while (!runCancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const parsed = parseSseChunk(buf);
          buf = parsed.rest;
          for (const evt of parsed.events) {
            if (evt.cacheHit) cacheHits += 1;
            applySseEventToGraph(evt);
          }
        }
        if (!runCancelled) {
          window.$message?.success(
            cacheHits > 0 ? `服务端流式执行完成（${cacheHits} 个节点命中缓存）` : '服务端流式执行完成'
          );
        }
      } else {
        window.$message?.success('服务端已受理并完成工作流执行');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        window.$message?.error(err?.message || '工作流运行失败');
      }
    } finally {
      for (const e of graph.value.edges) e.animated = false;
      runAbortCtrl = null;
      running.value = false;
    }
    return;
  }

  // 本地拓扑流式试跑（带节点级哈希缓存：未改动上游自动命中缓存秒跳过）
  const layers = topologicalLayers(graph.value.nodes, graph.value.edges);
  const resolvedKeys = new Map<string, string>();
  let cacheHits = 0;

  for (const layer of layers) {
    if (runCancelled) break;
    const layerSet = new Set(layer);
    const toCompute: Array<{ node: WorkflowNode; key: string }> = [];

    for (const id of layer) {
      const node = nodeById.value.get(id);
      if (!node) continue;
      const upstream: Record<string, string> = {};
      for (const e of graph.value.edges) {
        if (e.toNode === id) {
          upstream[`${e.toPort}<-${e.fromNode}.${e.fromPort}`] = resolvedKeys.get(e.fromNode) || '';
        }
      }
      const key = computeNodeCacheKey(node, upstream);
      resolvedKeys.set(id, key);
      const cached = runCache.value.get(id);
      if (cached && cached.cacheKey === key) {
        cacheHits += 1;
        node.status = 'done';
        node.progress = 100;
        node.durationMs = 0;
        node.preview = { kind: 'text', value: `缓存命中 · 0ms` };
      } else {
        node.status = 'running';
        node.progress = 35;
        toCompute.push({ node, key });
      }
    }

    if (toCompute.length > 0) {
      for (const e of graph.value.edges) {
        e.animated = layerSet.has(e.toNode);
      }
      await new Promise(resolve => setTimeout(resolve, 320));
      if (runCancelled) break;
      for (const { node, key } of toCompute) {
        node.status = 'done';
        node.progress = 100;
        node.durationMs = 90 + Math.floor(Math.random() * 180);
        const val = `已完成（${node.durationMs}ms）`;
        node.preview = { kind: 'text', value: val };
        runCache.value.set(node.id, { cacheKey: key, durationMs: node.durationMs, previewValue: val });
      }
    }
  }
  for (const e of graph.value.edges) e.animated = false;
  running.value = false;
  if (!runCancelled) {
    window.$message?.success(
      cacheHits > 0 ? `工作流试跑完成（${cacheHits} 个节点命中缓存跳过）` : '工作流试跑完成'
    );
  }
}

function clearRunCache() {
  runCache.value.clear();
  window.$message?.info('已清空节点运行缓存');
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

useEventListener(window, 'keydown', (ev: KeyboardEvent) => {
  if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return;
  if (isEditableTarget(ev.target) && !((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's')) return;
  if (!stageRef.value?.offsetParent || !isTopLayer() || document.querySelector('.n-modal, .n-dialog, .n-drawer')) return;
  if (ev.code === 'Space') {
    spaceHeld.value = true;
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
    handleSaveShortcut(ev, handleSave);
    return;
  }
  if (ev.key === 'Escape') {
    quickAddPopup.value = null;
    contextMenu.value = null;
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    undo();
  } else if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === 'y' || (ev.shiftKey && ev.key.toLowerCase() === 'z'))) {
    ev.preventDefault();
    redo();
  } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') {
    ev.preventDefault();
    duplicateSelected();
  } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'g') {
    ev.preventDefault();
    handleGroupSelected();
  } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c') {
    ev.preventDefault();
    void copySelectionToClipboard();
  } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'v') {
    ev.preventDefault();
    void pasteFromClipboard();
  } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
    ev.preventDefault();
    deleteSelected(ev.shiftKey);
  } else if (!ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 'f') {
    ev.preventDefault();
    fitToView(true);
  } else if (ev.shiftKey && ev.key.toLowerCase() === 'a') {
    ev.preventDefault();
    showPalette.value = true;
  }
});

useEventListener(window, 'keyup', (ev: KeyboardEvent) => {
  if (ev.code === 'Space') spaceHeld.value = false;
});

watch(
  () => props.conf?.graph,
  next => {
    if (next) {
      graph.value = normalizeWorkflowGraph(next);
      nextTick(() => fitToView());
    }
  }
);

let stageResizeObs: ResizeObserver | null = null;

onMounted(async () => {
  if (stageRef.value && typeof ResizeObserver !== 'undefined') {
    stageResizeObs = new ResizeObserver(entries => {
      for (const entry of entries) {
        stageWidth.value = entry.contentRect.width || stageWidth.value;
        stageHeight.value = entry.contentRect.height || stageHeight.value;
      }
    });
    stageResizeObs.observe(stageRef.value);
  }
  if (props.conf?.dataUrl) {
    try {
      const res = await request<Partial<ZanWorkflowGraph>>({ url: props.conf.dataUrl, method: 'get' });
      if (!res?.error && res?.data) {
        graph.value = normalizeWorkflowGraph(res.data);
      }
    } catch {
      // Fallback to initial preset
    }
  }
  await nextTick();
  fitToView(false);
});

onBeforeUnmount(() => {
  runCancelled = true;
  runAbortCtrl?.abort();
  stageResizeObs?.disconnect();
  stageResizeObs = null;
  if (cameraRaf) cancelAnimationFrame(cameraRaf);
});

const scenarioOptions = [
  { label: 'AI 视频剪辑管线', value: 'ai-video' },
  { label: 'AI Agent / RAG 编排', value: 'ai-agent' },
  { label: 'IoT 设备规则流转', value: 'iot-rule' }
];
</script>

<template>
  <div class="wf-shell">
    <!-- 顶部工程工具栏 -->
    <header class="wf-topbar">
      <div class="flex min-w-0 items-center gap-10px">
        <NButton size="small" quaternary @click="showPalette = !showPalette">
          {{ showPalette ? '收起节点库' : '节点库' }}
        </NButton>
        <input
          v-model="graph.name"
          class="wf-title-input"
          :readonly="readOnly"
          aria-label="工作流名称"
        />
        <NSelect
          v-if="!conf?.dataUrl"
          :value="activeScenario"
          :options="scenarioOptions"
          size="small"
          style="width: 176px"
          @update:value="handleSwitchScenario"
        />
      </div>

      <div class="flex items-center gap-6px">
        <NTooltip trigger="hover">
          <template #trigger>
            <NButton size="small" quaternary :disabled="historyPast.length === 0" @click="undo">撤销</NButton>
          </template>
          Ctrl+Z
        </NTooltip>
        <NTooltip trigger="hover">
          <template #trigger>
            <NButton size="small" quaternary :disabled="historyFuture.length === 0" @click="redo">重做</NButton>
          </template>
          Ctrl+Y
        </NTooltip>
        <NButton size="small" quaternary :disabled="readOnly || selectedNodeIds.size === 0" @click="handleGroupSelected">
          编组
        </NButton>
        <NButton size="small" quaternary :disabled="readOnly" @click="handleAutoLayout">自动整理</NButton>
        <NButton size="small" :type="snapEnabled ? 'primary' : 'default'" quaternary @click="snapEnabled = !snapEnabled">
          {{ snapEnabled ? '网格吸附: 开' : '网格吸附: 关' }}
        </NButton>
        <NButton size="small" quaternary @click="wheelMode = wheelMode === 'mouse' ? 'trackpad' : 'mouse'">
          {{ wheelMode === 'mouse' ? '滚轮: 缩放' : '触控板: 平移' }}
        </NButton>
        <NButton size="small" quaternary @click="triggerImportFile">导入</NButton>
        <input ref="fileInputRef" type="file" accept=".json,.zanflow.json" class="hidden" @change="handleImportFile" />
        <NButton size="small" :loading="saving" @click="handleSave">保存 / 导出</NButton>
        <NTooltip v-if="runCache.size > 0" trigger="hover">
          <template #trigger>
            <NButton size="small" quaternary @click="clearRunCache">清缓存({{ runCache.size }})</NButton>
          </template>
          再次运行时未变动上游节点自动命中缓存跳过
        </NTooltip>
        <NButton size="small" :type="running ? 'error' : 'primary'" @click="handleRun">
          {{ running ? '停止' : '运行试跑' }}
        </NButton>
        <NButton size="small" quaternary @click="showInspector = !showInspector">
          {{ showInspector ? '收起属性' : '属性' }}
        </NButton>
      </div>
    </header>

    <div class="wf-body">
      <!-- 左侧节点目录 -->
      <aside v-if="showPalette" class="wf-palette">
        <div class="p-10px pb-6px">
          <NInput v-model:value="paletteSearch" size="small" clearable placeholder="搜索节点类型..." />
        </div>
        <div class="wf-palette-scroll">
          <div v-for="grp in filteredCatalogGroups" :key="grp.key" class="mb-12px">
            <div class="mb-6px px-4px text-11px font-600 uppercase tracking-0.04em opacity-55">
              {{ grp.label }}
            </div>
            <div class="flex flex-col gap-6px">
              <button
                v-for="tpl in grp.items"
                :key="tpl.type"
                type="button"
                class="wf-palette-item"
                draggable="true"
                @dragstart="handlePaletteDragStart($event, tpl)"
                @click="addNodeFromTemplate(tpl)"
              >
                <span class="wf-palette-dot" :style="{ backgroundColor: tpl.color || 'rgb(var(--primary-color))' }" />
                <div class="min-w-0 flex-1 text-left">
                  <div class="truncate text-12.5px font-600">{{ tpl.title }}</div>
                  <div class="truncate text-11px opacity-60">{{ tpl.subtitle }}</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </aside>

      <!-- 中央无限画布 -->
      <main
        ref="stageRef"
        class="wf-stage"
        :class="{ 'is-panning': Boolean(panDrag) || spaceHeld, 'is-cutting': Boolean(scissorLine), 'is-lod': lodOverview }"
        :style="stageGridStyle"
        @wheel="handleWheel"
        @pointerdown="handleStagePointerDown"
        @contextmenu="openContextMenu($event, 'stage')"
        @dragover.prevent
        @drop.prevent="handleStageDrop"
      >
        <div class="wf-world" :style="worldTransformStyle">
          <!-- 分组框层（支持拖拽整组移动、右下角缩放与双击折叠） -->
          <div
            v-for="grp in graph.groups"
            :key="grp.id"
            class="wf-group"
            :class="{ 'is-selected': selectedGroupId === grp.id, 'is-collapsed': grp.collapsed }"
            :style="{
              left: `${grp.x}px`,
              top: `${grp.y}px`,
              width: `${grp.w}px`,
              height: grp.collapsed ? '42px' : `${grp.h}px`,
              borderColor: selectedGroupId === grp.id ? 'rgb(var(--primary-color))' : grp.color || 'rgb(var(--primary-color) / 0.32)'
            }"
            @contextmenu="openContextMenu($event, 'group', grp.id)"
          >
            <div
              class="wf-group-title"
              :style="{ color: grp.color || 'rgb(var(--primary-color))' }"
              @pointerdown="handleGroupPointerDown($event, grp, 'move')"
              @dblclick.stop="grp.collapsed = !grp.collapsed"
            >
              <span>{{ grp.collapsed ? '▸ ' : '▾ ' }}{{ grp.title }}</span>
            </div>
            <div
              v-if="!grp.collapsed && !readOnly"
              class="wf-group-resize"
              title="拖拽调整分组尺寸"
              @pointerdown="handleGroupPointerDown($event, grp, 'resize')"
            />
          </div>

          <!-- SVG 贝塞尔连线、智能对齐参考线与 Alt 划断轨迹 -->
          <svg class="wf-edges-svg" aria-hidden="true">
            <g v-for="item in renderedEdges" :key="item.edge.id">
              <path
                :d="item.d"
                class="wf-edge-hit"
                @pointerdown.stop="selectedEdgeId = item.edge.id; selectedNodeIds = new Set(); selectedGroupId = ''"
                @contextmenu="openContextMenu($event, 'edge', item.edge.id)"
              />
              <path
                :d="item.d"
                class="wf-edge-path"
                :class="{ 'is-selected': item.selected || item.spliceHighlight, 'is-animated': item.edge.animated, 'is-splice': item.spliceHighlight }"
                :style="{ stroke: item.selected || item.spliceHighlight ? 'rgb(var(--primary-color))' : item.stroke }"
              />
              <g v-if="item.edge.label && !lodOverview" :transform="`translate(${item.midX}, ${item.midY})`">
                <rect :x="-Math.max(24, item.edge.label.length * 6 + 10)" y="-10" :width="Math.max(48, item.edge.label.length * 12 + 20)" height="20" rx="10" class="wf-edge-label-bg" />
                <text text-anchor="middle" dominant-baseline="central" class="wf-edge-label-text">
                  {{ item.edge.label }}
                </text>
              </g>
            </g>

            <!-- 拖拽中的临时连线 -->
            <path
              v-if="wiring && draftWirePath"
              :d="draftWirePath"
              class="wf-edge-draft"
              :style="{ stroke: portTypeColor(wiring.fromType) }"
            />

            <!-- 智能对齐参考线 -->
            <line
              v-for="(g, gi) in alignmentGuides"
              :key="`guide_${gi}`"
              :x1="g.axis === 'x' ? g.coord : g.from"
              :y1="g.axis === 'y' ? g.coord : g.from"
              :x2="g.axis === 'x' ? g.coord : g.to"
              :y2="g.axis === 'y' ? g.coord : g.to"
              class="wf-align-guide"
            />

            <!-- Alt 划断连线轨迹 -->
            <line
              v-if="scissorLine"
              :x1="scissorLine.x1"
              :y1="scissorLine.y1"
              :x2="scissorLine.x2"
              :y2="scissorLine.y2"
              class="wf-scissor-line"
            />
          </svg>

          <!-- HTML 节点卡片层（大图视口虚拟化 + 缩放 <45% LOD 概览） -->
          <div
            v-for="node in visibleNodes"
            :key="node.id"
            class="wf-node"
            :class="{
              'is-selected': selectedNodeIds.has(node.id),
              'is-running': node.status === 'running',
              'is-done': node.status === 'done',
              'is-error': node.status === 'error'
            }"
            :style="{
              left: `${node.x}px`,
              top: `${node.y}px`,
              width: `${node.w || DEFAULT_NODE_WIDTH}px`,
              '--node-accent': node.color || 'rgb(var(--primary-color))'
            }"
            @pointerdown="handleNodePointerDown($event, node)"
            @contextmenu="openContextMenu($event, 'node', node.id)"
          >
            <div class="wf-node-head" @dblclick.stop="node.collapsed = !node.collapsed">
              <span class="wf-node-accent-bar" />
              <div class="min-w-0 flex-1">
                <div class="truncate text-13px font-600">{{ node.title }}</div>
                <div v-if="node.subtitle" class="truncate text-11px opacity-60">{{ node.subtitle }}</div>
              </div>
              <NTag
                v-if="node.status && node.status !== 'idle'"
                size="tiny"
                :bordered="false"
                :type="node.status === 'done' ? 'success' : node.status === 'error' ? 'error' : 'info'"
              >
                {{ node.status === 'running' ? '运行中' : node.status === 'done' ? `${node.durationMs || 0}ms` : '错误' }}
              </NTag>
            </div>

            <div v-if="!node.collapsed" class="wf-node-body">
              <div class="wf-ports-grid">
                <!-- 输入端口 -->
                <div class="wf-ports-col">
                  <div
                    v-for="port in node.inputs"
                    :key="port.id"
                    class="wf-port-row is-in"
                    :class="{
                      'is-compatible': isPortCompatibleTarget(node, port),
                      'is-dimmed': Boolean(wiring) && !isPortCompatibleTarget(node, port)
                    }"
                    @pointerenter="handlePortHoverEnter($event, node, port, 'in')"
                    @pointerleave="handlePortHoverLeave"
                    @pointerup="handleInputPortPointerUp($event, node, port)"
                  >
                    <span
                      class="wf-port-dot is-in"
                      :style="{ borderColor: portTypeColor(port.dataType), backgroundColor: isPortCompatibleTarget(node, port) ? portTypeColor(port.dataType) : undefined }"
                      :title="`${port.label} (${PORT_TYPE_META[port.dataType]?.label || port.dataType})`"
                    />
                    <span class="truncate text-11.5px opacity-82">{{ port.label }}</span>
                  </div>
                </div>

                <!-- 输出端口 -->
                <div class="wf-ports-col items-end">
                  <div
                    v-for="port in node.outputs"
                    :key="port.id"
                    class="wf-port-row is-out"
                    @pointerdown="handleOutputPortPointerDown($event, node, port)"
                  >
                    <span class="truncate text-11.5px opacity-82">{{ port.label }}</span>
                    <span
                      class="wf-port-dot is-out"
                      :style="{ borderColor: portTypeColor(port.dataType), backgroundColor: portTypeColor(port.dataType) }"
                      :title="`${port.label} (${PORT_TYPE_META[port.dataType]?.label || port.dataType})`"
                    />
                  </div>
                </div>
              </div>

              <!-- 节点运行进度或输出预览 -->
              <div v-if="node.status === 'running'" class="wf-node-progress">
                <div class="wf-node-progress-bar" :style="{ width: `${node.progress || 40}%` }" />
              </div>
              <div v-else-if="node.preview && (node.preview.value || node.preview.imageUrl)" class="wf-node-preview">
                <img v-if="node.preview.kind === 'image' && node.preview.imageUrl" :src="node.preview.imageUrl" class="max-h-76px w-full rounded-4px object-cover" />
                <span v-else class="truncate text-11px tabular-nums opacity-75">{{ node.preview.value }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Shift 框选矩形 -->
        <div v-if="marquee" class="wf-marquee" :style="marqueeStyle" />

        <!-- 连线不兼容即时提示气泡 -->
        <div
          v-if="wireWarning"
          class="wf-wire-warn"
          :style="{ left: `${wireWarning.screenX}px`, top: `${wireWarning.screenY}px` }"
        >
          {{ wireWarning.text }}
        </div>

        <!-- 拖线落空快捷创建兼容节点菜单 -->
        <div
          v-if="quickAddPopup"
          class="wf-quick-add"
          :style="{ left: `${quickAddPopup.screenX}px`, top: `${quickAddPopup.screenY}px` }"
          @pointerdown.stop
        >
          <div class="mb-6px flex items-center justify-between text-11px font-600 opacity-70">
            <span>连接兼容节点 ({{ PORT_TYPE_META[quickAddPopup.fromType as keyof typeof PORT_TYPE_META]?.label || quickAddPopup.fromType }})</span>
            <button type="button" class="cursor-pointer border-0 bg-transparent text-inherit opacity-60 hover:opacity-100" @click="quickAddPopup = null">✕</button>
          </div>
          <NInput
            v-model:value="quickAddPopup.keyword"
            size="tiny"
            placeholder="筛选兼容节点，回车创建..."
            autofocus
            @keydown.enter.prevent="handleQuickAddEnter"
          />
          <div class="mt-6px max-h-180px overflow-y-auto">
            <button
              v-for="opt in quickAddOptions"
              :key="opt.template.type"
              type="button"
              class="wf-quick-item"
              @click="createNodeFromQuickAdd(opt.template, opt.targetPortId)"
            >
              <span class="wf-palette-dot" :style="{ backgroundColor: opt.template.color || 'rgb(var(--primary-color))' }" />
              <span class="truncate text-12px font-500">{{ opt.template.title }}</span>
            </button>
            <div v-if="quickAddOptions.length === 0" class="py-8px text-center text-11.5px opacity-55">
              无匹配兼容节点
            </div>
          </div>
        </div>

        <!-- 右键上下文菜单 -->
        <div
          v-if="contextMenu"
          class="wf-ctx-menu"
          :style="{ left: `${contextMenu.screenX}px`, top: `${contextMenu.screenY}px` }"
          @pointerdown.stop
        >
          <template v-if="contextMenu.targetKind === 'node'">
            <button type="button" class="wf-ctx-item" @click="duplicateSelected(); contextMenu = null">复制节点 (Ctrl+D)</button>
            <button type="button" class="wf-ctx-item" @click="copySelectionToClipboard(); contextMenu = null">跨端复制 (Ctrl+C)</button>
            <button type="button" class="wf-ctx-item" @click="handleGroupSelected()">编组选中节点 (Ctrl+G)</button>
            <button type="button" class="wf-ctx-item" @click="deleteSelected(true)">缝合删除 (Shift+Del)</button>
            <button type="button" class="wf-ctx-item is-danger" @click="deleteSelected(false)">删除节点 (Del)</button>
          </template>
          <template v-else-if="contextMenu.targetKind === 'edge'">
            <button type="button" class="wf-ctx-item is-danger" @click="deleteSelected(false)">断开连线 (Del)</button>
          </template>
          <template v-else-if="contextMenu.targetKind === 'group'">
            <button type="button" class="wf-ctx-item is-danger" @click="deleteSelected(false)">解散分组 (Del)</button>
          </template>
          <template v-else>
            <button type="button" class="wf-ctx-item" @click="pasteFromClipboard(40, 40); contextMenu = null">粘贴节点 (Ctrl+V)</button>
            <button type="button" class="wf-ctx-item" @click="handleAutoLayout(); contextMenu = null">一键拓扑整理</button>
            <button type="button" class="wf-ctx-item" @click="fitToView(true); contextMenu = null">适配视口 (F)</button>
          </template>
        </div>

        <!-- 左下角视口缩放 HUD -->
        <div class="wf-hud" @pointerdown.stop>
          <NButtonGroup size="tiny">
            <NButton @click="stepZoom(1 / 1.15)">−</NButton>
            <NButton class="tabular-nums" @click="resetZoom">{{ zoomPercent }}</NButton>
            <NButton @click="stepZoom(1.15)">+</NButton>
            <NButton @click="fitToView(true)">适应</NButton>
          </NButtonGroup>
          <span class="text-11px opacity-55 lt-md:hidden">Alt+划断边 · 拖线落空建节点 · Shift+Del 缝合删 · Ctrl+G 编组</span>
        </div>

        <!-- 右下角交互式小地图 -->
        <div class="wf-minimap" title="点击跳转视口" @pointerdown.stop @click="handleMinimapClick">
          <svg :width="MINIMAP_W" :height="MINIMAP_H">
            <rect
              v-for="item in minimapData.items"
              :key="item.id"
              :x="item.x"
              :y="item.y"
              :width="item.w"
              :height="item.h"
              rx="2"
              :fill="item.selected ? 'rgb(var(--primary-color))' : item.color"
              :opacity="item.selected ? 0.95 : 0.45"
            />
            <rect
              :x="minimapData.vpRect.x"
              :y="minimapData.vpRect.y"
              :width="minimapData.vpRect.w"
              :height="minimapData.vpRect.h"
              rx="2"
              fill="rgb(var(--primary-color) / 0.08)"
              stroke="rgb(var(--primary-color))"
              stroke-width="1"
            />
          </svg>
        </div>
      </main>

      <!-- 右侧属性检查器 -->
      <aside v-if="showInspector" class="wf-inspector">
        <template v-if="selectedNode">
          <div class="wf-inspector-head">
            <span class="text-13px font-600">节点属性</span>
            <NButton size="tiny" type="error" quaternary :disabled="readOnly" @click="deleteSelected(false)">删除</NButton>
          </div>
          <div class="wf-inspector-body" @focusin="beginInspectorEdit" @focusout="endInspectorEdit">
            <label class="wf-field">
              <span class="wf-field-label">节点名称</span>
              <NInput v-model:value="selectedNode.title" size="small" :disabled="readOnly" />
            </label>
            <label class="wf-field">
              <span class="wf-field-label">副标题说明</span>
              <NInput v-model:value="selectedNode.subtitle" size="small" :disabled="readOnly" />
            </label>

            <div v-if="selectedNode.paramSchema && selectedNode.paramSchema.length > 0" class="mt-10px border-t border-black/8 pt-10px dark:border-white/10">
              <div class="mb-8px text-11.5px font-600 opacity-65">节点参数</div>
              <div v-for="field in selectedNode.paramSchema" :key="field.key" class="wf-field">
                <span class="wf-field-label">{{ field.label }}</span>
                <NSelect
                  v-if="field.kind === 'select'"
                  v-model:value="selectedNode.params[field.key]"
                  size="small"
                  :options="field.options || []"
                  :disabled="readOnly"
                />
                <NInputNumber
                  v-else-if="field.kind === 'number'"
                  v-model:value="selectedNode.params[field.key]"
                  size="small"
                  :min="field.min"
                  :max="field.max"
                  :step="field.step || 1"
                  :disabled="readOnly"
                />
                <NSwitch
                  v-else-if="field.kind === 'boolean'"
                  v-model:value="selectedNode.params[field.key]"
                  size="small"
                  :disabled="readOnly"
                />
                <NInput
                  v-else-if="field.kind === 'textarea'"
                  v-model:value="selectedNode.params[field.key]"
                  type="textarea"
                  :autosize="{ minRows: 2, maxRows: 5 }"
                  size="small"
                  :placeholder="field.placeholder"
                  :disabled="readOnly"
                />
                <NInput
                  v-else
                  v-model:value="selectedNode.params[field.key]"
                  size="small"
                  :placeholder="field.placeholder"
                  :disabled="readOnly"
                />
              </div>
            </div>

            <div class="mt-10px border-t border-black/8 pt-10px dark:border-white/10">
              <div class="mb-6px flex items-center justify-between">
                <span class="text-11.5px font-600 opacity-65">输出端口 ({{ selectedNode.outputs.length }})</span>
                <NButton size="tiny" quaternary :disabled="readOnly" @click="addDynamicOutputPort(selectedNode)">+ 分支</NButton>
              </div>
              <div v-for="op in selectedNode.outputs" :key="op.id" class="mb-4px flex items-center justify-between gap-6px text-12px">
                <NInput v-model:value="op.label" size="tiny" :disabled="readOnly" />
                <NButton v-if="selectedNode.outputs.length > 1" size="tiny" quaternary type="error" :disabled="readOnly" @click="removeDynamicOutputPort(selectedNode, op.id)">✕</NButton>
              </div>
            </div>

            <div class="mt-10px border-t border-black/8 pt-10px text-11.5px opacity-65 tabular-nums dark:border-white/10">
              坐标：({{ Math.round(selectedNode.x) }}, {{ Math.round(selectedNode.y) }}) · 类型：{{ selectedNode.type }}
            </div>
          </div>
        </template>

        <template v-else-if="selectedEdge">
          <div class="wf-inspector-head">
            <span class="text-13px font-600">连线属性</span>
            <NButton size="tiny" type="error" quaternary :disabled="readOnly" @click="deleteSelected(false)">断开</NButton>
          </div>
          <div class="wf-inspector-body" @focusin="beginInspectorEdit" @focusout="endInspectorEdit">
            <label class="wf-field">
              <span class="wf-field-label">分支/条件标签</span>
              <NInput v-model:value="selectedEdge.label" size="small" placeholder="例如：score >= 0.85" :disabled="readOnly" />
            </label>
            <div class="text-11.5px opacity-65">
              {{ selectedEdge.fromNode }}.{{ selectedEdge.fromPort }} → {{ selectedEdge.toNode }}.{{ selectedEdge.toPort }}
            </div>
          </div>
        </template>

        <template v-else-if="selectedGroup">
          <div class="wf-inspector-head">
            <span class="text-13px font-600">分组属性</span>
            <NButton size="tiny" type="error" quaternary :disabled="readOnly" @click="deleteSelected(false)">解散</NButton>
          </div>
          <div class="wf-inspector-body" @focusin="beginInspectorEdit" @focusout="endInspectorEdit">
            <label class="wf-field">
              <span class="wf-field-label">分组名称</span>
              <NInput v-model:value="selectedGroup.title" size="small" :disabled="readOnly" />
            </label>
            <div class="flex items-center justify-between py-4px text-12px">
              <span class="opacity-70">折叠状态</span>
              <NSwitch v-model:value="selectedGroup.collapsed" size="small" :disabled="readOnly" />
            </div>
          </div>
        </template>

        <template v-else>
          <div class="wf-inspector-head">
            <span class="text-13px font-600">画布概览</span>
          </div>
          <div class="wf-inspector-body text-12.5px">
            <div class="flex justify-between py-4px tabular-nums">
              <span class="opacity-65">节点数量</span>
              <span class="font-600">{{ graph.nodes.length }}</span>
            </div>
            <div class="flex justify-between py-4px tabular-nums">
              <span class="opacity-65">连线数量</span>
              <span class="font-600">{{ graph.edges.length }}</span>
            </div>
            <div class="flex justify-between py-4px tabular-nums">
              <span class="opacity-65">当前缩放</span>
              <span class="font-600">{{ zoomPercent }}</span>
            </div>
            <div class="mt-12px border-t border-black/8 pt-10px dark:border-white/10">
              <div class="mb-6px text-11.5px font-600 opacity-65">端口数据类型色标</div>
              <div class="flex flex-wrap gap-6px">
                <span
                  v-for="(meta, key) in PORT_TYPE_META"
                  :key="key"
                  class="inline-flex items-center gap-5px rounded-full border border-black/8 px-8px py-2px text-11px dark:border-white/12"
                >
                  <span class="h-7px w-7px rounded-full" :style="{ backgroundColor: meta.color }" />
                  {{ meta.label }}
                </span>
              </div>
            </div>
            <p class="mt-14px text-11.5px leading-1.6 opacity-60">
              点选节点编辑参数；从右侧实心输出口拖拽至左侧兼容输入口连线；支持 Ctrl+Z/Y 撤销重做、Ctrl+D 复制、Delete 删除与 .zanflow.json 跨端互通。
            </p>
          </div>
        </template>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.wf-shell {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 150px);
  min-height: 540px;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid rgb(var(--base-text-color) / 0.1);
  background: rgb(var(--container-bg-color));
  color: rgb(var(--base-text-color));
}

.wf-topbar {
  height: 46px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px;
  border-bottom: 1px solid rgb(var(--base-text-color) / 0.09);
  background: rgb(var(--container-bg-color));
}

.wf-title-input {
  width: 210px;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 13.5px;
  font-weight: 600;
  background: transparent;
  color: rgb(var(--base-text-color));
  outline: none;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.wf-title-input:hover,
.wf-title-input:focus {
  border-color: rgb(var(--base-text-color) / 0.16);
  background: rgb(var(--base-text-color) / 0.03);
}

.wf-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.wf-palette {
  width: 224px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid rgb(var(--base-text-color) / 0.09);
  background: rgb(var(--container-bg-color));
}

.wf-palette-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 6px 10px 12px;
}

.wf-palette-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid rgb(var(--base-text-color) / 0.09);
  background: rgb(var(--base-text-color) / 0.02);
  color: rgb(var(--base-text-color));
  cursor: grab;
  transition: border-color 0.14s ease, background-color 0.14s ease, transform 0.12s ease;
}

.wf-palette-item:hover {
  border-color: rgb(var(--primary-color) / 0.42);
  background: rgb(var(--primary-color) / 0.06);
}

.wf-palette-item:active {
  transform: scale(0.985);
}

.wf-palette-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
}

.wf-stage {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  user-select: none;
  cursor: grab;
  background-color: rgb(var(--layout-bg-color));
  background-image: radial-gradient(rgb(var(--base-text-color) / 0.14) 1px, transparent 1px);
}

.wf-stage.is-panning {
  cursor: grabbing;
}

.wf-world {
  position: absolute;
  left: 0;
  top: 0;
  width: 0;
  height: 0;
  transform-origin: 0 0;
}

.wf-group {
  position: absolute;
  border-radius: 12px;
  border: 1px dashed;
  background: rgb(var(--primary-color) / 0.04);
  pointer-events: none;
}

.wf-group-title {
  padding: 6px 12px;
  font-size: 11.5px;
  font-weight: 600;
  opacity: 0.85;
}

.wf-edges-svg {
  position: absolute;
  left: 0;
  top: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  pointer-events: none;
}

.wf-edge-hit {
  fill: none;
  stroke: transparent;
  stroke-width: 14px;
  pointer-events: stroke;
  cursor: pointer;
}

.wf-edge-path {
  fill: none;
  stroke-width: 2px;
  stroke-linecap: round;
  transition: stroke-width 0.12s ease;
}

.wf-edge-path.is-selected {
  stroke-width: 3px;
}

.wf-edge-path.is-animated {
  stroke-dasharray: 6 4;
  animation: wf-flow 0.6s linear infinite;
}

.wf-edge-draft {
  fill: none;
  stroke-width: 2px;
  stroke-dasharray: 5 4;
  pointer-events: none;
}

.wf-edge-label-bg {
  fill: rgb(var(--container-bg-color));
  stroke: rgb(var(--base-text-color) / 0.14);
  stroke-width: 1px;
}

.wf-edge-label-text {
  font-size: 10.5px;
  fill: rgb(var(--base-text-color));
}

@keyframes wf-flow {
  from {
    stroke-dashoffset: 20;
  }
  to {
    stroke-dashoffset: 0;
  }
}

.wf-node {
  position: absolute;
  border-radius: 10px;
  border: 1px solid rgb(var(--base-text-color) / 0.12);
  background: rgb(var(--container-bg-color));
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
  cursor: move;
  transition: box-shadow 0.14s ease, border-color 0.14s ease;
}

:global(.dark) .wf-node {
  border-color: rgba(255, 255, 255, 0.12);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.34);
}

.wf-node.is-selected {
  border-color: rgb(var(--primary-color));
  box-shadow:
    0 0 0 2px rgb(var(--primary-color) / 0.24),
    0 8px 24px rgba(15, 23, 42, 0.12);
}

.wf-node.is-running {
  border-color: rgb(var(--primary-color));
}

.wf-node.is-done {
  border-color: rgba(22, 163, 74, 0.5);
}

.wf-node-head {
  height: 44px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px 0 12px;
  border-bottom: 1px solid rgb(var(--base-text-color) / 0.07);
  position: relative;
}

.wf-node-accent-bar {
  position: absolute;
  left: 0;
  top: 8px;
  bottom: 8px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--node-accent, rgb(var(--primary-color)));
}

.wf-node-body {
  padding: 8px 0 10px;
}

.wf-ports-grid {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.wf-ports-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.wf-port-row {
  height: 26px;
  display: flex;
  align-items: center;
  gap: 6px;
  position: relative;
  padding: 0 10px;
}

.wf-port-row.is-out {
  justify-content: flex-end;
  cursor: crosshair;
}

.wf-port-row.is-dimmed {
  opacity: 0.35;
}

.wf-port-dot {
  position: absolute;
  width: 11px;
  height: 11px;
  border-radius: 999px;
  border: 2px solid;
  background: rgb(var(--container-bg-color));
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.wf-port-dot.is-in {
  left: -6px;
}

.wf-port-dot.is-out {
  right: -6px;
}

.wf-port-row:hover .wf-port-dot,
.wf-port-row.is-compatible .wf-port-dot {
  transform: scale(1.28);
  box-shadow: 0 0 0 3px rgb(var(--primary-color) / 0.22);
}

.wf-node-progress {
  margin: 6px 10px 0;
  height: 4px;
  border-radius: 999px;
  overflow: hidden;
  background: rgb(var(--base-text-color) / 0.08);
}

.wf-node-progress-bar {
  height: 100%;
  background: rgb(var(--primary-color));
  transition: width 0.2s ease;
}

.wf-node-preview {
  margin: 6px 10px 0;
  padding: 5px 8px;
  border-radius: 6px;
  background: rgb(var(--base-text-color) / 0.04);
  border: 1px solid rgb(var(--base-text-color) / 0.07);
}

.wf-marquee {
  position: absolute;
  border: 1px solid rgb(var(--primary-color));
  background: rgb(var(--primary-color) / 0.1);
  border-radius: 4px;
  pointer-events: none;
}

.wf-hud {
  position: absolute;
  left: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 8px;
  border-radius: 8px;
  border: 1px solid rgb(var(--base-text-color) / 0.1);
  background: color-mix(in srgb, rgb(var(--container-bg-color)) 92%, transparent);
  backdrop-filter: blur(8px);
}

.wf-minimap {
  position: absolute;
  right: 12px;
  bottom: 12px;
  padding: 4px;
  border-radius: 8px;
  border: 1px solid rgb(var(--base-text-color) / 0.12);
  background: color-mix(in srgb, rgb(var(--container-bg-color)) 90%, transparent);
  backdrop-filter: blur(8px);
  cursor: pointer;
}

.wf-inspector {
  width: 268px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid rgb(var(--base-text-color) / 0.09);
  background: rgb(var(--container-bg-color));
}

.wf-inspector-head {
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  border-bottom: 1px solid rgb(var(--base-text-color) / 0.08);
}

.wf-inspector-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
}

.wf-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
}

.wf-field-label {
  font-size: 11.5px;
  opacity: 0.72;
}

.wf-stage.is-cutting {
  cursor: crosshair;
}

.wf-stage.is-lod .wf-node-body,
.wf-stage.is-lod .wf-node-head .opacity-60 {
  opacity: 0.12;
  pointer-events: none;
}

.wf-group.is-selected {
  box-shadow: 0 0 0 2px rgb(var(--primary-color) / 0.25);
}

.wf-group-title {
  pointer-events: auto;
  cursor: grab;
  user-select: none;
}

.wf-group-resize {
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
  pointer-events: auto;
  border-right: 2px solid rgb(var(--primary-color) / 0.55);
  border-bottom: 2px solid rgb(var(--primary-color) / 0.55);
  border-radius: 0 0 6px 0;
}

.wf-edge-path.is-splice {
  stroke-width: 3.8;
  stroke-dasharray: 6 4;
}

.wf-align-guide {
  stroke: rgb(var(--primary-color));
  stroke-width: 1;
  stroke-dasharray: 4 3;
  opacity: 0.85;
}

.wf-scissor-line {
  stroke: #ef4444;
  stroke-width: 2.2;
  stroke-dasharray: 5 4;
  stroke-linecap: round;
}

.wf-wire-warn {
  position: absolute;
  z-index: 30;
  pointer-events: none;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 11.5px;
  color: #fff;
  background: #dc2626;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.wf-quick-add,
.wf-ctx-menu {
  position: absolute;
  z-index: 35;
  width: 218px;
  padding: 8px;
  border-radius: 9px;
  border: 1px solid rgb(var(--base-text-color) / 0.14);
  background: rgb(var(--container-bg-color));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.18);
}

.wf-ctx-menu {
  width: 184px;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.wf-quick-item,
.wf-ctx-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.wf-quick-item:hover,
.wf-ctx-item:hover {
  background: rgb(var(--primary-color) / 0.1);
}

.wf-ctx-item.is-danger {
  color: #dc2626;
}
</style>

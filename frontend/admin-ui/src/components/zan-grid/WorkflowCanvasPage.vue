<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useEventListener } from '@vueuse/core';
import WorkflowTopBar from './workflow/WorkflowTopBar.vue';
import WorkflowNodePalette from './workflow/WorkflowNodePalette.vue';
import WorkflowInspectorPanel from './workflow/WorkflowInspectorPanel.vue';
import WorkflowStageOverlays from './workflow/WorkflowStageOverlays.vue';
import WorkflowEdgeLayer from './workflow/WorkflowEdgeLayer.vue';
import WorkflowNodeCard from './workflow/WorkflowNodeCard.vue';
import { useWorkflowHistory } from './workflow/useWorkflowHistory';
import { useWorkflowPersistence } from './workflow/useWorkflowPersistence';
import { useWorkflowRunner } from './workflow/useWorkflowRunner';
import { useWorkflowShortcuts } from './workflow/useWorkflowShortcuts';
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
  zoomAtPoint
} from './workflow/workflow-engine';
import {
  computeCollapsedGroupView,
  computeSmartSnap,
  deleteNodesWithStitch,
  filterCompatibleTemplates,
  findEdgesCrossedByLine,
  findSpliceableEdgeForNode,
  groupSelectedNodes,
  isEdgeInViewport,
  isLodOverview,
  isNodeInViewport,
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

const {
  historyPast,
  historyFuture,
  pushHistory,
  undo,
  redo,
  beginInspectorEdit,
  endInspectorEdit,
  copySelectionToClipboard,
  pasteFromClipboard
} = useWorkflowHistory({
  graph,
  selectedNodeIds,
  selectedEdgeId,
  readOnly,
  snapEnabled
});

// Interaction state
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

const { saving, handleSave, handleImportFile } = useWorkflowPersistence({
  graph,
  selectedNodeIds,
  selectedEdgeId,
  pushHistory,
  fitToView,
  getSaveUrl: () => props.conf?.saveUrl
});

const { running, runCache, handleRun, clearRunCache, stopRun } = useWorkflowRunner({
  graph,
  nodeById,
  getRunUrl: () => props.conf?.runUrl
});

const { spaceHeld } = useWorkflowShortcuts({
  stageRef,
  onSave: handleSave,
  onEscape: () => {
    quickAddPopup.value = null;
    contextMenu.value = null;
  },
  onUndo: undo,
  onRedo: redo,
  onDuplicate: duplicateSelected,
  onGroup: handleGroupSelected,
  onCopy: copySelectionToClipboard,
  onPaste: pasteFromClipboard,
  onDelete: deleteSelected,
  onFitToView: () => fitToView(true),
  onShowPalette: () => {
    showPalette.value = true;
  }
});

function handleSelectEdge(edgeId: string) {
  selectedEdgeId.value = edgeId;
  selectedNodeIds.value = new Set();
  selectedGroupId.value = '';
}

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
  stopRun();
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
    <WorkflowTopBar
      v-model:name="graph.name"
      :read-only="readOnly"
      :show-palette="showPalette"
      :show-inspector="showInspector"
      :show-scenario-select="!conf?.dataUrl"
      :active-scenario="activeScenario"
      :scenario-options="scenarioOptions"
      :can-undo="historyPast.length > 0"
      :can-redo="historyFuture.length > 0"
      :can-group="selectedNodeIds.size > 0"
      :snap-enabled="snapEnabled"
      :wheel-mode="wheelMode"
      :saving="saving"
      :running="running"
      :run-cache-size="runCache.size"
      @toggle-palette="showPalette = !showPalette"
      @toggle-inspector="showInspector = !showInspector"
      @switch-scenario="handleSwitchScenario"
      @undo="undo"
      @redo="redo"
      @group-selected="handleGroupSelected"
      @auto-layout="handleAutoLayout"
      @toggle-snap="snapEnabled = !snapEnabled"
      @toggle-wheel-mode="wheelMode = wheelMode === 'mouse' ? 'trackpad' : 'mouse'"
      @import-file="handleImportFile"
      @save="handleSave"
      @clear-run-cache="clearRunCache"
      @run="handleRun"
    />

    <div class="wf-body">
      <!-- 左侧节点目录 -->
      <WorkflowNodePalette
        v-if="showPalette"
        v-model:search="paletteSearch"
        :groups="filteredCatalogGroups"
        @drag-start="handlePaletteDragStart"
        @add-node="addNodeFromTemplate"
      />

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

          <WorkflowEdgeLayer
            :edges="renderedEdges"
            :lod-overview="lodOverview"
            :draft-wire-path="wiring ? draftWirePath : ''"
            :draft-wire-stroke="wiring ? portTypeColor(wiring.fromType) : ''"
            :alignment-guides="alignmentGuides"
            :scissor-line="scissorLine"
            @select-edge="handleSelectEdge"
            @edge-contextmenu="(ev, edgeId) => openContextMenu(ev, 'edge', edgeId)"
          />

          <!-- HTML 节点卡片层（大图视口虚拟化 + 缩放 <45% LOD 概览） -->
          <WorkflowNodeCard
            v-for="node in visibleNodes"
            :key="node.id"
            :node="node"
            :selected="selectedNodeIds.has(node.id)"
            :is-wiring="Boolean(wiring)"
            :is-port-compatible="isPortCompatibleTarget"
            @node-pointerdown="handleNodePointerDown"
            @node-contextmenu="(ev, nodeId) => openContextMenu(ev, 'node', nodeId)"
            @toggle-collapse="n => (n.collapsed = !n.collapsed)"
            @port-hover-enter="handlePortHoverEnter"
            @port-hover-leave="handlePortHoverLeave"
            @input-port-pointerup="handleInputPortPointerUp"
            @output-port-pointerdown="handleOutputPortPointerDown"
          />
        </div>

        <WorkflowStageOverlays
          :marquee-visible="Boolean(marquee)"
          :marquee-style="marqueeStyle"
          :wire-warning="wireWarning"
          :quick-add-popup="quickAddPopup"
          :quick-add-options="quickAddOptions"
          :context-menu="contextMenu"
          :zoom-percent="zoomPercent"
          :minimap-width="MINIMAP_W"
          :minimap-height="MINIMAP_H"
          :minimap-data="minimapData"
          @close-quick-add="quickAddPopup = null"
          @update-quick-add-keyword="val => quickAddPopup && (quickAddPopup.keyword = val)"
          @quick-add-enter="handleQuickAddEnter"
          @create-node-from-quick-add="createNodeFromQuickAdd"
          @close-context-menu="contextMenu = null"
          @duplicate-selected="duplicateSelected"
          @copy-selection="copySelectionToClipboard"
          @group-selected="handleGroupSelected"
          @delete-selected="deleteSelected"
          @paste-from-clipboard="pasteFromClipboard(40, 40)"
          @auto-layout="handleAutoLayout"
          @step-zoom="stepZoom"
          @reset-zoom="resetZoom"
          @fit-to-view="fitToView(true)"
          @minimap-click="handleMinimapClick"
        />
      </main>

      <!-- 右侧属性检查器 -->
      <WorkflowInspectorPanel
        v-if="showInspector"
        :selected-node="selectedNode"
        :selected-edge="selectedEdge"
        :selected-group="selectedGroup"
        :node-count="graph.nodes.length"
        :edge-count="graph.edges.length"
        :zoom-percent="zoomPercent"
        :read-only="readOnly"
        @begin-edit="beginInspectorEdit"
        @end-edit="endInspectorEdit"
        @delete="deleteSelected"
        @add-output-port="addDynamicOutputPort"
        @remove-output-port="removeDynamicOutputPort"
      />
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

.wf-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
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

.wf-stage.is-cutting {
  cursor: crosshair;
}

.wf-stage.is-lod :deep(.wf-node-body),
.wf-stage.is-lod :deep(.wf-node-head .opacity-60) {
  opacity: 0.12;
  pointer-events: none;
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

.wf-group.is-selected {
  box-shadow: 0 0 0 2px rgb(var(--primary-color) / 0.25);
}

.wf-group-title {
  padding: 6px 12px;
  font-size: 11.5px;
  font-weight: 600;
  opacity: 0.85;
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
</style>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import WorkflowTopBar from './workflow/WorkflowTopBar.vue';
import WorkflowNodePalette from './workflow/WorkflowNodePalette.vue';
import WorkflowInspectorPanel from './workflow/WorkflowInspectorPanel.vue';
import WorkflowStageOverlays from './workflow/WorkflowStageOverlays.vue';
import WorkflowEdgeLayer from './workflow/WorkflowEdgeLayer.vue';
import WorkflowNodeCard from './workflow/WorkflowNodeCard.vue';
import { useWorkflowHistory } from './workflow/useWorkflowHistory';
import { useWorkflowPersistence } from './workflow/useWorkflowPersistence';
import { useWorkflowPointerInteraction } from './workflow/useWorkflowPointerInteraction';
import { useWorkflowRunner } from './workflow/useWorkflowRunner';
import { useWorkflowShortcuts } from './workflow/useWorkflowShortcuts';
import { MINIMAP_H, MINIMAP_W, useWorkflowViewport } from './workflow/useWorkflowViewport';
import { request } from '@/service/request';
import type {
  WorkflowEdge,
  WorkflowGroup,
  WorkflowNode,
  WorkflowNodeTemplate,
  WorkflowPageConf,
  ZanWorkflowGraph
} from './workflow/workflow-types';
import {
  DEFAULT_NODE_WIDTH,
  addEdgeSafe,
  autoLayoutDag,
  computeCubicEdgePath,
  createDefaultNodeCatalog,
  createScenarioPreset,
  findPort,
  getPortAnchor,
  instantiateNode,
  normalizeWorkflowGraph,
  portTypeColor,
  screenToWorld,
  snapCoord
} from './workflow/workflow-engine';
import {
  computeCollapsedGroupView,
  deleteNodesWithStitch,
  filterCompatibleTemplates,
  groupSelectedNodes,
  isEdgeInViewport,
  isNodeInViewport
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

const selectedNodeIds = ref<Set<string>>(new Set());
const selectedEdgeId = ref<string>('');
const selectedGroupId = ref<string>('');

const {
  stageWidth,
  stageHeight,
  lodOverview,
  stageGridStyle,
  worldTransformStyle,
  zoomPercent,
  minimapData,
  getStageLocalPoint,
  fitToView,
  stepZoom,
  resetZoom,
  handleWheel,
  handleMinimapClick,
  observeStageResize
} = useWorkflowViewport({
  stageRef,
  graph,
  selectedNodeIds,
  wheelMode
});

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

const nodeById = computed(() => {
  const m = new Map<string, WorkflowNode>();
  for (const n of graph.value.nodes) m.set(n.id, n);
  return m;
});

const spaceHeldRef = ref(false);

const {
  alignmentGuides,
  spliceEdgeId,
  scissorLine,
  quickAddPopup,
  contextMenu,
  wireWarning,
  panDrag,
  marquee,
  wiring,
  draftWirePath,
  marqueeStyle,
  isPortCompatibleTarget,
  handleStagePointerDown,
  openContextMenu,
  handleGroupPointerDown,
  handleNodePointerDown,
  handleOutputPortPointerDown,
  handleInputPortPointerUp,
  handlePortHoverEnter,
  handlePortHoverLeave
} = useWorkflowPointerInteraction({
  stageRef,
  graph,
  nodeById,
  selectedNodeIds,
  selectedEdgeId,
  selectedGroupId,
  readOnly,
  allowCycles,
  snapEnabled,
  getStageLocalPoint,
  getSpaceHeld: () => spaceHeldRef.value,
  pushHistory
});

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

function handleQuickAddEnter() {
  const first = quickAddOptions.value[0];
  if (first) createNodeFromQuickAdd(first.template, first.targetPortId);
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

watch(spaceHeld, val => {
  spaceHeldRef.value = val;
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

onMounted(async () => {
  observeStageResize();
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

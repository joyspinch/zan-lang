import { computed, nextTick, type ComputedRef, type Ref } from 'vue';
import type {
  WorkflowEdge,
  WorkflowGroup,
  WorkflowNode,
  WorkflowNodeTemplate,
  ZanWorkflowGraph
} from './core/workflow-types';
import {
  DEFAULT_NODE_WIDTH,
  addEdgeSafe,
  autoLayoutDag,
  createScenarioPreset,
  instantiateNode,
  screenToWorld
} from './core/workflow-engine';
import {
  computeCollapsedGroupView,
  deleteNodesWithStitch,
  filterCompatibleTemplates,
  groupSelectedNodes,
  isNodeInViewport
} from './core/workflow-interactions';
import {
  buildRenderedEdges,
  cloneSelectedNodes,
  createDynamicOutputPort,
  groupCatalogTemplates
} from './core/workflow-graph-actions-helpers';

export interface UseWorkflowGraphActionsOptions<TContextMenu = unknown> {
  stageRef: Ref<HTMLElement | null>;
  stageWidth: Ref<number>;
  stageHeight: Ref<number>;
  graph: Ref<ZanWorkflowGraph>;
  nodeById: ComputedRef<Map<string, WorkflowNode>>;
  catalog: ComputedRef<WorkflowNodeTemplate[]>;
  paletteSearch: Ref<string>;
  activeScenario: Ref<string>;
  readOnly: ComputedRef<boolean>;
  allowCycles: ComputedRef<boolean>;
  snapEnabled: Ref<boolean>;
  selectedNodeIds: Ref<Set<string>>;
  selectedEdgeId: Ref<string>;
  selectedGroupId: Ref<string>;
  spliceEdgeId: Ref<string>;
  quickAddPopup: Ref<{
    fromNode: string;
    fromPort: string;
    fromType: string;
    worldX: number;
    worldY: number;
    screenX: number;
    screenY: number;
    keyword: string;
  } | null>;
  contextMenu: Ref<TContextMenu | null>;
  getStageLocalPoint: (ev: DragEvent) => { x: number; y: number };
  pushHistory: () => void;
  fitToView: (animate?: boolean) => void;
}

export function useWorkflowGraphActions<TContextMenu = unknown>(options: UseWorkflowGraphActionsOptions<TContextMenu>) {
  const {
    stageRef,
    stageWidth,
    stageHeight,
    graph,
    nodeById,
    catalog,
    paletteSearch,
    activeScenario,
    readOnly,
    allowCycles,
    snapEnabled,
    selectedNodeIds,
    selectedEdgeId,
    selectedGroupId,
    spliceEdgeId,
    quickAddPopup,
    contextMenu,
    getStageLocalPoint,
    pushHistory,
    fitToView
  } = options;

  const filteredCatalogGroups = computed(() => groupCatalogTemplates(catalog.value, paletteSearch.value));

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

  const renderedEdges = computed(() =>
    buildRenderedEdges({
      graph: graph.value,
      nodeById: nodeById.value,
      nodeToCollapsedGroup: collapsedView.value.nodeToCollapsedGroup,
      viewport: graph.value.viewport,
      stageWidth: stageWidth.value,
      stageHeight: stageHeight.value,
      selectedEdgeId: selectedEdgeId.value,
      spliceEdgeId: spliceEdgeId.value
    })
  );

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

  function addDynamicOutputPort(node: WorkflowNode) {
    if (readOnly.value) return;
    pushHistory();
    node.outputs.push(createDynamicOutputPort(node));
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
    const { copies, nextSelectedIds } = cloneSelectedNodes(nodeById.value, selectedNodeIds.value, snapEnabled.value);
    graph.value.nodes.push(...copies);
    selectedNodeIds.value = nextSelectedIds;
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

  function handleSelectEdge(edgeId: string) {
    selectedEdgeId.value = edgeId;
    selectedNodeIds.value = new Set();
    selectedGroupId.value = '';
  }

  return {
    filteredCatalogGroups,
    selectedNode,
    selectedEdge,
    selectedGroup,
    quickAddOptions,
    visibleNodes,
    renderedEdges,
    createNodeFromQuickAdd,
    handleQuickAddEnter,
    handleGroupSelected,
    addDynamicOutputPort,
    removeDynamicOutputPort,
    addNodeFromTemplate,
    handlePaletteDragStart,
    handleStageDrop,
    deleteSelected,
    duplicateSelected,
    handleAutoLayout,
    handleSwitchScenario,
    handleSelectEdge
  };
}

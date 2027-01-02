import { computed, ref, type ComputedRef, type Ref } from 'vue';
import { useEventListener } from '@vueuse/core';
import type {
  AlignmentGuide,
  WorkflowGroup,
  WorkflowNode,
  WorkflowPort,
  ZanWorkflowGraph
} from './core/workflow-types';
import {
  addEdgeSafe,
  canConnectPortTypes,
  computeCubicEdgePath,
  getPortAnchor,
  screenToWorld,
  snapCoord
} from './core/workflow-engine';
import {
  computeSmartSnap,
  findEdgesCrossedByLine,
  findSpliceableEdgeForNode,
  spliceNodeIntoEdge
} from './core/workflow-interactions';
import {
  clampPopupPosition,
  collectGroupChildOrigins,
  findNodesInMarquee,
  formatMarqueeStyle,
  formatPortIncompatibilityReason
} from './core/workflow-pointer-helpers';

export interface QuickAddPopupState {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  fromNode: string;
  fromPort: string;
  fromType: string;
  keyword: string;
}

export interface ContextMenuState {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  targetKind: 'stage' | 'node' | 'edge' | 'group';
  targetId: string;
}

export interface UseWorkflowPointerInteractionOptions {
  stageRef: Ref<HTMLElement | null>;
  graph: Ref<ZanWorkflowGraph>;
  nodeById: ComputedRef<Map<string, WorkflowNode>>;
  selectedNodeIds: Ref<Set<string>>;
  selectedEdgeId: Ref<string>;
  selectedGroupId: Ref<string>;
  readOnly: ComputedRef<boolean>;
  allowCycles: ComputedRef<boolean>;
  snapEnabled: Ref<boolean>;
  getStageLocalPoint: (ev: PointerEvent | WheelEvent | DragEvent) => { x: number; y: number };
  getSpaceHeld: () => boolean;
  pushHistory: () => void;
}

export function useWorkflowPointerInteraction(options: UseWorkflowPointerInteractionOptions) {
  const {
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
    getSpaceHeld,
    pushHistory
  } = options;

  const alignmentGuides = ref<AlignmentGuide[]>([]);
  const spliceEdgeId = ref<string>('');
  const scissorLine = ref<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const quickAddPopup = ref<QuickAddPopupState | null>(null);
  const contextMenu = ref<ContextMenuState | null>(null);
  const wireWarning = ref<{ screenX: number; screenY: number; text: string } | null>(null);
  const hoveredPort = ref<{ nodeId: string; portId: string; dir: 'in' | 'out' } | null>(null);

  const panDrag = ref<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const nodeDrag = ref<{
    startWorldX: number;
    startWorldY: number;
    origins: Map<string, { x: number; y: number }>;
    moved: boolean;
  } | null>(null);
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

  const draftWirePath = computed(() => {
    if (!wiring.value) return '';
    return computeCubicEdgePath(wiring.value.startX, wiring.value.startY, wiring.value.curX, wiring.value.curY).d;
  });

  const marqueeStyle = computed(() => formatMarqueeStyle(marquee.value));

  function isPortCompatibleTarget(node: WorkflowNode, port: WorkflowPort): boolean {
    if (!wiring.value) return false;
    if (wiring.value.fromNode === node.id) return false;
    return canConnectPortTypes(wiring.value.fromType, port.dataType);
  }

  function handleStagePointerDown(ev: PointerEvent) {
    quickAddPopup.value = null;
    contextMenu.value = null;
    const pt = getStageLocalPoint(ev);
    selectedEdgeId.value = '';
    selectedGroupId.value = '';

    if (ev.altKey && ev.button === 0 && !readOnly.value) {
      const wpt = screenToWorld(pt.x, pt.y, graph.value.viewport);
      scissorLine.value = { x1: wpt.x, y1: wpt.y, x2: wpt.x, y2: wpt.y };
      return;
    }

    if (ev.button === 1 || getSpaceHeld() || (!ev.shiftKey && ev.button === 0)) {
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
    const pos = clampPopupPosition(sx, sy, rect.width, rect.height, 180, 220);
    contextMenu.value = {
      ...pos,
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
    const childOrigins = mode === 'move' ? collectGroupChildOrigins(graph.value.nodes, grp) : new Map<string, { x: number; y: number }>();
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

  function handleNodePointerDown(ev: PointerEvent, node: WorkflowNode) {
    if (ev.button !== 0 || getSpaceHeld()) return;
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

  function handlePortHoverEnter(ev: PointerEvent, node: WorkflowNode, port: WorkflowPort, dir: 'in' | 'out') {
    hoveredPort.value = { nodeId: node.id, portId: port.id, dir };
    if (dir === 'in' && wiring.value && !isPortCompatibleTarget(node, port)) {
      const pt = getStageLocalPoint(ev);
      const text = formatPortIncompatibilityReason(wiring.value.fromNode, wiring.value.fromType, node.id, port.dataType);
      wireWarning.value = { screenX: pt.x + 14, screenY: pt.y - 12, text };
    }
  }

  function handlePortHoverLeave() {
    hoveredPort.value = null;
    wireWarning.value = null;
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
      const draft = wiring.value;
      wiring.value = null;
      wireWarning.value = null;
      const dist = Math.hypot(draft.curX - draft.startX, draft.curY - draft.startY);
      if (dist > 28 && stageRef.value) {
        const rect = stageRef.value.getBoundingClientRect();
        const sx = ev.clientX - rect.left;
        const sy = ev.clientY - rect.top;
        if (sx >= 0 && sy >= 0 && sx <= rect.width && sy <= rect.height) {
          const pos = clampPopupPosition(sx, sy, rect.width, rect.height, 230, 240);
          quickAddPopup.value = {
            ...pos,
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
      selectedNodeIds.value = findNodesInMarquee(graph.value.nodes, marquee.value, graph.value.viewport);
      marquee.value = null;
    }
    alignmentGuides.value = [];
    spliceEdgeId.value = '';
    panDrag.value = null;
    nodeDrag.value = null;
    groupDrag.value = null;
  });

  return {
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
  };
}

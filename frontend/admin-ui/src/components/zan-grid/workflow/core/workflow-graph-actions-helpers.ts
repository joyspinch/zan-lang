import type {
  WorkflowEdge,
  WorkflowGroup,
  WorkflowNode,
  WorkflowNodeTemplate,
  WorkflowPort,
  WorkflowViewport,
  ZanWorkflowGraph
} from './workflow-types';
import {
  computeCubicEdgePath,
  findPort,
  getPortAnchor,
  portTypeColor,
  snapCoord
} from './workflow-engine';
import { isEdgeInViewport } from './workflow-interactions';

export interface CatalogTemplateGroup {
  key: string;
  label: string;
  items: WorkflowNodeTemplate[];
}

export interface RenderedWorkflowEdge {
  edge: WorkflowEdge;
  d: string;
  midX: number;
  midY: number;
  stroke: string;
  selected: boolean;
  spliceHighlight: boolean;
}

export function groupCatalogTemplates(
  catalog: WorkflowNodeTemplate[],
  keyword: string
): CatalogTemplateGroup[] {
  const kw = keyword.trim().toLowerCase();
  const map = new Map<string, CatalogTemplateGroup>();
  for (const item of catalog) {
    if (
      kw &&
      !item.title.toLowerCase().includes(kw) &&
      !item.subtitle.toLowerCase().includes(kw) &&
      !item.type.toLowerCase().includes(kw)
    ) {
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
}

export function buildRenderedEdges(params: {
  graph: ZanWorkflowGraph;
  nodeById: Map<string, WorkflowNode>;
  nodeToCollapsedGroup: Map<string, WorkflowGroup>;
  viewport: WorkflowViewport;
  stageWidth: number;
  stageHeight: number;
  selectedEdgeId: string;
  spliceEdgeId: string;
}): RenderedWorkflowEdge[] {
  const {
    graph,
    nodeById,
    nodeToCollapsedGroup,
    viewport,
    stageWidth,
    stageHeight,
    selectedEdgeId,
    spliceEdgeId
  } = params;
  const cull = graph.edges.length > 120;
  return graph.edges
    .map(edge => {
      const src = nodeById.get(edge.fromNode);
      const dst = nodeById.get(edge.toNode);
      if (!src || !dst) return null;
      const srcGrp = nodeToCollapsedGroup.get(edge.fromNode);
      const dstGrp = nodeToCollapsedGroup.get(edge.toNode);
      if (srcGrp && dstGrp && srcGrp.id === dstGrp.id) return null;
      if (cull && !srcGrp && !dstGrp && !isEdgeInViewport(src, dst, viewport, stageWidth, stageHeight, 240)) {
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
        selected: selectedEdgeId === edge.id,
        spliceHighlight: spliceEdgeId === edge.id
      };
    })
    .filter((item): item is RenderedWorkflowEdge => item !== null);
}

export function createDynamicOutputPort(node: WorkflowNode): WorkflowPort {
  const idx = node.outputs.length + 1;
  return {
    id: `branch_${idx}`,
    label: `分支 ${idx}`,
    dataType: node.outputs[0]?.dataType || 'flow',
    multiple: true
  };
}

export function cloneSelectedNodes(
  nodeById: Map<string, WorkflowNode>,
  selectedNodeIds: Set<string>,
  snapEnabled: boolean
): { copies: WorkflowNode[]; nextSelectedIds: Set<string> } {
  const nextSelectedIds = new Set<string>();
  const copies: WorkflowNode[] = [];
  for (const id of selectedNodeIds) {
    const src = nodeById.get(id);
    if (!src) continue;
    const copy = JSON.parse(JSON.stringify(src)) as WorkflowNode;
    copy.id = `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    copy.x = snapCoord(src.x + 40, snapEnabled);
    copy.y = snapCoord(src.y + 40, snapEnabled);
    copy.status = 'idle';
    copy.progress = 0;
    copies.push(copy);
    nextSelectedIds.add(copy.id);
  }
  return { copies, nextSelectedIds };
}

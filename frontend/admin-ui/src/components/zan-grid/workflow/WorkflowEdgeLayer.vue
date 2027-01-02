<script setup lang="ts">
import type { AlignmentGuide, WorkflowEdge } from './core/workflow-types';

defineOptions({ name: 'WorkflowEdgeLayer' });

export interface RenderedWorkflowEdge {
  edge: WorkflowEdge;
  d: string;
  midX: number;
  midY: number;
  stroke: string;
  selected: boolean;
  spliceHighlight: boolean;
}

defineProps<{
  edges: RenderedWorkflowEdge[];
  lodOverview: boolean;
  draftWirePath: string;
  draftWireStroke: string;
  alignmentGuides: AlignmentGuide[];
  scissorLine: { x1: number; y1: number; x2: number; y2: number } | null;
}>();

const emit = defineEmits<{
  'select-edge': [edgeId: string];
  'edge-contextmenu': [ev: MouseEvent, edgeId: string];
}>();
</script>

<template>
  <!-- SVG 贝塞尔连线、智能对齐参考线与 Alt 划断轨迹 -->
  <svg class="wf-edges-svg" aria-hidden="true">
    <g v-for="item in edges" :key="item.edge.id">
      <path
        :d="item.d"
        class="wf-edge-hit"
        @pointerdown.stop="emit('select-edge', item.edge.id)"
        @contextmenu="emit('edge-contextmenu', $event, item.edge.id)"
      />
      <path
        :d="item.d"
        class="wf-edge-path"
        :class="{
          'is-selected': item.selected || item.spliceHighlight,
          'is-animated': item.edge.animated,
          'is-splice': item.spliceHighlight
        }"
        :style="{ stroke: item.selected || item.spliceHighlight ? 'rgb(var(--primary-color))' : item.stroke }"
      />
      <g v-if="item.edge.label && !lodOverview" :transform="`translate(${item.midX}, ${item.midY})`">
        <rect
          :x="-Math.max(24, item.edge.label.length * 6 + 10)"
          y="-10"
          :width="Math.max(48, item.edge.label.length * 12 + 20)"
          height="20"
          rx="10"
          class="wf-edge-label-bg"
        />
        <text text-anchor="middle" dominant-baseline="central" class="wf-edge-label-text">
          {{ item.edge.label }}
        </text>
      </g>
    </g>

    <!-- 拖拽中的临时连线 -->
    <path
      v-if="draftWirePath"
      :d="draftWirePath"
      class="wf-edge-draft"
      :style="{ stroke: draftWireStroke }"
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
</template>

<style scoped>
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

.wf-edge-path.is-splice {
  stroke-width: 3.8;
  stroke-dasharray: 6 4;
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

@keyframes wf-flow {
  from {
    stroke-dashoffset: 20;
  }
  to {
    stroke-dashoffset: 0;
  }
}
</style>

<script setup lang="ts">
import { NTag } from 'naive-ui';
import { DEFAULT_NODE_WIDTH, portTypeColor } from './core/workflow-engine';
import { PORT_TYPE_META, type WorkflowNode, type WorkflowPort } from './core/workflow-types';

defineOptions({ name: 'WorkflowNodeCard' });

defineProps<{
  node: WorkflowNode;
  selected: boolean;
  isWiring: boolean;
  isPortCompatible: (node: WorkflowNode, port: WorkflowPort) => boolean;
}>();

const emit = defineEmits<{
  'node-pointerdown': [ev: PointerEvent, node: WorkflowNode];
  'node-contextmenu': [ev: MouseEvent, nodeId: string];
  'toggle-collapse': [node: WorkflowNode];
  'port-hover-enter': [ev: PointerEvent, node: WorkflowNode, port: WorkflowPort, dir: 'in' | 'out'];
  'port-hover-leave': [];
  'input-port-pointerup': [ev: PointerEvent, node: WorkflowNode, port: WorkflowPort];
  'output-port-pointerdown': [ev: PointerEvent, node: WorkflowNode, port: WorkflowPort];
}>();
</script>

<template>
  <div
    class="wf-node"
    :class="{
      'is-selected': selected,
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
    @pointerdown="emit('node-pointerdown', $event, node)"
    @contextmenu="emit('node-contextmenu', $event, node.id)"
  >
    <div class="wf-node-head" @dblclick.stop="emit('toggle-collapse', node)">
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
              'is-compatible': isPortCompatible(node, port),
              'is-dimmed': isWiring && !isPortCompatible(node, port)
            }"
            @pointerenter="emit('port-hover-enter', $event, node, port, 'in')"
            @pointerleave="emit('port-hover-leave')"
            @pointerup="emit('input-port-pointerup', $event, node, port)"
          >
            <span
              class="wf-port-dot is-in"
              :style="{
                borderColor: portTypeColor(port.dataType),
                backgroundColor: isPortCompatible(node, port) ? portTypeColor(port.dataType) : undefined
              }"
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
            @pointerdown="emit('output-port-pointerdown', $event, node, port)"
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
        <img
          v-if="node.preview.kind === 'image' && node.preview.imageUrl"
          :src="node.preview.imageUrl"
          class="max-h-76px w-full rounded-4px object-cover"
        />
        <span v-else class="truncate text-11px tabular-nums opacity-75">{{ node.preview.value }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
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
</style>

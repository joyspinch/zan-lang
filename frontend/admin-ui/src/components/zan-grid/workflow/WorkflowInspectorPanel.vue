<script setup lang="ts">
import { NButton, NInput, NInputNumber, NSelect, NSwitch } from 'naive-ui';
import { PORT_TYPE_META, type WorkflowEdge, type WorkflowGroup, type WorkflowNode } from './core/workflow-types';

defineOptions({ name: 'WorkflowInspectorPanel' });

interface Props {
  selectedNode: WorkflowNode | null;
  selectedEdge: WorkflowEdge | null;
  selectedGroup: WorkflowGroup | null;
  nodeCount: number;
  edgeCount: number;
  zoomPercent: string;
  readOnly?: boolean;
}

withDefaults(defineProps<Props>(), {
  readOnly: false
});

const emit = defineEmits<{
  'begin-edit': [];
  'end-edit': [];
  delete: [stitch: boolean];
  'add-output-port': [node: WorkflowNode];
  'remove-output-port': [node: WorkflowNode, portId: string];
}>();

function getStringParam(node: WorkflowNode, key: string): string {
  const val = node.params[key];
  return val == null ? '' : String(val);
}

function getSelectParam(node: WorkflowNode, key: string): string | number | null {
  const val = node.params[key];
  return typeof val === 'string' || typeof val === 'number' ? val : null;
}

function getNumberParam(node: WorkflowNode, key: string): number | null {
  const val = node.params[key];
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string' && val.trim() !== '') {
    const num = Number(val);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function getBoolParam(node: WorkflowNode, key: string): boolean {
  return Boolean(node.params[key]);
}

function setParam(node: WorkflowNode | null, key: string, value: unknown) {
  if (node) node.params[key] = value;
}
</script>

<template>
  <aside class="wf-inspector" aria-label="属性检查器">
    <template v-if="selectedNode">
      <div class="wf-inspector-head">
        <span class="text-13px font-600">节点属性</span>
        <NButton size="tiny" type="error" quaternary :disabled="readOnly" @click="emit('delete', false)">删除</NButton>
      </div>
      <div class="wf-inspector-body" @focusin="emit('begin-edit')" @focusout="emit('end-edit')">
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
              :value="getSelectParam(selectedNode, field.key)"
              size="small"
              :options="field.options || []"
              :disabled="readOnly"
              @update:value="val => setParam(selectedNode, field.key, val)"
            />
            <NInputNumber
              v-else-if="field.kind === 'number'"
              :value="getNumberParam(selectedNode, field.key)"
              size="small"
              :min="field.min"
              :max="field.max"
              :step="field.step || 1"
              :disabled="readOnly"
              @update:value="val => setParam(selectedNode, field.key, val)"
            />
            <NSwitch
              v-else-if="field.kind === 'boolean'"
              :value="getBoolParam(selectedNode, field.key)"
              size="small"
              :disabled="readOnly"
              @update:value="val => setParam(selectedNode, field.key, val)"
            />
            <NInput
              v-else-if="field.kind === 'textarea'"
              :value="getStringParam(selectedNode, field.key)"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 5 }"
              size="small"
              :placeholder="field.placeholder"
              :disabled="readOnly"
              @update:value="val => setParam(selectedNode, field.key, val)"
            />
            <NInput
              v-else
              :value="getStringParam(selectedNode, field.key)"
              size="small"
              :placeholder="field.placeholder"
              :disabled="readOnly"
              @update:value="val => setParam(selectedNode, field.key, val)"
            />
          </div>
        </div>

        <div class="mt-10px border-t border-black/8 pt-10px dark:border-white/10">
          <div class="mb-6px flex items-center justify-between">
            <span class="text-11.5px font-600 opacity-65">输出端口 ({{ selectedNode.outputs.length }})</span>
            <NButton size="tiny" quaternary :disabled="readOnly" @click="emit('add-output-port', selectedNode)">+ 分支</NButton>
          </div>
          <div v-for="op in selectedNode.outputs" :key="op.id" class="mb-4px flex items-center justify-between gap-6px text-12px">
            <NInput v-model:value="op.label" size="tiny" :disabled="readOnly" />
            <NButton
              v-if="selectedNode.outputs.length > 1"
              size="tiny"
              quaternary
              type="error"
              aria-label="删除输出端口"
              :disabled="readOnly"
              @click="emit('remove-output-port', selectedNode, op.id)"
            >
              ✕
            </NButton>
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
        <NButton size="tiny" type="error" quaternary :disabled="readOnly" @click="emit('delete', false)">断开</NButton>
      </div>
      <div class="wf-inspector-body" @focusin="emit('begin-edit')" @focusout="emit('end-edit')">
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
        <NButton size="tiny" type="error" quaternary :disabled="readOnly" @click="emit('delete', false)">解散</NButton>
      </div>
      <div class="wf-inspector-body" @focusin="emit('begin-edit')" @focusout="emit('end-edit')">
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
          <span class="font-600">{{ nodeCount }}</span>
        </div>
        <div class="flex justify-between py-4px tabular-nums">
          <span class="opacity-65">连线数量</span>
          <span class="font-600">{{ edgeCount }}</span>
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
</template>

<style scoped>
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
</style>

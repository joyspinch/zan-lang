<script setup lang="ts">
import { NInput } from 'naive-ui';
import type { WorkflowNodeTemplate } from './core/workflow-types';

defineOptions({ name: 'WorkflowNodePalette' });

export interface WorkflowCatalogGroup {
  key: string;
  label: string;
  items: WorkflowNodeTemplate[];
}

interface Props {
  search: string;
  groups: WorkflowCatalogGroup[];
}

defineProps<Props>();

const emit = defineEmits<{
  'update:search': [value: string];
  'drag-start': [ev: DragEvent, tpl: WorkflowNodeTemplate];
  'add-node': [tpl: WorkflowNodeTemplate];
}>();
</script>

<template>
  <aside class="wf-palette" aria-label="节点目录">
    <div class="p-10px pb-6px">
      <NInput
        :value="search"
        size="small"
        clearable
        placeholder="搜索节点类型..."
        @update:value="val => emit('update:search', val)"
      />
    </div>
    <div class="wf-palette-scroll">
      <div v-for="grp in groups" :key="grp.key" class="mb-12px">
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
            @dragstart="emit('drag-start', $event, tpl)"
            @click="emit('add-node', tpl)"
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
</template>

<style scoped>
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
</style>

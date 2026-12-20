<script setup lang="ts">
import { NButton, NCheckbox, NCheckboxGroup, NInput, NPopover } from 'naive-ui';
import type { ColumnChooserOption } from '../composables/useZanTablePreferences';

interface Props {
  show: boolean;
  search: string;
  totalColumns: number;
  visibleFields: string[];
  columnOptions: ColumnChooserOption[];
  matchingCount: number;
  lastVisibleField?: string;
  layoutSaved: boolean;
}

defineProps<Props>();

const emit = defineEmits<{
  'update:show': [value: boolean];
  'update:search': [value: string];
  resetLayout: [];
  showMatching: [];
  showAll: [];
  setVisible: [values: (string | number)[]];
  pinColumn: [field: string, pinned: string];
}>();

function onPinSelectChange(field: string, event: Event) {
  emit('pinColumn', field, (event.target as HTMLSelectElement).value);
}
</script>

<template>
  <NPopover
    :show="show"
    trigger="click"
    placement="bottom-end"
    @update:show="val => emit('update:show', val)"
  >
    <template #trigger>
      <NButton size="small" quaternary aria-label="显示列" title="显示/隐藏列">
        <template #icon>
          <SvgIcon icon="mdi:view-column-outline" />
        </template>
      </NButton>
    </template>
    <div class="column-chooser" @keydown.esc.stop="emit('update:show', false)">
      <div class="column-heading">
        <strong>显示列 · {{ visibleFields.length }}/{{ totalColumns }}</strong>
        <NButton text size="small" type="primary" title="重置列宽、顺序、固定、显示列及排序" @click="emit('resetLayout')">
          恢复默认布局
        </NButton>
      </div>
      <NInput
        :value="search"
        clearable
        size="small"
        placeholder="搜索列名或字段"
        @update:value="val => emit('update:search', val)"
      />
      <div class="column-heading">
        <span class="column-note">{{ search.trim() ? `匹配 ${columnOptions.length} 列` : '列名与固定位置' }}</span>
        <NButton
          v-if="search.trim()"
          text
          size="small"
          type="primary"
          :disabled="!matchingCount"
          @click="emit('showMatching')"
        >
          仅显示匹配列
        </NButton>
        <NButton
          v-else
          text
          size="small"
          type="primary"
          :disabled="visibleFields.length === totalColumns"
          @click="emit('showAll')"
        >
          显示全部
        </NButton>
      </div>
      <NCheckboxGroup class="column-options" :value="visibleFields" @update:value="vals => emit('setVisible', vals)">
        <div v-for="option in columnOptions" :key="option.field" class="column-option">
          <NCheckbox
            :value="option.field"
            :title="option.label"
            :disabled="lastVisibleField === option.field"
            :aria-disabled="lastVisibleField === option.field"
          >
            {{ option.label }}
          </NCheckbox>
          <select
            :aria-label="`${option.label}固定位置`"
            :value="option.pinned || ''"
            :class="{ pinned: option.pinned }"
            @change="onPinSelectChange(option.field, $event)"
          >
            <option value="">不固定</option>
            <option value="left">左固定</option>
            <option value="right">右固定</option>
          </select>
        </div>
        <span v-if="!columnOptions.length" class="column-note">没有匹配的列</span>
      </NCheckboxGroup>
      <div class="column-note" role="status">
        {{ layoutSaved ? '列布局与排序自动保存在此浏览器' : '无法保存，改动仅本次有效' }}
      </div>
    </div>
  </NPopover>
</template>

<style scoped>
.column-chooser {
  width: min(310px, calc(100vw - 64px));
  max-height: calc(100dvh - 100px);
  overflow-y: auto;
  display: grid;
  gap: 12px;
}
.column-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.column-options {
  display: grid;
  gap: 2px;
  max-height: min(320px, 40vh);
  overflow: auto;
  padding: 2px;
}
.column-note {
  font-size: 12px;
  color: var(--zan-muted);
}
.column-option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  border-radius: var(--zan-control-radius);
}
.column-option:hover,
.column-option:focus-within {
  background: var(--zan-subtle);
}
.column-option :deep(.n-checkbox__label) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.column-option select {
  background: var(--zan-surface);
  border: 1px solid var(--zan-line);
  border-radius: var(--zan-control-radius);
  color: var(--zan-muted);
  font-size: 12px;
  padding: 3px 5px;
  cursor: pointer;
}
.column-option select.pinned {
  color: var(--zan-accent);
}
.column-option select:focus-visible {
  outline: 2px solid var(--zan-accent);
}
.column-chooser > .column-note {
  border-top: 1px solid var(--zan-line);
  padding-top: 10px;
}
</style>

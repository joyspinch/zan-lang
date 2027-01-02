<script setup lang="ts">
import { NButton, NDropdown, NRadioButton, NRadioGroup, NTag } from 'naive-ui';
import { getButtonType } from '../table-core/column-helpers';
import { filterControlValue, getFormComponent, isInstantFilterType } from '../composables/useZanFilterBar';
import type { ColumnPresetItem } from '../protocol/protocol-normalizer';

import type { TableToolItem } from '../composables/useZanTableTools';

type UnknownRecord = Record<string, unknown>;
type FilterFormItem = UnknownRecord & {
  Field?: string;
  field?: string;
  Name?: string;
  name?: string;
  Type?: string;
  type?: string;
  placeholder?: string;
};

defineProps<{
  primaryTools: TableToolItem[];
  overflowToolsCount: number;
  overflowDropdownOptions: Array<{ key: string; label: string; disabled: boolean }>;
  selectedRowCount: number;
  isToolDisabled: (item: TableToolItem) => boolean;
  rightFormItems: FilterFormItem[];
  showRightQueryButton: boolean;
  params: UnknownRecord;
  getComponentProps: (item: FilterFormItem) => UnknownRecord | undefined;
  columnPresets: ColumnPresetItem[];
  activeColumnPreset?: string;
  showExport: boolean;
  loading: boolean;
}>();

const emit = defineEmits<{
  toolClick: [item: TableToolItem];
  overflowSelect: [key: string | number];
  clearSelection: [];
  fieldChange: [item: FilterFormItem, value: unknown];
  fieldClear: [item: FilterFormItem];
  query: [event?: KeyboardEvent];
  applyPreset: [key: string];
  exportCsv: [];
  refresh: [];
}>();
</script>

<template>
  <div class="zan-table-toolbar" :class="{ selecting: selectedRowCount }">
    <div class="left-panel">
      <NButton
        v-for="(item, index) in primaryTools"
        :key="`${item.Action || item.Name || index}`"
        size="small"
        :type="getButtonType(String(item.Type || ''))"
        :secondary="(index > 0 && item.Type === 'primary') || item.Type === 'danger'"
        :disabled="isToolDisabled(item)"
        :title="isToolDisabled(item) ? '请先点击或勾选至少一条记录' : undefined"
        @click="emit('toolClick', item)"
      >
        {{ item.Name }}
      </NButton>
      <NDropdown
        v-if="overflowToolsCount > 0"
        trigger="click"
        :options="overflowDropdownOptions"
        @select="emit('overflowSelect', $event)"
      >
        <NButton size="small" secondary>
          更多操作 ▾
        </NButton>
      </NDropdown>
      <NTag v-if="selectedRowCount > 0" size="small" :bordered="false" type="info" closable @close="emit('clearSelection')">
        已选 {{ selectedRowCount }} 项
      </NTag>
    </div>

    <div class="right-panel">
      <div v-if="rightFormItems.length > 0" class="right-form">
        <div v-for="item in rightFormItems" :key="item.Field || item.field" class="right-form-item">
          <component
            :is="getFormComponent(String(item.Type || item.type || ''))"
            :value="filterControlValue(item, params)"
            v-bind="getComponentProps(item)"
            :placeholder="item.Name || item.placeholder"
            class="right-form-component"
            @update:value="emit('fieldChange', item, $event)"
            @clear="emit('fieldClear', item)"
            @keydown.enter="!isInstantFilterType(String(item.Type || item.type || '')) && emit('query', $event)"
          />
        </div>
      </div>

      <NButton v-if="showRightQueryButton" type="primary" secondary size="small" @click="emit('query')">
        <template #icon>
          <SvgIcon icon="carbon:search" />
        </template>
        查询
      </NButton>

      <NRadioGroup
        v-if="columnPresets.length > 0"
        :value="activeColumnPreset"
        size="small"
        @update:value="val => emit('applyPreset', String(val))"
      >
        <NRadioButton v-for="preset in columnPresets" :key="preset.key" :value="preset.key" :label="preset.label" />
      </NRadioGroup>

      <NButton v-if="showExport" size="small" @click="emit('exportCsv')">
        <template #icon>
          <SvgIcon icon="mdi:download-outline" />
        </template>
        导出
      </NButton>

      <NButton size="small" quaternary aria-label="刷新列表" title="刷新列表" :loading="loading" @click="emit('refresh')">
        <template #icon>
          <SvgIcon icon="mdi:refresh" />
        </template>
      </NButton>

      <slot />
    </div>
  </div>
</template>

<style scoped>
.zan-table-toolbar {
  flex: none;
  padding: 10px var(--zan-gutter);
  border-bottom: 1px solid var(--zan-line);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.zan-table-toolbar.selecting {
  background: var(--zan-active);
}

.left-panel,
.right-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.right-panel {
  margin-left: auto;
  gap: 4px;
}

.right-panel :deep(.n-radio-group) {
  overflow-x: auto;
  max-width: 100%;
}

.right-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-right: 4px;
}

.right-form-item {
  display: flex;
  align-items: center;
}

.right-form-component {
  width: 180px;
}
</style>

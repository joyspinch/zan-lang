<script setup lang="ts">
import { ref } from 'vue';
import { NButton, NForm, NFormItem } from 'naive-ui';
import {
  filterControlValue,
  getFilterPlaceholder,
  getFormComponent,
  isInstantFilterType
} from '../composables/useZanFilterBar';

import type { FormInst } from 'naive-ui';

type UnknownRecord = Record<string, unknown>;
type FilterFormItem = UnknownRecord & {
  Field?: string;
  field?: string;
  Name?: string;
  name?: string;
  label?: string;
  Type?: string;
  type?: string;
};

defineProps<{
  params: UnknownRecord;
  visibleFilters: FilterFormItem[];
  moreFiltersCount: number;
  hiddenFilterNames: string[];
  expanded: boolean;
  loading: boolean;
  getComponentProps: (item: FilterFormItem) => UnknownRecord | undefined;
}>();

const emit = defineEmits<{
  'update:expanded': [value: boolean];
  fieldChange: [item: FilterFormItem, value: unknown];
  fieldClear: [item: FilterFormItem];
  query: [event?: KeyboardEvent];
  reset: [];
}>();

const formRef = ref<FormInst | null>(null);

defineExpose({
  restoreValidation: () => formRef.value?.restoreValidation?.()
});
</script>

<template>
  <div class="zan-table-header">
    <NForm
      ref="formRef"
      :model="params"
      label-placement="left"
      label-width="auto"
      :show-feedback="false"
      size="small"
      class="inline-filter-form"
      @submit.prevent
    >
      <NFormItem
        v-for="item in visibleFilters"
        :key="item.Field || item.field"
        :label="item.Name || item.label"
        :path="item.Field || item.field"
        class="inline-filter-item"
      >
        <component
          :is="getFormComponent(String(item.Type || item.type || ''))"
          :value="filterControlValue(item, params)"
          v-bind="getComponentProps(item)"
          size="small"
          :placeholder="getFilterPlaceholder(item)"
          class="w-full min-w-0"
          @update:value="emit('fieldChange', item, $event)"
          @clear="emit('fieldClear', item)"
          @keydown.enter="!isInstantFilterType(String(item.Type || item.type || '')) && emit('query', $event)"
        />
      </NFormItem>
      <div class="inline-filter-actions">
        <NButton size="small" type="primary" secondary :loading="loading" @click="emit('query')">查询</NButton>
        <NButton size="small" quaternary @click="emit('reset')">重置</NButton>
        <NButton
          v-if="moreFiltersCount"
          size="small"
          text
          :aria-expanded="expanded"
          @click="emit('update:expanded', !expanded)"
        >
          {{ expanded ? '收起筛选' : '更多筛选' }}
          <span v-if="!expanded && hiddenFilterNames.length">（{{ hiddenFilterNames.length }}）</span>
          <icon-lucide-chevron-down class="ml-4px" :class="{ 'rotate-180': expanded }" />
        </NButton>
      </div>
    </NForm>
    <div v-if="!expanded && hiddenFilterNames.length" class="active-filters">
      已填写的其他条件 · {{ hiddenFilterNames.join('、') }}
    </div>
  </div>
</template>

<style scoped>
.zan-table-header {
  flex: none;
  padding: 12px var(--zan-gutter);
  border-bottom: 1px solid var(--zan-line);
  max-height: 38vh;
  overflow-y: auto;
}

.inline-filter-form,
.inline-filter-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.inline-filter-form {
  column-gap: 16px;
}

.inline-filter-item {
  flex: 1 1 205px;
  max-width: 340px;
  min-width: 0;
}

.inline-filter-actions {
  flex: none;
}

.active-filters {
  margin-top: 8px;
  font-size: 13px;
  color: var(--zan-muted);
}

@media (max-width: 700px) {
  .inline-filter-item {
    max-width: none;
    flex-basis: 100%;
  }
}
</style>

<script setup lang="ts">
import { NBadge, NCollapse, NCollapseItem, NEmpty, NScrollbar, NTag } from 'naive-ui';
import { methodTagType } from './api-docs-parser';
import type { ApiDocsGroup } from './useApiDocsCatalog';

defineOptions({ name: 'ApiDocsSidebar' });

defineProps<{
  groups: ApiDocsGroup[];
  activeKey: string;
  expandedBlocks: string[];
}>();

const emit = defineEmits<{
  'update:expandedBlocks': [val: string[]];
  select: [key: string];
}>();

function handleExpandedNamesUpdate(val: unknown) {
  emit('update:expandedBlocks', Array.isArray(val) ? val.map(String) : []);
}
</script>

<template>
  <div class="apidocs-sidebar">
    <NScrollbar v-if="groups.length > 0" class="h-full">
      <NCollapse
        :expanded-names="expandedBlocks"
        arrow-placement="left"
        class="apidocs-group-collapse"
        @update:expanded-names="handleExpandedNamesUpdate"
      >
        <NCollapseItem v-for="grp in groups" :key="grp.block" :name="grp.block">
          <template #header>
            <div class="group-header">
              <span class="group-name" :title="grp.block">{{ grp.block }}</span>
              <NBadge :value="grp.items.length" type="info" :max="999" />
            </div>
          </template>

          <div class="endpoint-list">
            <button
              v-for="ep in grp.items"
              :key="ep.key"
              type="button"
              class="endpoint-item"
              :class="{ active: activeKey === ep.key }"
              :aria-pressed="activeKey === ep.key"
              @click="emit('select', ep.key)"
            >
              <div class="endpoint-item-top">
                <NTag
                  size="tiny"
                  :type="methodTagType(ep.method)"
                  :bordered="false"
                  class="method-badge"
                >
                  {{ ep.method }}
                </NTag>
                <span class="endpoint-path" :title="ep.path">{{ ep.path }}</span>
              </div>
              <div class="endpoint-summary" :title="ep.title">{{ ep.title }}</div>
            </button>
          </div>
        </NCollapseItem>
      </NCollapse>
    </NScrollbar>
    <div v-else class="apidocs-center">
      <NEmpty description="没有匹配的接口" />
    </div>
  </div>
</template>

<style scoped>
.apidocs-sidebar {
  width: 340px;
  flex-shrink: 0;
  border-right: 1px solid var(--n-border-color, #e5e7eb);
  padding-right: 10px;
  min-height: 0;
}

.apidocs-center {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 260px;
}

.group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-right: 6px;
}

.group-name {
  font-weight: 600;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.endpoint-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.endpoint-item {
  width: 100%;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  text-align: left;
  font: inherit;
  transition: background-color 0.15s, border-color 0.15s;
}

.endpoint-item:focus-visible {
  outline: 2px solid var(--n-color-target, #6366f1);
  outline-offset: -2px;
}

.endpoint-item:hover {
  background-color: rgba(99, 102, 241, 0.06);
}

.endpoint-item.active {
  background-color: rgba(99, 102, 241, 0.12);
  border-color: rgba(99, 102, 241, 0.35);
}

.endpoint-item-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.method-badge {
  flex-shrink: 0;
  min-width: 44px;
  justify-content: center;
  font-weight: 600;
}

.endpoint-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.endpoint-summary {
  margin-top: 2px;
  padding-left: 50px;
  font-size: 12px;
  color: #6b7280;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

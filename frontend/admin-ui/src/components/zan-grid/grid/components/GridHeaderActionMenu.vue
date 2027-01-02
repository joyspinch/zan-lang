<template>
  <div
    v-if="visible"
    ref="menuElRef"
    class="zan-grid-header-action-menu zan-grid-context-menu"
    :style="menuStyle"
    @click.stop
  >
    <template v-if="!isGroupTreeTarget">
      <button
        v-if="filterable"
        type="button"
        class="zan-grid-context-menu-item"
        data-testid="header-action-show-filter"
        @click="$emit('action', 'showFilter')"
      >
        <span class="zan-grid-context-menu-item-label">筛选当前列</span>
      </button>

      <div
        v-if="filterable"
        class="zan-grid-context-menu-separator"
      />

      <template v-if="sortable">
        <button type="button" class="zan-grid-context-menu-item" data-testid="header-action-sort-asc" @click="$emit('action', 'sortAsc')">
          <span class="zan-grid-context-menu-item-label">升序排序</span>
        </button>
        <button type="button" class="zan-grid-context-menu-item" data-testid="header-action-sort-desc" @click="$emit('action', 'sortDesc')">
          <span class="zan-grid-context-menu-item-label">降序排序</span>
        </button>

        <div class="zan-grid-context-menu-separator" />
      </template>
    </template>

    <template v-if="!isGroupTreeTarget">
      <div class="zan-grid-context-menu-group-label">固定列</div>
      <button type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'pinLeft')">
        <span class="zan-grid-context-menu-item-label">固定到左侧</span>
      </button>
      <button type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'pinRight')">
        <span class="zan-grid-context-menu-item-label">固定到右侧</span>
      </button>
      <button type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'unpin')">
        <span class="zan-grid-context-menu-item-label">取消固定</span>
      </button>

      <div class="zan-grid-context-menu-separator" />

      <button type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'autoSize')">
        <span class="zan-grid-context-menu-item-label">自动适配当前列</span>
      </button>
      <button type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'autoSizeAll')">
        <span class="zan-grid-context-menu-item-label">自动适配全部列</span>
      </button>

      <div class="zan-grid-context-menu-separator" />

      <template v-if="canUseConditionalFormat">
        <div class="zan-grid-context-menu-group-label">条件格式</div>
        <button type="button" class="zan-grid-context-menu-item" data-testid="header-action-conditional-data-bar" @click="$emit('action', 'conditionalDataBar')">
          <span class="zan-grid-context-menu-item-label">数据条</span>
        </button>
        <button type="button" class="zan-grid-context-menu-item" data-testid="header-action-conditional-color-scale" @click="$emit('action', 'conditionalColorScale')">
          <span class="zan-grid-context-menu-item-label">色阶</span>
        </button>
        <button type="button" class="zan-grid-context-menu-item" data-testid="header-action-conditional-icon-set" @click="$emit('action', 'conditionalIconSet')">
          <span class="zan-grid-context-menu-item-label">图标集</span>
        </button>
        <button type="button" class="zan-grid-context-menu-item" data-testid="header-action-conditional-clear" @click="$emit('action', 'conditionalClear')">
          <span class="zan-grid-context-menu-item-label">清除条件格式</span>
        </button>

        <div class="zan-grid-context-menu-separator" />
      </template>
    </template>

    <button v-if="canShowGroupingItems" type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'toggleGroup')">
      <span class="zan-grid-context-menu-item-label">{{ groupLabel }}</span>
    </button>
    <button v-if="canShowGroupingItems" type="button" class="zan-grid-context-menu-item" :class="{ 'is-disabled': !hasRowGroups }" :disabled="!hasRowGroups" @click="$emit('action', 'clearGroups')">
      <span class="zan-grid-context-menu-item-label">清空分组</span>
    </button>
    <small v-if="canShowGroupingItems && !canUseClientGrouping" class="zan-grid-header-action-menu-hint">{{ groupingUnavailableText }}</small>

    <div v-if="!isGroupTreeTarget" class="zan-grid-context-menu-separator" />

    <template v-if="!isGroupTreeTarget">
      <button v-if="canOpenColumnsPanel" type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'showColumns')">
        <span class="zan-grid-context-menu-item-label">选择列</span>
      </button>
      <button type="button" class="zan-grid-context-menu-item" @click="$emit('action', 'resetColumns')">
        <span class="zan-grid-context-menu-item-label">重置列</span>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch, type CSSProperties } from 'vue'
import type { GridHeaderActionMenuAction } from '../columns/grid-header-menu'

const props = defineProps<{
  visible: boolean
  menuStyle: CSSProperties
  isGroupTreeTarget: boolean
  filterable: boolean
  sortable: boolean
  canUseConditionalFormat: boolean
  canShowGroupingItems: boolean
  canUseClientGrouping: boolean
  groupingUnavailableText: string
  groupLabel: string
  hasRowGroups: boolean
  canOpenColumnsPanel: boolean
  onMenuElChange?: (el: HTMLElement | null) => void
}>()

defineEmits<{
  (e: 'action', action: GridHeaderActionMenuAction): void
}>()

const menuElRef = ref<HTMLElement | null>(null)

watch(menuElRef, (el) => {
  props.onMenuElChange?.(el)
}, { immediate: true })

onBeforeUnmount(() => {
  props.onMenuElChange?.(null)
})
</script>

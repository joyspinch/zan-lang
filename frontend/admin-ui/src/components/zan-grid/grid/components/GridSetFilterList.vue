<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { formatGridHeaderMenuSetFilterOptionLabel, type GridHeaderMenuSetFilterOption } from '../columns/grid-header-menu'

const props = defineProps<{
  options: GridHeaderMenuSetFilterOption[]
  selected: Set<string>
}>()
const emit = defineEmits<{ toggle: [value: string, checked: boolean] }>()
const list = ref<HTMLElement>()
const rowHeight = 28
const pageSize = 5
const overscan = 4
const first = ref(0)
const focused = ref(0)
const tabStop = computed(() => focused.value >= first.value && focused.value < first.value + pageSize
  ? focused.value : first.value)
const start = computed(() => Math.max(0, first.value - overscan))
const windowOptions = computed(() => props.options.slice(start.value, first.value + pageSize + overscan + 1))

watch(() => props.options, () => {
  first.value = 0
  focused.value = 0
  if (list.value) list.value.scrollTop = 0
})

function onScroll() {
  first.value = Math.floor((list.value?.scrollTop || 0) / rowHeight)
}

async function moveFocus(event: KeyboardEvent, index: number) {
  const container = list.value
  if (!container || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
  const last = props.options.length - 1
  const targets: Record<string, number> = {
    ArrowUp: index - 1, ArrowDown: index + 1, PageUp: index - pageSize, PageDown: index + pageSize,
    Home: 0, End: last
  }
  const next = targets[event.key]
  if (typeof next !== 'number') return
  event.preventDefault()
  const target = Math.max(0, Math.min(next, last))
  const top = target * rowHeight
  if (top < container.scrollTop) container.scrollTop = top
  else if (top + rowHeight > container.scrollTop + container.clientHeight) {
    container.scrollTop = top + rowHeight - container.clientHeight
  }
  onScroll()
  await nextTick()
  container.querySelector<HTMLInputElement>(`[data-index="${target}"]`)?.focus({ preventScroll: true })
}
</script>

<template>
  <div ref="list" data-testid="header-set-filter-list" class="zan-grid-header-menu-set-list"
    role="group" aria-label="筛选候选值" @scroll.passive="onScroll">
    <div v-if="!options.length" class="empty">无匹配项</div>
    <div v-else :style="{ height: `${options.length * rowHeight}px` }">
      <div role="list" :style="{ transform: `translateY(${start * rowHeight}px)` }">
        <div v-for="(option, offset) in windowOptions" :key="option.value"
          role="listitem" :aria-posinset="start + offset + 1" :aria-setsize="options.length">
          <label class="zan-grid-header-menu-set-option" :style="{ height: `${rowHeight}px` }"
            :title="formatGridHeaderMenuSetFilterOptionLabel(option.value)">
            <input type="checkbox" :data-index="start + offset" :checked="selected.has(option.value)"
              :tabindex="start + offset === tabStop ? 0 : -1" @focus="focused = start + offset"
              @keydown="moveFocus($event, start + offset)"
              @change="emit('toggle', option.value, ($event.target as HTMLInputElement).checked)">
            <span class="zan-grid-header-menu-set-option-label">{{ formatGridHeaderMenuSetFilterOptionLabel(option.value) }}</span>
            <span class="zan-grid-header-menu-set-option-count">{{ option.count }}</span>
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.zan-grid-header-menu-set-list {
  max-height: 140px;
  overflow: auto;
  overflow-anchor: none;
  overscroll-behavior: contain;
  border: 1px solid var(--zan-grid-control-border);
  border-radius: 6px;
  background: var(--zan-grid-panel-bg);
  font-size: 12px;
}
.zan-grid-header-menu-set-option {
  display: flex;
  align-items: center;
  padding-inline: 6px 10px;
  gap: 6px;
  cursor: pointer;
}
.zan-grid-header-menu-set-option:hover,
.zan-grid-header-menu-set-option:focus-within { background: var(--zan-grid-accent-bg); }
.zan-grid-header-menu-set-option-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zan-grid-header-menu-set-option-count,
.empty { color: var(--zan-grid-muted-text-color); font-variant-numeric: tabular-nums; }
.empty { padding: 12px; text-align: center; }
</style>

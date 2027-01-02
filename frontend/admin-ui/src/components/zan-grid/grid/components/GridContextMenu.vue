<template>
  <div
    v-if="visible"
    ref="menuElRef"
    class="zan-grid-context-menu"
    :style="menuStyle"
    @click.stop
    @mouseenter="$emit('setDepth', 0)"
  >
    <template v-for="item in items" :key="item.key">
      <div v-if="item.type === 'separator'" class="zan-grid-context-menu-separator" />
      <button
        v-else
        type="button"
        class="zan-grid-context-menu-item"
        :class="{ 'has-children': !!item.children?.length, 'is-disabled': !!item.disabled }"
        :disabled="!!item.disabled"
        @mouseenter="$emit('itemEnter', item, 0, $event)"
        @click.stop="$emit('itemClick', item)"
      >
        <span class="zan-grid-context-menu-item-label">{{ item.label }}</span>
        <span v-if="item.shortcut" class="zan-grid-context-menu-item-shortcut">{{ item.shortcut }}</span>
        <span v-if="item.children?.length" class="zan-grid-context-menu-item-arrow">›</span>
      </button>
    </template>
  </div>

  <div
    v-for="submenu in submenus"
    :key="submenu.key"
    class="zan-grid-context-menu zan-grid-context-submenu"
    :style="submenu.style"
    @click.stop
    @mouseenter="$emit('setDepth', submenu.depth)"
  >
    <template v-for="item in submenu.items" :key="item.key">
      <div v-if="item.type === 'separator'" class="zan-grid-context-menu-separator" />
      <button
        v-else
        type="button"
        class="zan-grid-context-menu-item"
        :class="{ 'has-children': !!item.children?.length, 'is-disabled': !!item.disabled }"
        :disabled="!!item.disabled"
        @mouseenter="$emit('itemEnter', item, submenu.depth, $event)"
        @click.stop="$emit('itemClick', item)"
      >
        <span class="zan-grid-context-menu-item-label">{{ item.label }}</span>
        <span v-if="item.shortcut" class="zan-grid-context-menu-item-shortcut">{{ item.shortcut }}</span>
        <span v-if="item.children?.length" class="zan-grid-context-menu-item-arrow">›</span>
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch, type CSSProperties } from 'vue'
import type { GridContextMenuItem as ContextMenuItem } from '../controls/grid-context-menu'

export interface RenderedContextSubmenu {
  key: string
  depth: number
  items: ContextMenuItem[]
  style: CSSProperties
}

const props = defineProps<{
  visible: boolean
  menuStyle: CSSProperties
  items: ContextMenuItem[]
  submenus: RenderedContextSubmenu[]
  onMenuElChange?: (el: HTMLElement | null) => void
}>()

defineEmits<{
  (e: 'setDepth', depth: number): void
  (e: 'itemEnter', item: ContextMenuItem, depth: number, event: MouseEvent): void
  (e: 'itemClick', item: ContextMenuItem): void
}>()

const menuElRef = ref<HTMLElement | null>(null)

watch(menuElRef, (el) => {
  props.onMenuElChange?.(el)
}, { immediate: true })

onBeforeUnmount(() => {
  props.onMenuElChange?.(null)
})
</script>

<style>
.zan-grid-context-menu {
  position: fixed;
  z-index: 1300;
  min-width: 170px;
  max-height: min(420px, calc(100vh - 16px));
  border: 1px solid var(--zan-grid-menu-border);
  background: var(--zan-grid-menu-bg);
  border-radius: var(--zan-control-radius, 6px);
  box-shadow: var(--zan-grid-menu-shadow);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-x: hidden;
  overflow-y: auto;
}

.zan-grid-context-menu > button {
  text-align: left;
  width: 100%;
}

.zan-grid-context-menu .zan-grid-context-menu-item,
.zan-grid-context-submenu .zan-grid-context-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 28px;
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: var(--zan-control-radius, 6px);
  background: transparent;
  color: var(--zan-grid-text-color);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
  transition:
    background-color 0.14s ease,
    border-color 0.14s ease,
    color 0.14s ease,
    box-shadow 0.14s ease;
}

.zan-grid-context-menu .zan-grid-context-menu-item:hover:not(:disabled):not(.is-disabled),
.zan-grid-context-menu .zan-grid-context-menu-item:focus-visible:not(:disabled):not(.is-disabled),
.zan-grid-context-submenu .zan-grid-context-menu-item:hover:not(:disabled):not(.is-disabled),
.zan-grid-context-submenu .zan-grid-context-menu-item:focus-visible:not(:disabled):not(.is-disabled) {
  background: var(--zan-grid-accent-bg);
  border-color: var(--zan-grid-accent-border);
  color: var(--zan-grid-accent-text);
  outline: none;
}

.zan-grid-context-menu .zan-grid-context-menu-item:active:not(:disabled):not(.is-disabled),
.zan-grid-context-submenu .zan-grid-context-menu-item:active:not(:disabled):not(.is-disabled) {
  background: var(--zan-grid-accent-bg);
  border-color: var(--zan-grid-accent-strong-border);
}

.zan-grid-context-menu .zan-grid-context-menu-item.is-disabled,
.zan-grid-context-submenu .zan-grid-context-menu-item.is-disabled,
.zan-grid-context-menu .zan-grid-context-menu-item:disabled,
.zan-grid-context-submenu .zan-grid-context-menu-item:disabled {
  color: var(--zan-grid-disabled-text-color);
  cursor: not-allowed;
}

.zan-grid-context-menu .zan-grid-context-menu-item-label,
.zan-grid-context-submenu .zan-grid-context-menu-item-label {
  flex: 1 1 auto;
  min-width: 0;
}

.zan-grid-context-menu .zan-grid-context-menu-item-shortcut,
.zan-grid-context-submenu .zan-grid-context-menu-item-shortcut {
  flex: 0 0 auto;
  margin-left: auto;
  color: var(--zan-grid-muted-text-color);
  font-size: 11px;
}

.zan-grid-context-menu .zan-grid-context-menu-item-arrow,
.zan-grid-context-submenu .zan-grid-context-menu-item-arrow {
  flex: 0 0 auto;
  min-width: 16px;
  margin-left: 6px;
  color: var(--zan-grid-muted-text-color);
  font-size: 16px;
  font-weight: 700;
  line-height: 1;
  text-align: right;
  transition:
    color 0.14s ease,
    transform 0.14s ease;
}

.zan-grid-context-menu .zan-grid-context-menu-item.has-children .zan-grid-context-menu-item-arrow,
.zan-grid-context-submenu .zan-grid-context-menu-item.has-children .zan-grid-context-menu-item-arrow {
  margin-left: auto;
}

.zan-grid-context-menu .zan-grid-context-menu-item:hover:not(:disabled):not(.is-disabled) .zan-grid-context-menu-item-arrow,
.zan-grid-context-menu .zan-grid-context-menu-item:focus-visible:not(:disabled):not(.is-disabled) .zan-grid-context-menu-item-arrow,
.zan-grid-context-submenu .zan-grid-context-menu-item:hover:not(:disabled):not(.is-disabled) .zan-grid-context-menu-item-arrow,
.zan-grid-context-submenu .zan-grid-context-menu-item:focus-visible:not(:disabled):not(.is-disabled) .zan-grid-context-menu-item-arrow {
  color: var(--zan-grid-accent-text);
  transform: translateX(1px);
}

.zan-grid-context-menu .zan-grid-context-menu-separator,
.zan-grid-context-submenu .zan-grid-context-menu-separator {
  height: 1px;
  margin: 1px 4px;
  background: var(--zan-grid-header-divider, #e5e7eb);
}

.zan-grid-context-menu-group-label {
  padding: 4px 10px 1px;
  font-size: 11px;
  font-weight: 700;
  color: var(--zan-grid-secondary-text-color);
}
</style>

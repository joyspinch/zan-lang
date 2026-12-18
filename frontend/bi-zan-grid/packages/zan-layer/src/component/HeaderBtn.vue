<script setup lang="ts">
import { computed } from 'vue'

export interface HeaderBtnProps {
  maxmin?: boolean
  min?: boolean
  max?: boolean
  closeBtn?: string | boolean
}

defineOptions({
  name: 'HeaderBtn',
})

const props = withDefaults(defineProps<HeaderBtnProps>(), {
  closeBtn: '1',
})
const emits = defineEmits(['onMin', 'onMax', 'onClose'])

const hanldeMin = () => {
  emits('onMin')
}

const hanldeMax = () => {
  emits('onMax')
}

const hanldeClose = () => {
  emits('onClose')
}
</script>

<template>
  <span class="zan-layer-setwin">
    <i
      v-if="props.maxmin && !props.max"
      class="zan-icon-btn"
      :class="props.min ? 'zan-icon-full' : 'zan-icon-min'"
      @click.stop="hanldeMin"
    >
      <span class="zan-tooltip">{{ props.min ? '还原' : '最小化' }}</span>
    </i>
    <i
      v-if="props.maxmin && !props.min"
      class="zan-icon-btn"
      :class="props.max ? 'zan-icon-restore' : 'zan-icon-max'"
      @click.stop="hanldeMax"
    >
      <span class="zan-tooltip">{{ props.max ? '还原' : '最大化' }}</span>
    </i>
    <i
      v-if="props.closeBtn"
      class="zan-icon-btn zan-icon-close-btn"
      :class="`zan-layer-close${closeBtn}`"
      @click.stop="hanldeClose"
    >
      <span class="zan-tooltip">关闭</span>
    </i>
  </span>
</template>

<style scoped>
.zan-icon-btn {
  position: relative;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--zan-layer-header-icon-color, #333);
  font-style: normal;
  text-align: center;
  padding: 2px;
  border-radius: 4px;
  transition:
    color 0.2s ease,
    background-color 0.2s ease;
}

.zan-icon-btn:hover {
  color: var(--zan-layer-header-icon-hover-color, var(--global-primary-color, #2563eb));
  background-color: var(--zan-layer-header-icon-hover-bg, transparent);
}

/* Tooltip */
.zan-tooltip {
  position: absolute;
  bottom: -32px;
  left: 50%;
  transform: translateX(-50%);
  padding: 4px 8px;
  background-color: rgba(0, 0, 0, 0.75);
  color: #fff;
  font-size: 12px;
  white-space: nowrap;
  border-radius: 4px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.3s;
  z-index: 9999;
}

.zan-tooltip::before {
  content: '';
  position: absolute;
  top: -4px;
  left: 50%;
  transform: translateX(-50%);
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-bottom: 4px solid rgba(0, 0, 0, 0.75);
}

.zan-icon-btn:hover .zan-tooltip {
  opacity: 1;
}

/* 最小化图标 */
.zan-icon-min::before {
  content: '';
  position: absolute;
  bottom: 8px;
  left: 0;
  width: 16px;
  height: 2px;
  text-align:center;
  background-color: currentColor;
}

/* 最大化图标 */
.zan-icon-max::before {
  content: '';
  position: absolute;
  top: 4px;
  left: 4px;
  width: 12px;
  height: 12px;
  border: 2px solid currentColor;
}

/* 还原图标 */
.zan-icon-full::before {
  content: '';
  position: absolute;
  top: 4px;
  left: 4px;
  width: 12px;
  height: 12px;
  border: 2px solid currentColor;
}

.zan-icon-restore::before {
  content: '';
  position: absolute;
  top: 4px;
  left: 4px;
  width: 10px;
  height: 10px;
  border: 2px solid currentColor;
}

.zan-icon-restore::after {
  content: '';
  position: absolute;
  top: 6px;
  left: 6px;
  width: 10px;
  height: 10px;
  border: 2px solid currentColor;
  background: var(--zan-layer-surface-color, white);
}

/* 关闭图标 */
.zan-icon-close-btn::before,
.zan-icon-close-btn::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 16px;
  height: 2px;
  background-color: currentColor;
}

.zan-icon-close-btn::before {
  transform: translate(-50%, -50%) rotate(45deg);
}

.zan-icon-close-btn::after {
  transform: translate(-50%, -50%) rotate(-45deg);
}

.zan-layer-close2::before,
.zan-layer-close2::after {
  width: 16px;
  height: 2px;
}
</style>

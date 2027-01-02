<script setup lang="ts">
import { computed } from 'vue';
import { addColorAlpha } from '@/theme/color';

defineOptions({
  name: 'ZanPageTab'
});

export type ZanTabMode = 'slider' | 'button';

export interface ZanPageTabProps {
  mode?: ZanTabMode;
  darkMode?: boolean;
  active?: boolean;
  activeColor?: string;
  closable?: boolean;
  commonClass?: string;
  buttonClass?: string;
  sliderClass?: string;
}

const props = withDefaults(defineProps<ZanPageTabProps>(), {
  mode: 'slider',
  darkMode: false,
  active: false,
  activeColor: '#2b5cff',
  closable: true,
  commonClass: 'transition-all-200',
  buttonClass: '',
  sliderClass: ''
});

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const isButtonMode = computed(() => props.mode === 'button');

const tabVars = computed(() => ({
  '--zan-tab-primary': props.activeColor,
  '--zan-tab-bg-light': addColorAlpha(props.activeColor, 0.1),
  '--zan-tab-bg-dark': addColorAlpha(props.activeColor, 0.18),
  '--zan-tab-border': addColorAlpha(props.activeColor, 0.32)
}));

function handleClose() {
  emit('close');
}
</script>

<template>
  <div
    class="zan-page-tab relative inline-flex cursor-pointer items-center justify-center whitespace-nowrap"
    :class="[
      commonClass,
      isButtonMode
        ? ['zan-page-tab--button gap-10px border-(1px solid) rounded-6px px-12px py-4px', buttonClass]
        : ['zan-page-tab--slider gap-6px px-12px py-4px', sliderClass],
      {
        'is-dark': darkMode,
        'is-active': active
      }
    ]"
    :style="tabVars"
  >
    <slot name="prefix"></slot>
    <slot></slot>
    <slot name="suffix">
      <span
        v-if="closable"
        class="zan-page-tab__close inline-flex items-center justify-center size-16px rounded-full transition-colors"
        @click.stop="handleClose"
      >
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
        </svg>
      </span>
    </slot>
  </div>
</template>

<style scoped>
.zan-page-tab--slider {
  height: 100%;
  background-color: transparent;
  border-bottom: 2px solid transparent;
}

.zan-page-tab--slider:hover {
  color: var(--zan-tab-primary);
}

.zan-page-tab--slider.is-active {
  color: var(--zan-tab-primary);
  background-color: var(--zan-tab-bg-light);
  border-bottom-color: var(--zan-tab-primary);
}

.zan-page-tab--slider.is-active.is-dark {
  background-color: var(--zan-tab-bg-dark);
}

.zan-page-tab--button {
  border-color: var(--zan-line, #e5e7eb);
}

.zan-page-tab--button.is-dark {
  border-color: rgba(255, 255, 255, 0.22);
}

.zan-page-tab--button:hover {
  color: var(--zan-tab-primary);
  border-color: var(--zan-tab-border);
}

.zan-page-tab--button.is-active {
  color: var(--zan-tab-primary);
  border-color: var(--zan-tab-border);
  background-color: var(--zan-tab-bg-light);
}

.zan-page-tab--button.is-active.is-dark {
  background-color: var(--zan-tab-bg-dark);
}

.zan-page-tab__close:hover {
  color: #ffffff;
  background-color: var(--zan-tab-primary);
}

.zan-page-tab.is-dark .zan-page-tab__close:hover {
  color: #0f1428;
}
</style>

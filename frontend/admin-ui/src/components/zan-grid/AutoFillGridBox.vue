<script setup lang="ts">
import { nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref } from 'vue';
import { LAYOUT_SCROLL_EL_ID } from '@sa/materials';

defineOptions({
  name: 'AutoFillGridBox'
});

const props = withDefaults(
  defineProps<{
    minHeight?: number;
  }>(),
  {
    minHeight: 360
  }
);

const boxRef = ref<HTMLElement | null>(null);
const gridHeight = ref<number>(props.minHeight);

let observer: ResizeObserver | null = null;
let rafId: number | null = null;
let isUnmounted = false;
let isActive = true;

function measureBottomInset(el: HTMLElement): number {
  const layoutContentEl = el.closest('.flex-grow.bg-layout.transition-300') as HTMLElement | null;
  let inset = 0;
  let cur: HTMLElement | null = el.parentElement;
  for (let depth = 0; cur && depth < 12; depth += 1) {
    const cs = getComputedStyle(cur);
    inset += (parseFloat(cs.paddingBottom || '0') || 0) + (parseFloat(cs.borderBottomWidth || '0') || 0);
    if (cur === layoutContentEl) break;
    cur = cur.parentElement;
  }
  return Math.max(8, Math.ceil(inset));
}

function syncHeight() {
  if (isUnmounted || !isActive) return;
  const el = boxRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;

  const layoutScrollEl = document.querySelector<HTMLElement>(`#${LAYOUT_SCROLL_EL_ID}`);
  const viewportBottom = layoutScrollEl?.getBoundingClientRect().bottom || window.innerHeight;
  const bottomInset = measureBottomInset(el);
  const available = Math.floor(viewportBottom - rect.top - bottomInset);
  const next = Math.max(props.minHeight, available);

  if (next !== gridHeight.value) {
    gridHeight.value = next;
  }
}

function scheduleSync() {
  if (isUnmounted || !isActive) return;
  if (rafId !== null) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = null;
    syncHeight();
  });
}

onMounted(() => {
  isUnmounted = false;
  isActive = true;
  nextTick(() => {
    if (isUnmounted) return;
    syncHeight();
    if (typeof ResizeObserver !== 'undefined' && boxRef.value) {
      observer = new ResizeObserver(() => {
        scheduleSync();
      });
      observer.observe(boxRef.value);
      const layoutScrollEl = document.querySelector<HTMLElement>(`#${LAYOUT_SCROLL_EL_ID}`);
      if (layoutScrollEl) {
        observer.observe(layoutScrollEl);
      }
    }
  });
  window.addEventListener('resize', scheduleSync);
});

onActivated(() => {
  isActive = true;
  nextTick(() => scheduleSync());
});

onDeactivated(() => {
  isActive = false;
});

onBeforeUnmount(() => {
  isUnmounted = true;
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  observer?.disconnect();
  observer = null;
  window.removeEventListener('resize', scheduleSync);
});
</script>

<template>
  <div ref="boxRef" class="w-full">
    <slot :height="gridHeight" />
  </div>
</template>

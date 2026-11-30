<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';

defineOptions({ name: 'BetterScroll' });

interface ScrollOptions {
  scrollX?: boolean;
  scrollY?: boolean;
  click?: boolean;
  [key: string]: unknown;
}

interface NativeScrollInstance {
  readonly maxScrollX: number;
  readonly x: number;
  scrollBy: (deltaX: number, deltaY?: number, time?: number) => void;
  refresh: () => void;
  destroy: () => void;
}

interface Props {
  options: ScrollOptions;
}

const props = defineProps<Props>();

const bsWrapper = ref<HTMLElement>();
const bsContent = ref<HTMLElement>();
const isScrollY = computed(() => Boolean(props.options.scrollY));
const isScrollX = computed(() => Boolean(props.options.scrollX) || !isScrollY.value);

const instance = ref<NativeScrollInstance>();

function handleWheel(e: WheelEvent) {
  const el = bsWrapper.value;
  if (!el || !isScrollX.value || isScrollY.value) return;
  if (el.scrollWidth <= el.clientWidth) return;
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    e.preventDefault();
    el.scrollLeft += e.deltaY;
  }
}

onMounted(() => {
  const el = bsWrapper.value;
  if (!el) return;

  el.addEventListener('wheel', handleWheel, { passive: false });

  instance.value = {
    get maxScrollX() {
      return -Math.max(0, el.scrollWidth - el.clientWidth);
    },
    get x() {
      return -el.scrollLeft;
    },
    scrollBy(deltaX: number, deltaY = 0, time = 0) {
      const nextLeft = Math.max(0, el.scrollLeft - deltaX);
      const nextTop = Math.max(0, el.scrollTop - deltaY);
      el.scrollTo({
        left: nextLeft,
        top: nextTop,
        behavior: time > 0 ? 'smooth' : 'auto'
      });
    },
    refresh() {},
    destroy() {}
  };
});

onUnmounted(() => {
  bsWrapper.value?.removeEventListener('wheel', handleWheel);
  instance.value = undefined;
});

defineExpose({ instance });
</script>

<template>
  <div
    ref="bsWrapper"
    class="native-better-scroll h-full text-left"
    :class="isScrollY ? 'overflow-y-auto overflow-x-hidden' : 'overflow-x-auto overflow-y-hidden'"
  >
    <div ref="bsContent" class="inline-block" :class="{ 'h-full': !isScrollY }">
      <slot></slot>
    </div>
  </div>
</template>

<style scoped>
.native-better-scroll {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.native-better-scroll::-webkit-scrollbar {
  display: none;
}
</style>

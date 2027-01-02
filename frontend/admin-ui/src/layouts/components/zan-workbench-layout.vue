<script setup lang="ts">
import { computed } from 'vue';

defineOptions({
  name: 'ZanWorkbenchLayout'
});

export type ZanLayoutMode = 'vertical' | 'horizontal';
export type ZanScrollMode = 'wrapper' | 'content';

export interface ZanWorkbenchLayoutProps {
  mode?: ZanLayoutMode;
  scrollMode?: ZanScrollMode;
  scrollElId?: string;
  commonClass?: string;
  fixedTop?: boolean;
  maxZIndex?: number;
  headerVisible?: boolean;
  headerHeight?: number;
  tabVisible?: boolean;
  tabHeight?: number;
  siderVisible?: boolean;
  siderCollapse?: boolean;
  siderWidth?: number;
  siderCollapsedWidth?: number;
  footerVisible?: boolean;
  footerHeight?: number;
  fixedFooter?: boolean;
  rightFooter?: boolean;
  isMobile?: boolean;
  fullContent?: boolean;
  scrollWrapperClass?: string;
  contentClass?: string;
  siderClass?: string;
  mobileSiderClass?: string;
  tabClass?: string;
  footerClass?: string;
}

const props = withDefaults(defineProps<ZanWorkbenchLayoutProps>(), {
  mode: 'vertical',
  scrollMode: 'content',
  scrollElId: '__ZAN_SCROLL_EL__',
  commonClass: 'transition-all-300',
  fixedTop: true,
  maxZIndex: 100,
  headerVisible: true,
  headerHeight: 52,
  tabVisible: true,
  tabHeight: 40,
  siderVisible: true,
  siderCollapse: false,
  siderWidth: 224,
  siderCollapsedWidth: 64,
  footerVisible: true,
  footerHeight: 36,
  fixedFooter: false,
  rightFooter: false,
  isMobile: false,
  fullContent: false,
  scrollWrapperClass: '',
  contentClass: '',
  siderClass: '',
  mobileSiderClass: '',
  tabClass: '',
  footerClass: ''
});

const emit = defineEmits<{
  (e: 'update:siderCollapse', collapse: boolean): void;
}>();

type SlotFn = (slotProps?: Record<string, unknown>) => unknown;

const slots = defineSlots<{
  default?: SlotFn;
  header?: SlotFn;
  tab?: SlotFn;
  sider?: SlotFn;
  footer?: SlotFn;
}>();

const isVertical = computed(() => props.mode !== 'horizontal');
const isHorizontal = computed(() => props.mode === 'horizontal');
const isWrapperScroll = computed(() => props.scrollMode === 'wrapper');
const isContentScroll = computed(() => props.scrollMode === 'content');

const cssVars = computed(() => {
  const maxZ = props.maxZIndex;
  const siderZ = isVertical.value || props.isMobile ? maxZ - 1 : maxZ - 4;
  return {
    '--zan-header-height': `${props.headerHeight}px`,
    '--zan-header-z-index': String(maxZ - 3),
    '--zan-tab-height': `${props.tabHeight}px`,
    '--zan-tab-z-index': String(maxZ - 5),
    '--zan-sider-width': `${props.siderWidth}px`,
    '--zan-sider-collapsed-width': `${props.siderCollapsedWidth}px`,
    '--zan-sider-z-index': String(siderZ),
    '--zan-mobile-sider-z-index': String(props.isMobile ? maxZ - 2 : 0),
    '--zan-footer-height': `${props.footerHeight}px`,
    '--zan-footer-z-index': String(maxZ - 5)
  };
});

const showHeader = computed(() => Boolean(slots.header) && props.headerVisible);
const showTab = computed(() => Boolean(slots.tab) && props.tabVisible);
const showSider = computed(() => !props.isMobile && Boolean(slots.sider) && props.siderVisible);
const showMobileSider = computed(() => props.isMobile && Boolean(slots.sider) && props.siderVisible);
const showFooter = computed(() => Boolean(slots.footer) && props.footerVisible);
const fixedHeaderAndTab = computed(() => props.fixedTop || (isHorizontal.value && isWrapperScroll.value));

const leftGapClass = computed(() => {
  if (!props.fullContent && showSider.value) {
    return props.siderCollapse ? 'zan-layout-left-gap-collapsed' : 'zan-layout-left-gap';
  }
  return '';
});

const headerLeftGapClass = computed(() => (isVertical.value ? leftGapClass.value : ''));

const footerLeftGapClass = computed(() => {
  if (isVertical.value || (isHorizontal.value && isWrapperScroll.value && !props.fixedFooter) || (isHorizontal.value && props.rightFooter)) {
    return leftGapClass.value;
  }
  return '';
});

const siderPaddingClass = computed(() => {
  const classes: string[] = [];
  if (showHeader.value && !headerLeftGapClass.value) classes.push('zan-layout-sider-pt');
  if (showFooter.value && !footerLeftGapClass.value) classes.push('zan-layout-sider-pb');
  return classes.join(' ');
});

function handleClickMask() {
  emit('update:siderCollapse', true);
}
</script>

<template>
  <div class="relative h-full" :class="[commonClass]" :style="cssVars">
    <div
      :id="isWrapperScroll ? scrollElId : undefined"
      class="h-full flex flex-col"
      :class="[commonClass, scrollWrapperClass, { 'overflow-y-auto': isWrapperScroll }]"
    >
      <template v-if="showHeader">
        <header
          v-show="!fullContent"
          class="zan-layout-header flex-shrink-0"
          :class="[
            commonClass,
            headerLeftGapClass,
            { 'absolute top-0 left-0 w-full': fixedHeaderAndTab }
          ]"
        >
          <slot name="header"></slot>
        </header>
        <div
          v-show="!fullContent && fixedHeaderAndTab"
          class="zan-layout-header-placeholder flex-shrink-0 overflow-hidden"
        ></div>
      </template>

      <template v-if="showTab">
        <div
          class="zan-layout-tab flex-shrink-0"
          :class="[
            commonClass,
            tabClass,
            { 'top-0!': fullContent || !showHeader },
            leftGapClass,
            { 'absolute left-0 w-full': fixedHeaderAndTab }
          ]"
        >
          <slot name="tab"></slot>
        </div>
        <div
          v-show="fullContent || fixedHeaderAndTab"
          class="zan-layout-tab-placeholder flex-shrink-0 overflow-hidden"
        ></div>
      </template>

      <template v-if="showSider">
        <aside
          v-show="!fullContent"
          class="absolute left-0 top-0 h-full"
          :class="[
            commonClass,
            siderClass,
            siderPaddingClass,
            siderCollapse ? 'zan-layout-sider-collapsed' : 'zan-layout-sider'
          ]"
        >
          <slot name="sider"></slot>
        </aside>
      </template>

      <template v-if="showMobileSider">
        <aside
          class="zan-layout-mobile-sider absolute left-0 top-0 h-full w-0 bg-container"
          :class="[
            commonClass,
            mobileSiderClass,
            siderCollapse ? 'overflow-hidden' : 'zan-layout-sider'
          ]"
        >
          <slot name="sider"></slot>
        </aside>
        <div
          v-show="!siderCollapse"
          class="zan-layout-mobile-mask absolute left-0 top-0 h-full w-full bg-[rgba(0,0,0,0.24)]"
          @click="handleClickMask"
        ></div>
      </template>

      <main
        :id="isContentScroll ? scrollElId : undefined"
        class="flex flex-col flex-grow"
        :class="[commonClass, contentClass, leftGapClass, { 'overflow-y-auto': isContentScroll }]"
      >
        <slot></slot>
      </main>

      <template v-if="showFooter">
        <footer
          v-show="!fullContent"
          class="zan-layout-footer flex-shrink-0"
          :class="[
            commonClass,
            footerClass,
            footerLeftGapClass,
            { 'absolute left-0 bottom-0 w-full': fixedFooter }
          ]"
        >
          <slot name="footer"></slot>
        </footer>
        <div
          v-show="!fullContent && fixedFooter"
          class="zan-layout-footer-placeholder flex-shrink-0 overflow-hidden"
        ></div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.zan-layout-header,
.zan-layout-header-placeholder {
  height: var(--zan-header-height);
}

.zan-layout-header {
  z-index: var(--zan-header-z-index);
}

.zan-layout-tab {
  top: var(--zan-header-height);
  height: var(--zan-tab-height);
  z-index: var(--zan-tab-z-index);
}

.zan-layout-tab-placeholder {
  height: var(--zan-tab-height);
}

.zan-layout-sider {
  width: var(--zan-sider-width);
  z-index: var(--zan-sider-z-index);
}

.zan-layout-sider-collapsed {
  width: var(--zan-sider-collapsed-width);
  z-index: var(--zan-sider-z-index);
}

.zan-layout-mobile-sider {
  z-index: var(--zan-sider-z-index);
}

.zan-layout-mobile-mask {
  z-index: var(--zan-mobile-sider-z-index);
}

.zan-layout-footer,
.zan-layout-footer-placeholder {
  height: var(--zan-footer-height);
}

.zan-layout-footer {
  z-index: var(--zan-footer-z-index);
}

.zan-layout-left-gap {
  padding-left: var(--zan-sider-width);
}

.zan-layout-left-gap-collapsed {
  padding-left: var(--zan-sider-collapsed-width);
}

.zan-layout-sider-pt {
  padding-top: var(--zan-header-height);
}

.zan-layout-sider-pb {
  padding-bottom: var(--zan-footer-height);
}
</style>

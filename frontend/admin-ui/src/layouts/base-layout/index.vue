<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { LAYOUT_SCROLL_EL_ID } from '@/constants/app';
import ZanWorkbenchLayout from '@/layouts/components/zan-workbench-layout.vue';
import { useAppStore } from '@/store/modules/app';
import { useTabStore } from '@/store/modules/tab';
import { useThemeStore } from '@/store/modules/theme';
import GlobalHeader from '../modules/global-header/index.vue';
import GlobalSider from '../modules/global-sider/index.vue';
import GlobalTab from '../modules/global-tab/index.vue';
import GlobalContent from '../modules/global-content/index.vue';
import GlobalFooter from '../modules/global-footer/index.vue';

defineOptions({
  name: 'BaseLayout'
});

const appStore = useAppStore();
const themeStore = useThemeStore();
const tabStore = useTabStore();
const route = useRoute();

tabStore.initTabStore(route);
watch(
  () => route.fullPath,
  () => tabStore.addTab(route)
);

const GlobalMenu = defineAsyncComponent(() => import('../modules/global-menu/index.vue'));
const ThemeDrawer = defineAsyncComponent(() => import('../modules/theme-drawer/index.vue'));
const themeDrawerMounted = ref(appStore.themeDrawerVisible);
watch(
  () => appStore.themeDrawerVisible,
  visible => {
    if (visible) themeDrawerMounted.value = true;
  }
);

const isHorizontal = computed(() => appStore.menuMode === 'horizontal');

const headerProps = computed<App.Global.HeaderProps>(() =>
  isHorizontal.value
    ? { showLogo: true, showMenu: true, showMenuToggler: false }
    : { showLogo: false, showMenu: false, showMenuToggler: true }
);
</script>

<template>
  <ZanWorkbenchLayout
    v-model:sider-collapse="appStore.siderCollapse"
    :mode="appStore.menuMode"
    :scroll-el-id="LAYOUT_SCROLL_EL_ID"
    :scroll-mode="themeStore.layout.scrollMode"
    :is-mobile="appStore.isMobile"
    :full-content="appStore.fullContent"
    :fixed-top="themeStore.fixedHeaderAndTab"
    :header-height="themeStore.header.height"
    :tab-visible="themeStore.tab.visible"
    :tab-height="themeStore.tab.height"
    :content-class="appStore.contentXScrollable ? 'overflow-x-hidden' : ''"
    :sider-visible="!isHorizontal"
    :sider-width="themeStore.sider.width"
    :sider-collapsed-width="themeStore.sider.collapsedWidth"
    :footer-visible="themeStore.footer.visible"
    :footer-height="themeStore.footer.height"
    :fixed-footer="themeStore.footer.fixed"
    :right-footer="themeStore.footer.right"
  >
    <template #header>
      <GlobalHeader v-bind="headerProps" />
    </template>
    <template #tab>
      <GlobalTab />
    </template>
    <template #sider>
      <GlobalSider />
    </template>
    <GlobalMenu />
    <GlobalContent />
    <ThemeDrawer v-if="themeDrawerMounted" />
    <template #footer>
      <GlobalFooter />
    </template>
  </ZanWorkbenchLayout>
</template>

<style lang="scss">
#__ZAN_SCROLL_EL__ {
  @include scrollbar();
}
</style>

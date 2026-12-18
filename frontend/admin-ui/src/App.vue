<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { NButton, NConfigProvider, NModal, NResult, NSpace, darkTheme } from 'naive-ui';
import type { GlobalThemeOverrides, WatermarkProps } from 'naive-ui';
import { getToken } from '@/store/modules/auth/shared';
import { syncAccountKeyFromLocation } from '@/utils/account';
import { isSafeUrl } from '@/utils/sanitize-html';
import { useAppStore } from './store/modules/app';
import { useShellStore } from './store/modules/shell';
import { useThemeStore } from './store/modules/theme';
import { naiveDateLocales, naiveLocales } from './locales/naive';
import 'zan-grid/style';
import './styles/css/empty-zan-grid.css';

defineOptions({
  name: 'App'
});

const appStore = useAppStore();
const shellStore = useShellStore();
const themeStore = useThemeStore();

const handleBlockingAction = () => {
  const url = shellStore.activeBlocking?.actionUrl;
  if (url && isSafeUrl(url)) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
};

const naiveDarkTheme = computed(() => (themeStore.darkMode ? darkTheme : undefined));

const naiveLocale = computed(() => {
  return naiveLocales[appStore.locale];
});

const naiveDateLocale = computed(() => {
  return naiveDateLocales[appStore.locale];
});

// 主题配置
const naiveThemeOverrides = computed<GlobalThemeOverrides>(() => {
  return themeStore.naiveTheme || {};
});

const watermarkProps = computed<WatermarkProps>(() => {
  return {
    content: themeStore.watermarkContent,
    cross: true,
    fullscreen: true,
    fontSize: 16,
    lineHeight: 16,
    width: 384,
    height: 384,
    xOffset: 12,
    yOffset: 60,
    rotate: -15,
    zIndex: 9999999
  };
});

onMounted(() => {
  syncAccountKeyFromLocation();
  shellStore.initShellMeta();

  const token = getToken();
  if (token) {
    void themeStore.initThemeSettingsFromServer();
  }
});
</script>

<template>
  <NConfigProvider
    :theme="naiveDarkTheme"
    :theme-overrides="naiveThemeOverrides"
    :locale="naiveLocale"
    :date-locale="naiveDateLocale"
    class="h-full"
  >
    <AppProvider>
      <RouterView class="bg-layout" />
      <NWatermark v-if="themeStore.watermark.visible" v-bind="watermarkProps" />
      <NModal
        :show="Boolean(shellStore.activeBlocking)"
        preset="card"
        :mask-closable="false"
        :close-on-esc="false"
        :closable="false"
        style="width: 460px; max-width: 92vw"
      >
        <NResult
          v-if="shellStore.activeBlocking"
          status="warning"
          :title="shellStore.activeBlocking.title"
          :description="shellStore.activeBlocking.description"
        >
          <template #footer>
            <NSpace justify="center">
              <NButton
                v-if="shellStore.activeBlocking.actionUrl"
                type="primary"
                @click="handleBlockingAction"
              >
                {{ shellStore.activeBlocking.actionText || '立即前往处理' }}
              </NButton>
              <NButton
                v-if="shellStore.activeBlocking.recheckUrl"
                type="info"
                secondary
                :loading="shellStore.blockingRechecking"
                @click="shellStore.recheckBlocking()"
              >
                {{ shellStore.activeBlocking.recheckText || '已处理，刷新状态' }}
              </NButton>
              <NButton @click="shellStore.clearBlocking()">我知道了</NButton>
            </NSpace>
          </template>
        </NResult>
      </NModal>
    </AppProvider>
  </NConfigProvider>
</template>

<style scoped></style>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { NButton, NSpace, NTabPane, NTabs } from 'naive-ui';
import { getPaletteColorByNumber, mixColor } from '@sa/color';
import { loginModuleRecord } from '@/constants/app';
import { request } from '@/service/request';
import { useAppStore } from '@/store/modules/app';
import { useShellStore } from '@/store/modules/shell';
import { useThemeStore } from '@/store/modules/theme';
import { clearExternalAuthAttemptFlag, isAdminLoginMode } from '@/utils/external-auth';
import { $t } from '@/locales';
import PwdLogin from './modules/pwd-login.vue';

const appStore = useAppStore();
const themeStore = useThemeStore();
const shellStore = useShellStore();

const activeTab = ref<'external' | 'admin'>(isAdminLoginMode() ? 'admin' : 'external');
const extLoading = ref(false);

const hasExternalAuth = computed(() => Boolean(shellStore.externalAuth?.enabled));

watch(
  hasExternalAuth,
  enabled => {
    if (!enabled) {
      activeTab.value = 'admin';
    } else if (!isAdminLoginMode()) {
      activeTab.value = 'external';
    }
  },
  { immediate: true }
);

onMounted(() => {
  shellStore.initShellMeta(true);
});

async function startExternalAuth() {
  const ext = shellStore.externalAuth;
  if (!ext?.enabled || extLoading.value) return;
  extLoading.value = true;
  try {
    clearExternalAuthAttemptFlag();
    let targetUrl = String(ext.authorizeUrl || '').trim();
    if (!targetUrl && ext.authorizeEndpoint) {
      const res = await request<Record<string, any>>({
        url: ext.authorizeEndpoint,
        method: 'get'
      });
      if (!res?.error && res?.data?.authorizeUrl) {
        targetUrl = String(res.data.authorizeUrl).trim();
      }
    }
    if (targetUrl) {
      window.location.assign(targetUrl);
    } else {
      window.$message?.warning('当前未配置外部授权跳转地址');
    }
  } finally {
    extLoading.value = false;
  }
}

const displayTitle = computed(() => {
  if (shellStore.multiTenant && shellStore.companyName && !shellStore.isPlatformHost) {
    return shellStore.companyName;
  }
  const st = shellStore.siteTitle.trim();
  if (st && st !== '{{NAME}}') return st;
  return $t('system.title');
});

const bgThemeColor = computed(() =>
  themeStore.darkMode ? getPaletteColorByNumber(themeStore.themeColor, 600) : themeStore.themeColor
);

const bgColor = computed(() => {
  const COLOR_WHITE = '#ffffff';
  const ratio = themeStore.darkMode ? 0.5 : 0.2;
  return mixColor(COLOR_WHITE, themeStore.themeColor, ratio);
});
</script>

<template>
  <div class="relative size-full flex-center overflow-hidden" :style="{ backgroundColor: bgColor }">
    <WaveBg :theme-color="bgThemeColor" />
    <NCard :bordered="false" class="relative z-4 w-auto rd-12px" style="padding-left: 15px; padding-top: 15px">
      <div class="w-400px lt-sm:w-300px">
        <header class="flex-y-center justify-between">
          <SystemLogo class="size-64px lt-sm:size-48px" />
          <h3 class="text-24px text-primary font-500 lt-sm:text-20px">{{ displayTitle }}</h3>
          <div class="i-flex-col">
            <ThemeSchemaSwitch
              :theme-schema="themeStore.themeScheme"
              :show-tooltip="false"
              class="text-20px lt-sm:text-18px"
              @switch="themeStore.toggleThemeScheme"
            />
            <LangSwitch
              v-if="themeStore.header.multilingual.visible"
              :lang="appStore.locale"
              :lang-options="appStore.localeOptions"
              :show-tooltip="false"
              @change-lang="appStore.changeLocale"
            />
          </div>
        </header>
        <main class="pt-24px" style="padding-left: 15px; padding-right: 30px; padding-bottom: 30px">
          <NTabs v-if="hasExternalAuth" v-model:value="activeTab" type="segment" animated>
            <NTabPane name="external" :tab="shellStore.externalAuth?.modeLabel || '授权登录'">
              <NSpace vertical :size="14" class="pt-16px">
                <NButton type="primary" size="large" round block :loading="extLoading" @click="startExternalAuth">
                  {{ shellStore.externalAuth?.modeLabel || '立即前往授权登录' }}
                </NButton>
                <div v-if="shellStore.loginSubtitle" class="text-12px text-gray-500 text-center">
                  {{ shellStore.loginSubtitle }}
                </div>
              </NSpace>
            </NTabPane>
            <NTabPane name="admin" :tab="$t(loginModuleRecord['pwd-login'])">
              <div class="pt-16px">
                <PwdLogin />
              </div>
            </NTabPane>
          </NTabs>
          <template v-else>
            <h3 class="text-18px text-primary font-medium">{{ $t(loginModuleRecord['pwd-login']) }}</h3>
            <div class="pt-24px">
              <PwdLogin />
            </div>
          </template>
        </main>
      </div>
    </NCard>
  </div>
</template>

<style scoped></style>

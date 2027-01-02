<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { loginModuleRecord } from '@/constants/app';
import { useAppStore } from '@/store/modules/app';
import { useShellStore } from '@/store/modules/shell';
import { useThemeStore } from '@/store/modules/theme';
import { isAdminLoginMode } from '@/utils/auth/external-auth';
import { $t } from '@/locales';
import ExternalAuthPanel from './modules/external-auth-panel.vue';
import PasswordRecovery from './modules/password-recovery.vue';
import PwdLogin from './modules/pwd-login.vue';

const route = useRoute();
const router = useRouter();
const recovering = computed(() => route.query.recovery === '1');

function switchRecovery(enabled: boolean) {
  return router.replace({ query: { ...route.query, recovery: enabled ? '1' : undefined } });
}

const appStore = useAppStore();
const themeStore = useThemeStore();
const shellStore = useShellStore();

const activeTab = ref<'external' | 'admin'>(isAdminLoginMode() ? 'admin' : 'external');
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

const displayTitle = computed(() => {
  if (shellStore.multiTenant && shellStore.companyName && !shellStore.isPlatformHost) {
    return shellStore.companyName;
  }
  const st = shellStore.siteTitle.trim();
  if (st && st !== '{{NAME}}') return st;
  return $t('system.title');
});
</script>

<template>
  <div class="login-shell">
    <div class="login-panel">
      <aside class="login-brand" aria-hidden="true">
        <strong>Zan<span>.</span></strong>
        <img src="@/assets/zanzi.webp" alt="" width="400" height="400" />
      </aside>
      <div class="login-card-inner">
        <header class="flex-y-center justify-between gap-12px">
          <div class="flex-y-center gap-12px min-w-0">
            <SystemLogo class="size-42px shrink-0 lt-sm:size-36px" />
            <div class="min-w-0">
              <h1 class="m-0 break-words text-20px font-600 tracking--0.015em lt-sm:text-18px">
                {{ displayTitle }}
              </h1>
              <p v-if="shellStore.loginSubtitle && !hasExternalAuth" class="m-0 mt-2px text-12px opacity-65">
                {{ shellStore.loginSubtitle }}
              </p>
            </div>
          </div>
          <div class="flex-y-center gap-2px shrink-0">
            <ThemeSchemaSwitch
              :theme-schema="themeStore.themeScheme"
              :show-tooltip="false"
              class="text-18px"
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
        <main class="pt-24px">
          <PasswordRecovery v-if="recovering" @back="switchRecovery(false)" />
          <NTabs v-else-if="hasExternalAuth" v-model:value="activeTab" type="segment" animated>
            <NTabPane name="external" :tab="shellStore.externalAuth?.modeLabel || '授权登录'">
              <ExternalAuthPanel />
            </NTabPane>
            <NTabPane name="admin" :tab="$t(loginModuleRecord['pwd-login'])">
              <div class="pt-16px">
                <PwdLogin />
              </div>
            </NTabPane>
          </NTabs>
          <template v-else>
            <div class="mb-16px text-15px font-600">
              {{ $t(loginModuleRecord['pwd-login']) }}
            </div>
            <PwdLogin />
          </template>
          <NButton v-if="!recovering && activeTab === 'admin'" class="mt-16px" text type="primary" @click="switchRecovery(true)">
            {{ $t('page.login.pwdLogin.forgetPassword') }}
          </NButton>
        </main>
      </div>
    </div>
  </div>
</template>

<style scoped>
.login-shell {
  display: flex;
  height: 100%;
  overflow: auto;
  padding: var(--zan-gutter);
  background: var(--zan-canvas);
}
.login-panel {
  margin: auto;
  width: min(100%, 920px);
  display: grid;
  grid-template-columns: 1fr 1.12fr;
  background: var(--zan-surface);
  border: 1px solid var(--zan-line);
  border-radius: 20px;
  overflow: hidden;
  box-shadow: 0 20px 64px rgb(15 20 40 / 8%);
}
.login-brand {
  position: relative;
  background: var(--zan-volt);
  color: white;
  min-height: 510px;
}
.login-brand strong {
  display: block;
  padding: 24px 36px;
  font: 900 58px/1.1 system-ui, sans-serif;
  letter-spacing: -.07em;
}
.login-brand span { color: var(--zan-spark); }
.login-brand img {
  position: absolute;
  width: 94%;
  height: auto;
  left: 3%;
  bottom: -2%;
}
.login-card-inner {
  min-width: 0;
  align-self: center;
  padding: clamp(22px, 4vw, 56px);
}
@media (max-width: 800px) {
  .login-panel { width: min(100%, 448px); grid-template-columns: 100%; }
  .login-brand { display: none; }
}
</style>

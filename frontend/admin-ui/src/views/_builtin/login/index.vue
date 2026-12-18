<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { NAlert, NButton, NCollapse, NCollapseItem, NForm, NFormItem, NInput, NSpace } from 'naive-ui';
import { loginModuleRecord } from '@/constants/app';
import { request } from '@/service/request';
import { useAppStore } from '@/store/modules/app';
import { useAuthStore } from '@/store/modules/auth';
import { useShellStore } from '@/store/modules/shell';
import { useThemeStore } from '@/store/modules/theme';
import {
  clearExternalAuthAttemptFlag,
  detectQianniuEnv,
  extractExternalToken,
  isAdminLoginMode,
  type QianniuContext
} from '@/utils/external-auth';
import { $t } from '@/locales';
import PwdLogin from './modules/pwd-login.vue';

const appStore = useAppStore();
const authStore = useAuthStore();
const themeStore = useThemeStore();
const shellStore = useShellStore();

const activeTab = ref<'external' | 'admin'>(isAdminLoginMode() ? 'admin' : 'external');
const extLoading = ref(false);
const mockNick = ref('');
const agentUsername = ref('');
const agentPassword = ref('');
const qnInfo = ref<QianniuContext>({ inQianniu: false, userNick: '', subuserNick: '', sessionKey: '' });

const hasExternalAuth = computed(() => Boolean(shellStore.externalAuth?.enabled));
const agentLoginCfg = computed(() => {
  const cfg = shellStore.externalAuth?.agentLogin;
  return cfg?.enabled && cfg?.url ? cfg : null;
});
const mockQuickCfg = computed(() => {
  const ext = shellStore.externalAuth;
  const cfg = ext?.mockQuickLogin;
  return ext?.mockMode && cfg?.enabled && cfg?.url ? cfg : null;
});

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

watch(
  () => mockQuickCfg.value?.defaultNick,
  val => {
    if (val && !mockNick.value) {
      mockNick.value = val;
    }
  },
  { immediate: true }
);

onMounted(() => {
  qnInfo.value = detectQianniuEnv();
  shellStore.initShellMeta(true);
});

async function submitExternalPayload(url: string, data: Record<string, any>, successMsg: string) {
  extLoading.value = true;
  try {
    clearExternalAuthAttemptFlag();
    const res = await request<Record<string, any>>({
      url,
      method: 'post',
      data
    });
    if (res?.error) {
      const msg = (res.error as any)?.response?.data?.msg || res.error.message || '登录失败';
      window.$message?.error(msg);
      return;
    }
    const payload = res?.data || {};
    if (extractExternalToken(payload)) {
      const ok = await authStore.loginByExternalPayload(payload, true);
      if (ok) {
        window.$message?.success(successMsg);
      }
    } else {
      window.$message?.error('登录响应缺少有效令牌');
    }
  } finally {
    extLoading.value = false;
  }
}

async function doMockQuickLogin(expired: boolean) {
  const cfg = mockQuickCfg.value;
  if (!cfg) return;
  const baseNick = mockNick.value.trim() || cfg.defaultNick || '沙箱测试店';
  const userNick = expired ? `${baseNick}_已到期` : baseNick;
  await submitExternalPayload(
    cfg.url,
    { userNick, expired },
    expired ? '已切入到期测试账号' : '登录成功'
  );
}

async function doAgentLogin() {
  const cfg = agentLoginCfg.value;
  if (!cfg) return;
  if (!agentUsername.value.trim() || !agentPassword.value) {
    window.$message?.warning('请输入账号和密码');
    return;
  }
  await submitExternalPayload(
    cfg.url,
    { username: agentUsername.value.trim(), password: agentPassword.value },
    '登录成功'
  );
}

async function startExternalAuth() {
  const ext = shellStore.externalAuth;
  if (!ext?.enabled || extLoading.value) return;
  if (ext.mockMode && mockQuickCfg.value && mockQuickCfg.value.autoOnPrimary !== false) {
    await doMockQuickLogin(false);
    return;
  }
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
          <NTabs v-if="hasExternalAuth" v-model:value="activeTab" type="segment" animated>
            <NTabPane name="external" :tab="shellStore.externalAuth?.modeLabel || '授权登录'">
              <NSpace vertical :size="14" class="pt-16px">
                <NAlert
                  v-if="shellStore.externalAuth?.qianniuHint && qnInfo.inQianniu"
                  type="info"
                  :title="`检测到工作台容器环境：${qnInfo.userNick || '正在识别账号...'}`"
                />
                <NButton type="primary" size="large" block :loading="extLoading" @click="startExternalAuth">
                  {{ shellStore.externalAuth?.primaryButtonText || shellStore.externalAuth?.modeLabel || '立即前往授权登录' }}
                </NButton>
                <div v-if="shellStore.loginSubtitle" class="text-12px opacity-65 text-center">
                  {{ shellStore.loginSubtitle }}
                </div>

                <NCollapse
                  v-if="agentLoginCfg || mockQuickCfg"
                  class="mt-6px pt-10px border-t border-dashed border-gray-200 dark:border-gray-700"
                >
                  <NCollapseItem v-if="agentLoginCfg" :title="agentLoginCfg.title || '代理账号密码登录'" name="agentPwd">
                    <NForm label-placement="top" size="small">
                      <NFormItem :label="agentLoginCfg.usernameLabel || '账号名称'">
                        <NInput
                          v-model:value="agentUsername"
                          :placeholder="agentLoginCfg.usernamePlaceholder || '请输入账号名称'"
                        />
                      </NFormItem>
                      <NFormItem :label="agentLoginCfg.passwordLabel || '登录密码'">
                        <NInput
                          v-model:value="agentPassword"
                          type="password"
                          show-password-on="click"
                          :placeholder="agentLoginCfg.passwordPlaceholder || '请输入登录密码'"
                          @keyup.enter="doAgentLogin"
                        />
                      </NFormItem>
                      <NButton block type="primary" ghost :loading="extLoading" @click="doAgentLogin">
                        使用代理账号密码登录
                      </NButton>
                    </NForm>
                  </NCollapseItem>

                  <NCollapseItem v-if="mockQuickCfg" :title="mockQuickCfg.title || '开发者沙箱调试入口'" name="sandbox">
                    <NForm label-placement="top" size="small">
                      <NFormItem :label="mockQuickCfg.nickLabel || '沙箱测试账号'">
                        <NInput v-model:value="mockNick" placeholder="请输入沙箱测试名称" />
                      </NFormItem>
                      <NSpace vertical :size="8">
                        <NButton block :loading="extLoading" @click="doMockQuickLogin(false)">
                          以指定沙箱账号进入
                        </NButton>
                        <NButton
                          v-if="mockQuickCfg.allowExpiredTest"
                          size="small"
                          dashed
                          type="error"
                          block
                          :loading="extLoading"
                          @click="doMockQuickLogin(true)"
                        >
                          {{ mockQuickCfg.expiredLabel || '模拟到期账号登录（验证 406 拦截）' }}
                        </NButton>
                      </NSpace>
                    </NForm>
                  </NCollapseItem>
                </NCollapse>
              </NSpace>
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

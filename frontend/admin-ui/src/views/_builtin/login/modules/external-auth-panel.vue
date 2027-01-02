<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { NAlert, NButton, NCollapse, NCollapseItem, NForm, NFormItem, NInput, NSpace } from 'naive-ui';
import { request } from '@/service/request';
import { useAuthStore } from '@/store/modules/auth';
import { useShellStore } from '@/store/modules/shell';
import {
  clearExternalAuthAttemptFlag,
  detectQianniuEnv,
  extractExternalToken,
  type QianniuContext
} from '@/utils/auth/external-auth';

defineOptions({
  name: 'ExternalAuthPanel'
});

const authStore = useAuthStore();
const shellStore = useShellStore();

const extLoading = ref(false);
const mockNick = ref('');
const agentUsername = ref('');
const agentPassword = ref('');
const qnInfo = ref<QianniuContext>({ inQianniu: false, userNick: '', subuserNick: '', sessionKey: '' });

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
});

type UnknownRecord = Record<string, unknown>;

function extractRequestErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const record = err as UnknownRecord;
    const resp = record.response && typeof record.response === 'object' ? (record.response as UnknownRecord) : null;
    const respData = resp?.data && typeof resp.data === 'object' ? (resp.data as UnknownRecord) : null;
    if (typeof respData?.msg === 'string' && respData.msg) return respData.msg;
    if (typeof record.message === 'string' && record.message) return record.message;
  }
  return fallback;
}

async function submitExternalPayload(url: string, data: UnknownRecord, successMsg: string) {
  extLoading.value = true;
  try {
    clearExternalAuthAttemptFlag();
    const res = await request<UnknownRecord>({
      url,
      method: 'post',
      data
    });
    if (res?.error) {
      window.$message?.error(extractRequestErrorMessage(res.error, '登录失败'));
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
      const res = await request<UnknownRecord>({
        url: ext.authorizeEndpoint,
        method: 'get'
      });
      if (!res?.error && res?.data?.authorizeUrl) {
        targetUrl = String(res.data.authorizeUrl).trim();
      }
    }
    if (targetUrl && /^(?:\/(?!\/)|https?:\/\/)/i.test(targetUrl)) {
      window.location.assign(targetUrl);
    } else if (targetUrl) {
      window.$message?.error('外部授权跳转地址不合法');
    } else {
      window.$message?.warning('当前未配置外部授权跳转地址');
    }
  } finally {
    extLoading.value = false;
  }
}
</script>

<template>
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
</template>

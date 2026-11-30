<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { NAlert, NButton, NDescriptions, NDescriptionsItem, NInput, NSpace, NTag } from 'naive-ui';
import { copyText } from '@/utils/clipboard';
import type { ApiEndpoint } from './api-docs-parser';

interface Props {
  endpoint: ApiEndpoint;
}

const props = defineProps<Props>();

const tryLoading = ref(false);
const tryPathParams = reactive<Record<string, string>>({});
const tryQueryParams = reactive<Record<string, string>>({});
const tryBodyText = ref('{}');
const tryResult = ref<{
  status: number;
  statusText: string;
  elapsedMs: number;
  contentType: string;
  body: string;
  error?: string;
} | null>(null);

const pathParams = computed(() => (props.endpoint.params || []).filter(p => p.in === 'path'));
const queryParams = computed(() => (props.endpoint.params || []).filter(p => p.in === 'query'));

let tryAbortController: AbortController | null = null;
let trySeq = 0;

function cancelActiveTryRequest() {
  trySeq += 1;
  tryAbortController?.abort();
  tryAbortController = null;
  tryLoading.value = false;
}

function syncFromEndpoint(ep: ApiEndpoint) {
  cancelActiveTryRequest();
  tryResult.value = null;
  Object.keys(tryPathParams).forEach(k => {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete tryPathParams[k];
  });
  Object.keys(tryQueryParams).forEach(k => {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete tryQueryParams[k];
  });
  for (const p of ep.params) {
    if (p.in === 'path') tryPathParams[p.name] = p.defaultVal || '';
    if (p.in === 'query') tryQueryParams[p.name] = p.defaultVal || '';
  }
  tryBodyText.value = ep.bodyExample || '{}';
}

watch(
  () => props.endpoint,
  ep => {
    syncFromEndpoint(ep);
  },
  { immediate: true }
);

async function copyResultBody() {
  if (!tryResult.value?.body) return;
  const ok = await copyText(tryResult.value.body);
  if (ok) window.$message?.success('已复制响应');
  else window.$message?.error('复制失败');
}

async function sendTryRequest() {
  const ep = props.endpoint;
  tryLoading.value = true;
  tryResult.value = null;

  let resolvedPath = ep.path;
  for (const p of pathParams.value) {
    resolvedPath = resolvedPath.replace(`{${p.name}}`, encodeURIComponent(tryPathParams[p.name] || '1'));
  }
  const qsEntries = queryParams.value
    .map(p => [p.name, tryQueryParams[p.name]] as const)
    .filter(([, v]) => v !== undefined && v !== '');
  if (qsEntries.length > 0) {
    const qs = qsEntries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    resolvedPath += (resolvedPath.includes('?') ? '&' : '?') + qs;
  }

  tryAbortController?.abort();
  const controller = new AbortController();
  tryAbortController = controller;
  const reqId = ++trySeq;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 30000);

  const init: RequestInit = {
    method: ep.method,
    credentials: 'include',
    headers: {},
    signal: controller.signal
  };
  if (ep.method !== 'GET' && ep.method !== 'HEAD') {
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
    init.body = tryBodyText.value || '{}';
  }

  const t0 = performance.now();
  try {
    const resp = await fetch(resolvedPath, init);
    const elapsedMs = Math.round(performance.now() - t0);
    const contentType = resp.headers.get('content-type') || '';
    const rawText = await resp.text();
    if (reqId !== trySeq) return;
    let pretty = rawText;
    if (contentType.includes('json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
      try {
        pretty = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        // keep raw text
      }
    }
    tryResult.value = {
      status: resp.status,
      statusText: resp.statusText,
      elapsedMs,
      contentType,
      body: pretty
    };
  } catch (err: any) {
    if (reqId !== trySeq) return;
    if (err?.name === 'AbortError' && !timedOut) return;
    tryResult.value = {
      status: 0,
      statusText: timedOut ? 'Timeout' : 'Network Error',
      elapsedMs: Math.round(performance.now() - t0),
      contentType: '',
      body: '',
      error: timedOut ? '请求超时（30s）' : err?.message || '请求失败'
    };
  } finally {
    clearTimeout(timer);
    if (reqId === trySeq) {
      tryLoading.value = false;
    }
  }
}

onBeforeUnmount(() => {
  cancelActiveTryRequest();
});
</script>

<template>
  <div class="try-panel">
    <NAlert type="info" :bordered="false" class="mb-12px">
      调试请求将直接使用当前已登录管理后台会话（Cookie）发送至 <code>{{ endpoint.path }}</code>，请谨慎调试写操作接口。
    </NAlert>

    <div v-if="pathParams.length > 0" class="mb-14px">
      <div class="text-13px font-600 mb-6px">Path 参数</div>
      <NDescriptions bordered size="small" :column="1" label-placement="left">
        <NDescriptionsItem v-for="p in pathParams" :key="p.name" :label="p.name">
          <NInput v-model:value="tryPathParams[p.name]" size="small" :placeholder="`输入 ${p.name}`" />
        </NDescriptionsItem>
      </NDescriptions>
    </div>

    <div v-if="queryParams.length > 0" class="mb-14px">
      <div class="text-13px font-600 mb-6px">Query 参数</div>
      <NDescriptions bordered size="small" :column="1" label-placement="left">
        <NDescriptionsItem v-for="p in queryParams" :key="p.name" :label="p.name">
          <NInput
            v-model:value="tryQueryParams[p.name]"
            size="small"
            :placeholder="p.defaultVal ? `默认: ${p.defaultVal}` : `输入 ${p.name}`"
          />
        </NDescriptionsItem>
      </NDescriptions>
    </div>

    <div v-if="endpoint.method !== 'GET' && endpoint.method !== 'HEAD'" class="mb-14px">
      <div class="text-13px font-600 mb-6px">JSON 请求体</div>
      <NInput
        v-model:value="tryBodyText"
        type="textarea"
        :autosize="{ minRows: 4, maxRows: 12 }"
        placeholder='{"key": "value"}'
        style="font-family: monospace"
      />
    </div>

    <NSpace class="mb-12px">
      <NButton type="primary" size="small" :loading="tryLoading" @click="sendTryRequest">
        发送 {{ endpoint.method }} 请求
      </NButton>
      <NButton size="small" @click="tryResult = null">清空结果</NButton>
    </NSpace>

    <div v-if="tryResult" class="mb-14px">
      <div class="flex items-center justify-between mb-6px">
        <NSpace align="center" :size="8">
          <span class="text-13px font-600">响应结果</span>
          <NTag size="small" :type="tryResult.status >= 200 && tryResult.status < 300 ? 'success' : 'error'">
            HTTP {{ tryResult.status }} {{ tryResult.statusText }}
          </NTag>
          <NTag size="small" :bordered="false">{{ tryResult.elapsedMs }} ms</NTag>
        </NSpace>
        <NButton v-if="tryResult.body" size="tiny" quaternary @click="copyResultBody">复制响应</NButton>
      </div>
      <NAlert v-if="tryResult.error" type="error" :title="tryResult.error" />
      <pre v-else class="try-code">{{ tryResult.body || '(空响应体)' }}</pre>
    </div>
  </div>
</template>

<style scoped>
.try-code {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.5;
  overflow: auto;
  max-height: 420px;
  background: rgba(15, 23, 42, 0.05);
  border: 1px solid var(--n-border-color, #e5e7eb);
}
</style>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NButton, NCard, NResult, NSkeleton } from 'naive-ui';
import { listConfAsync } from '@/service/api/common';
import type { ListConfResponse } from '@/service/protocol';
import { useShellStore } from '@/store/modules/shell';
import { usePageActivity } from '@/components/zan-grid/composables/useVisiblePage';
import { createPageTypeResolver, normalizePageType } from '@/components/zan-grid/protocol/page-type-registry';

const resolvePageTypeComponent = createPageTypeResolver(defineAsyncComponent);

const route = useRoute();
const shellStore = useShellStore();
const active = usePageActivity();

// Query-specific tabs have immutable filters. Only a single-tab route can
// receive a different query in the same cached instance.
const boundPath = route.path;
const boundName = (route.name as string) || 'default';

const activeQuery = ref<Record<string, unknown>>({ ...route.query });
const apiObj = ref<string>(route.fullPath);

const tab = computed(() => String(activeQuery.value.tab || ''));
const tableParams = computed<Record<string, unknown>>(() => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(activeQuery.value || {})) {
    if (k === 'tab') continue;
    if (Array.isArray(v)) out[k] = v[0];
    else if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
});

const loading = ref(true);
const loadError = ref('');
const pageConf = ref<ListConfResponse | null>(null);
let confAbortController: AbortController | null = null;

const pageType = computed(() => normalizePageType(pageConf.value));
const resolvedPage = computed(() => resolvePageTypeComponent(pageType.value));
const resolvedPageProps = computed<Record<string, unknown>>(() => {
  const entry = resolvedPage.value;
  if (!entry) return {};
  if (entry.kind === 'table') {
    return {
      tableName: boundName,
      apiObj: apiObj.value,
      tab: tab.value,
      tableParams: tableParams.value,
      prefetchedConf: pageConf.value
    };
  }
  return {
    apiObj: apiObj.value,
    conf: pageConf.value || {}
  };
});

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; name?: string };
  return e.code === 'ERR_CANCELED' || e.name === 'CanceledError' || e.name === 'AbortError';
}

function extractErrorMessage(err: unknown): string {
  if (!err || typeof err !== 'object') return '加载页面配置失败';
  const e = err as { response?: { data?: { msg?: string } }; message?: string };
  return e.response?.data?.msg || e.message || '加载页面配置失败';
}

async function loadPageConf() {
  if (!apiObj.value) return;
  confAbortController?.abort();
  loading.value = true;
  if (!active.value) return;
  const controller = new AbortController();
  confAbortController = controller;
  loadError.value = '';
  try {
    const res = await listConfAsync(
      apiObj.value,
      { ...shellStore.contextParams, ...tableParams.value },
      controller.signal
    );
    if (controller.signal.aborted) return;
    if (res?.error) {
      if (isAbortError(res.error)) return;
      loadError.value = extractErrorMessage(res.error);
      pageConf.value = null;
      return;
    }
    pageConf.value = (res?.data && typeof res.data === 'object' ? res.data : {}) as ListConfResponse;
  } catch (err: unknown) {
    if (controller.signal.aborted || isAbortError(err)) return;
    loadError.value = extractErrorMessage(err);
    pageConf.value = null;
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}

onMounted(loadPageConf);
onBeforeUnmount(() => confAbortController?.abort());

watch(active, visible => {
  if (!loading.value) return;
  if (visible) loadPageConf();
  else confAbortController?.abort();
});

watch(
  () => shellStore.contextRevision,
  () => {
    if (loading.value) loadPageConf();
  }
);

if (!route.meta.multiTab) {
  watch(
    () => route.fullPath,
    nextFullPath => {
      if (route.path !== boundPath || nextFullPath === apiObj.value) return;
      activeQuery.value = { ...route.query };
      apiObj.value = nextFullPath;
      loadPageConf();
    }
  );
}
</script>

<template>
  <div class="min-h-0 flex-col-stretch overflow-hidden">
    <NCard :bordered="false" size="small" class="card-wrapper flex-1-hidden">
      <div v-if="loading" class="h-full" role="status" aria-label="正在加载页面">
        <NSkeleton text width="30%" :height="28" />
        <NSkeleton text :repeat="5" :height="36" />
      </div>
      <NResult v-else-if="loadError" status="warning" title="页面配置加载失败" :description="loadError">
        <template #footer><NButton @click="loadPageConf">重新加载</NButton></template>
      </NResult>
      <component :is="resolvedPage.component" v-else-if="resolvedPage" v-bind="resolvedPageProps" />
      <NResult
        v-else
        status="info"
        :title="`未注册的页面类型：${pageType}`"
        description="请升级前端壳以支持该 PageType 声明。"
      />
    </NCard>
  </div>
</template>

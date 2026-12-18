<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NButton, NCard, NResult, NSkeleton } from 'naive-ui';
import { listConfAsync } from '@/service/api/common';
import { useShellStore } from '@/store/modules/shell';

const ZanTable = defineAsyncComponent(() => import('@/components/zan-grid/ZanTable.vue'));
const BiDashboardPage = defineAsyncComponent(() => import('@/components/zan-grid/BiDashboardPage.vue'));
const DynamicFormPage = defineAsyncComponent(() => import('@/components/zan-grid/DynamicFormPage.vue'));
const MediaGalleryPage = defineAsyncComponent(() => import('@/components/zan-grid/MediaGalleryPage.vue'));
const DynamicDashboardPage = defineAsyncComponent(() => import('@/components/zan-grid/DynamicDashboardPage.vue'));
const WikiSpacePage = defineAsyncComponent(() => import('@/components/zan-grid/WikiSpacePage.vue'));
const CoderWorkbenchPage = defineAsyncComponent(() => import('@/components/zan-grid/CoderWorkbenchPage.vue'));
const ApiDocsPage = defineAsyncComponent(() => import('@/components/zan-grid/ApiDocsPage.vue'));
const WorkflowCanvasPage = defineAsyncComponent(() => import('@/components/zan-grid/WorkflowCanvasPage.vue'));

const route = useRoute();
const shellStore = useShellStore();

// Lock this KeepAlive component instance to the route path it was mounted for so
// navigating to other routes never causes inactive cached pages to re-fetch their conf.
const boundPath = route.path;
const boundName = (route.name as string) || 'default';

const activeQuery = ref<Record<string, any>>({ ...route.query });
const activeFullPath = ref<string>(route.fullPath);

const tableName = computed(() => boundName);
const apiObj = computed(() => activeFullPath.value);
const tab = computed(() => (activeQuery.value.tab as string) || '');
const routeQueryParams = computed<Record<string, any>>(() => {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(activeQuery.value || {})) {
    if (k === 'tab') continue;
    if (Array.isArray(v)) out[k] = v[0];
    else if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
});
const tableParams = computed(() => ({ ...routeQueryParams.value }));

const loading = ref(true);
const loadError = ref('');
const pageConf = ref<Record<string, any> | null>(null);
let confAbortController: AbortController | null = null;
let confSeq = 0;

const pageType = computed(() => {
  const raw = pageConf.value?.PageType ?? pageConf.value?.pageType ?? 'table';
  return String(raw || 'table').trim().toLowerCase() || 'table';
});

function isAbortError(err: any): boolean {
  return err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError';
}

async function loadPageConf() {
  if (!apiObj.value) return;
  confAbortController?.abort();
  const controller = new AbortController();
  confAbortController = controller;
  const reqId = ++confSeq;
  loading.value = true;
  loadError.value = '';
  try {
    const res = await listConfAsync(
      apiObj.value,
      { ...shellStore.contextParams, ...routeQueryParams.value },
      controller.signal
    );
    if (reqId !== confSeq || controller.signal.aborted) return;
    if (res?.error) {
      if (isAbortError(res.error)) return;
      loadError.value = (res.error as any)?.response?.data?.msg || res.error.message || '加载页面配置失败';
      pageConf.value = null;
      return;
    }
    pageConf.value = (res?.data && typeof res.data === 'object' ? res.data : {}) as Record<string, any>;
  } catch (err: any) {
    if (reqId !== confSeq || isAbortError(err)) return;
    loadError.value = err?.message || '加载页面配置失败';
    pageConf.value = null;
  } finally {
    if (reqId === confSeq) {
      loading.value = false;
    }
  }
}

onMounted(() => {
  loadPageConf();
});

onBeforeUnmount(() => {
  confSeq += 1;
  confAbortController?.abort();
  confAbortController = null;
});

watch(
  () => route.fullPath,
  nextFullPath => {
    if (route.path !== boundPath) return;
    if (nextFullPath && nextFullPath !== activeFullPath.value) {
      activeQuery.value = { ...route.query };
      activeFullPath.value = nextFullPath;
      loadPageConf();
    }
  }
);

const handleDataChange = (_res: any, _tableData: any[]) => {};
const handleDataReload = (_tableData: any[]) => {};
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
      <ZanTable
        v-else-if="pageType === 'crud' || pageType === 'table' || pageType === 'vlist'"
        :table-name="tableName"
        :api-obj="apiObj"
        :tab="tab"
        :table-params="tableParams"
        :prefetched-conf="pageConf"
        @data-change="handleDataChange"
        @data-reload="handleDataReload"
      />
      <BiDashboardPage
        v-else-if="pageType === 'bi'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <DynamicFormPage
        v-else-if="pageType === 'form'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <MediaGalleryPage
        v-else-if="pageType === 'media'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <DynamicDashboardPage
        v-else-if="pageType === 'dashboard'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <WikiSpacePage
        v-else-if="pageType === 'wiki'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <CoderWorkbenchPage
        v-else-if="pageType === 'coder'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <ApiDocsPage
        v-else-if="pageType === 'apidocs'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <WorkflowCanvasPage
        v-else-if="pageType === 'workflow' || pageType === 'canvas'"
        :api-obj="apiObj"
        :conf="pageConf || {}"
      />
      <NResult
        v-else
        status="info"
        :title="`未注册的页面类型：${pageType}`"
        description="请升级前端壳以支持该 PageType 声明。"
      />
    </NCard>
  </div>
</template>

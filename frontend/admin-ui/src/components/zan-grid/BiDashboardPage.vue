<script setup lang="ts">
import { computed, defineAsyncComponent, reactive, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import { NAlert, NButton, NSpin, NTag } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useShellStore } from '@/store/modules/shell';
import { downloadUrlInPlace } from '@/utils/download';
import BiPanelsGrid from './bi-dashboard/BiPanelsGrid.vue';
import BiTablesSection from './bi-dashboard/BiTablesSection.vue';
import { resolveBiTables } from './bi-dashboard/bi-table-columns';
import { getButtonType } from './column-helpers';
import {
  filterControlValue,
  getFilterPlaceholder,
  getFormComponent,
  isInstantFilterType,
  useZanFilterBar
} from './composables/useZanFilterBar';
import { useVisiblePage } from './composables/useVisiblePage';
import DashboardMetrics from './dashboard/DashboardMetrics.vue';
import { createPageQuery } from './page-query';
import { useLayerScope } from './layer-helper';
import { normalizeHeaderCharts, normalizeSummaryCards, type HeaderChartSpec } from './protocol-normalizer';

const HeaderChartStrip = defineAsyncComponent(() => import('./HeaderChartStrip.vue'));
const GeneralForm = defineAsyncComponent(() => import('./forms/GeneralForm.vue'));
const ConfirmActionModal = defineAsyncComponent(() => import('./forms/ConfirmActionModal.vue'));
const DetailDrawer = defineAsyncComponent(() => import('./forms/DetailDrawer.vue'));

interface Props {
  apiObj: string;
  conf: Record<string, any>;
}

const props = defineProps<Props>();
const router = useRouter();
const shellStore = useShellStore();
const authorizedPaths = computed(() => new Set(router.getRoutes().map(route => route.path)));
const { openNaiveLayer } = useLayerScope();

const loading = ref(false);
const loadError = ref('');
const liveData = shallowRef<Record<string, any>>({});
const filterParams = reactive<Record<string, any>>({});
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let appliedFilters: Record<string, any> = {};
let needsRefresh = true;
const reportQuery = createPageQuery<{ url: string; method: string; payload: Record<string, any> }>();

const title = computed(() => String(props.conf?.title || props.conf?.Title || '数据总览'));
const subtitle = computed(() => String(props.conf?.subtitle || props.conf?.description || ''));
const dataUrl = computed(() => String(props.conf?.dataUrl || props.conf?.DataUrl || '').trim());
const dataMethod = computed(() => String(props.conf?.dataMethod || 'get').toLowerCase());
const autoRefreshSec = computed(() => Math.max(0, Number(props.conf?.autoRefreshSec || 0)));

const filterItems = computed<any[]>(() =>
  Array.isArray(props.conf?.Filters) ? props.conf.Filters : Array.isArray(props.conf?.filters) ? props.conf.filters : []
);
const { initFormItemOptions, clearOptionsCache, getComponentProps } = useZanFilterBar({
  items: filterItems,
  isLocal: () => false
});

const topActions = computed<any[]>(() =>
  Array.isArray(props.conf?.Tools) ? props.conf.Tools : Array.isArray(props.conf?.actions) ? props.conf.actions : []
);

const alerts = computed<Array<Record<string, any>>>(() => {
  const raw = liveData.value?.alerts ?? props.conf?.alerts;
  return Array.isArray(raw) ? raw : [];
});

const summaryCards = computed(() => {
  const raw = liveData.value?.summary ?? liveData.value?.Summary ?? props.conf?.summary ?? props.conf?.Summary;
  return normalizeSummaryCards(raw).map((card, index) => ({
    ...card,
    key: `${index}-${card.label}`,
    subText: card.subtitle || '',
    icon: 'mdi:chart-bar',
    path: card.route
  }));
});

const charts = computed<HeaderChartSpec[]>(() => {
  const raw = liveData.value?.charts ?? liveData.value?.Charts ?? props.conf?.charts ?? props.conf?.Charts;
  return normalizeHeaderCharts(raw);
});

const panels = computed<Array<Record<string, any>>>(() => {
  const raw = liveData.value?.panels ?? props.conf?.panels;
  return Array.isArray(raw) ? raw : [];
});

const tables = computed<Array<Record<string, any>>>(() => resolveBiTables(props.conf?.tables, liveData.value));

const updatedAtText = computed(() => {
  const val = liveData.value?.updatedAt || props.conf?.updatedAt;
  return val ? String(val) : '';
});

function initDefaultFilters() {
  for (const item of filterItems.value) {
    const field = String(item?.Field || item?.field || '').trim();
    if (!field) continue;
    if (filterParams[field] === undefined && item.defaultValue !== undefined) {
      filterParams[field] = item.defaultValue;
    }
  }
}

function fetchData() {
  // A scheduled refresh must never submit a partially typed search.
  appliedFilters = {};
  for (const [key, value] of Object.entries(filterParams)) {
    if (value !== undefined && value !== null && value !== '') {
      appliedFilters[key] = Array.isArray(value) ? [...value] : value;
    }
  }
  return loadReport();
}

function stopRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = undefined;
  if (reportQuery.cancel()) needsRefresh = true;
  loading.value = false;
}

async function loadReport(background = false) {
  if (!dataUrl.value) return;
  if (!isVisible()) {
    needsRefresh = true;
    return;
  }
  const url = resolveCrudActionUrl(props.apiObj, dataUrl.value);
  const method = dataMethod.value === 'post' ? 'post' : 'get';
  const payload = { ...shellStore.contextParams, ...appliedFilters };
  const read = reportQuery.start({ url, method, payload });
  if (!read) return;
  needsRefresh = false;
  clearTimeout(refreshTimer);
  loading.value = !background;
  try {
    const res = await request<any>({
      url,
      method,
      signal: read.signal,
      ...(method === 'post' ? { data: payload } : { params: payload })
    });
    if (read.signal.aborted) return;
    if (res?.error) throw res.error;
    loadError.value = '';
    liveData.value = res?.data && typeof res.data === 'object' ? res.data : {};
  } catch (err: any) {
    if (!read.signal.aborted) loadError.value = err?.response?.data?.msg || err?.message || '加载面板数据失败';
  } finally {
    if (read.finish()) {
      loading.value = false;
      if (autoRefreshSec.value > 0 && isVisible()) {
        refreshTimer = setTimeout(() => loadReport(true), autoRefreshSec.value * 1000);
      }
    }
  }
}

function submitFilter(event: KeyboardEvent) {
  if (!event.isComposing && event.keyCode !== 229) fetchData();
}

function handleFilterChange(item: any, value: unknown) {
  filterParams[item.Field || item.field] = value;
  if (isInstantFilterType(item?.Type || item?.type) || String(item?.Type || item?.type || '').toLowerCase() === 'radio') {
    fetchData();
  }
}

function navigateToRoute(route?: string, query?: Record<string, any>) {
  if (!route) return;
  router.push({ path: route, query });
}

function openBiAction(act: any, row?: any) {
  if (!act) return;
  const mode = String(act.mode || act.Mode || '').toLowerCase();
  if (mode === 'route' || act.route) {
    navigateToRoute(String(act.route || act.targetUrl), act.query);
    return;
  }
  if (mode === 'download') {
    const url = resolveCrudActionUrl(props.apiObj, String(act.actionUrl || act.url || ''));
    if (url) downloadUrlInPlace(url);
    return;
  }
  if (mode === 'refresh' || String(act.Action || '').toLowerCase() === 'refresh') {
    fetchData();
    return;
  }
  const comp = mode === 'confirm' ? ConfirmActionModal : mode === 'detail' ? DetailDrawer : GeneralForm;
  const rows = row ? [row] : [];
  openNaiveLayer({
    title: String(act.Name || act.label || '操作'),
    component: comp,
    componentProps: {
      store: String(act.Action || act.label || 'Action'),
      apiObj: props.apiObj,
      local: false,
      params: filterParams,
      item: act,
      data: act,
      chooseRow: rows,
      onRefresh: () => fetchData()
    },
    area: [act.Width || act.width || (mode === 'confirm' ? '520px' : '720px'), act.Height || act.height || 'auto'],
    maxmin: mode !== 'confirm',
    resize: true,
    shade: true,
    closeBtn: true
  });
}

const isVisible = useVisiblePage(() => {
  if (needsRefresh || autoRefreshSec.value > 0) loadReport(!needsRefresh);
}, stopRefresh);

watch(
  [() => props.apiObj, () => props.conf],
  () => {
    stopRefresh();
    liveData.value = {};
    loadError.value = '';
    clearOptionsCache();
    for (const key of Object.keys(filterParams)) delete filterParams[key];
    initDefaultFilters();
    initFormItemOptions();
    fetchData();
  },
  { immediate: true }
);

watch(
  () => shellStore.contextRevision,
  () => {
    stopRefresh();
    liveData.value = {};
    clearOptionsCache();
    initFormItemOptions();
    loadReport();
  }
);
</script>

<template>
  <div class="bi-dashboard-page h-full overflow-auto">
    <div class="zan-page-heading flex flex-wrap items-center justify-between gap-10px mb-4">
      <div>
        <div class="flex flex-wrap items-center gap-8px">
          <h2>{{ title }}</h2>
          <NTag v-if="updatedAtText" size="tiny" :bordered="false" type="info">更新于 {{ updatedAtText }}</NTag>
        </div>
        <p v-if="subtitle">{{ subtitle }}</p>
      </div>

      <div class="flex flex-wrap items-center gap-8px">
        <template v-for="(item, idx) in filterItems" :key="item.Field || item.field || idx">
          <component
            :is="getFormComponent(item.Type || item.type)"
            :value="filterControlValue(item, filterParams)"
            v-bind="getComponentProps(item)"
            size="small"
            :placeholder="getFilterPlaceholder(item)"
            style="width: 148px; max-width: 100%"
            @update:value="handleFilterChange(item, $event)"
            @keydown.enter="submitFilter"
          />
        </template>

        <NButton
          v-for="(act, idx) in topActions"
          :key="`act_${idx}`"
          size="small"
          :type="getButtonType(act.Type || act.type)"
          @click="openBiAction(act)"
        >
          {{ act.Name || act.label }}
        </NButton>

        <NButton v-if="dataUrl" type="primary" size="small" :loading="loading" @click="fetchData">
          <template #icon>
            <icon-lucide-search v-if="filterItems.length" />
            <icon-lucide-refresh-cw v-else />
          </template>
          {{ filterItems.length ? '查询' : '刷新' }}
        </NButton>
      </div>
    </div>

    <NAlert
      v-for="(al, idx) in alerts"
      :key="`alert_${idx}`"
      class="mb-3"
      :type="(al.type || 'info') as any"
      :title="al.title"
      :show-icon="true"
    >
      <div class="flex flex-wrap items-center justify-between gap-8px">
        <span>{{ al.description || al.message }}</span>
        <NButton v-if="al.route" size="tiny" text type="primary" @click="navigateToRoute(al.route)">
          {{ al.actionText || '立即前往' }} →
        </NButton>
      </div>
    </NAlert>

    <NAlert v-if="loadError" type="warning" class="mb-3" role="alert">
      {{ loadError }}
      <NButton size="small" text type="warning" class="ml-3" :loading="loading" @click="loadReport()">重新加载</NButton>
    </NAlert>

    <NSpin :show="loading">
      <div class="flex flex-col gap-12px">
        <DashboardMetrics :cards="summaryCards" :allowed-paths="authorizedPaths" />
        <HeaderChartStrip v-if="charts.length" :charts="charts" />
        <BiPanelsGrid :panels="panels" @navigate="navigateToRoute" />
        <BiTablesSection :tables="tables" @navigate="navigateToRoute" @row-action="openBiAction" />
      </div>
    </NSpin>
  </div>
</template>

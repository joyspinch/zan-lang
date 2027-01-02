import { computed, defineAsyncComponent, reactive, ref, shallowRef, watch } from 'vue';
import { useRouter, type LocationQueryRaw } from 'vue-router';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useShellStore } from '@/store/modules/shell';
import { downloadUrlInPlace } from '@/utils/browser/download';
import {
  isInstantFilterType,
  useZanFilterBar
} from '../composables/useZanFilterBar';
import { useVisiblePage } from '../composables/useVisiblePage';
import { createPageQuery } from '../protocol/page-query';
import { useLayerScope } from '../layer-helper';
import { normalizeHeaderCharts, normalizeSummaryCards, type HeaderChartSpec } from '../protocol/protocol-normalizer';
import { resolveBiTables } from './bi-table-columns';

const GeneralForm = defineAsyncComponent(() => import('../forms/GeneralForm.vue'));
const ConfirmActionModal = defineAsyncComponent(() => import('../modals/ConfirmActionModal.vue'));
const DetailDrawer = defineAsyncComponent(() => import('../modals/DetailDrawer.vue'));

type UnknownRecord = Record<string, unknown>;

export interface BiFilterItem extends UnknownRecord {
  Field?: string;
  field?: string;
  Type?: string;
  type?: string;
  defaultValue?: unknown;
}

export interface BiActionItem extends UnknownRecord {
  Name?: string;
  label?: string;
  Type?: string;
  type?: string;
  Action?: string;
  mode?: string;
  Mode?: string;
  route?: string;
  targetUrl?: string;
  actionUrl?: string;
  url?: string;
  Width?: string;
  width?: string;
  Height?: string;
  height?: string;
}

export interface BiAlertItem extends UnknownRecord {
  type?: 'default' | 'info' | 'success' | 'warning' | 'error';
  title?: string;
  description?: string;
  message?: string;
  route?: string;
  actionText?: string;
}

interface RequestErrorShape {
  message?: string;
  response?: {
    data?: {
      msg?: string;
    };
  };
}

export interface BiDashboardProps {
  apiObj: string;
  conf: UnknownRecord;
}

export function useBiDashboard(props: BiDashboardProps) {
  const router = useRouter();
  const shellStore = useShellStore();
  const authorizedPaths = computed(() => new Set(router.getRoutes().map(route => route.path)));
  const { openNaiveLayer } = useLayerScope();

  const loading = ref(false);
  const loadError = ref('');
  const liveData = shallowRef<UnknownRecord>({});
  const filterParams = reactive<UnknownRecord>({});
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let appliedFilters: UnknownRecord = {};
  let needsRefresh = true;
  const reportQuery = createPageQuery<{ url: string; method: string; payload: UnknownRecord }>();

  const title = computed(() => String(props.conf?.title || props.conf?.Title || '数据总览'));
  const subtitle = computed(() => String(props.conf?.subtitle || props.conf?.description || ''));
  const dataUrl = computed(() => String(props.conf?.dataUrl || props.conf?.DataUrl || '').trim());
  const dataMethod = computed(() => String(props.conf?.dataMethod || 'get').toLowerCase());
  const autoRefreshSec = computed(() => Math.max(0, Number(props.conf?.autoRefreshSec || 0)));

  const filterItems = computed<BiFilterItem[]>(() =>
    Array.isArray(props.conf?.Filters)
      ? (props.conf.Filters as BiFilterItem[])
      : Array.isArray(props.conf?.filters)
        ? (props.conf.filters as BiFilterItem[])
        : []
  );
  const { initFormItemOptions, clearOptionsCache, getComponentProps } = useZanFilterBar({
    items: filterItems,
    isLocal: () => false
  });

  const topActions = computed<BiActionItem[]>(() =>
    Array.isArray(props.conf?.Tools)
      ? (props.conf.Tools as BiActionItem[])
      : Array.isArray(props.conf?.actions)
        ? (props.conf.actions as BiActionItem[])
        : []
  );

  const alerts = computed<BiAlertItem[]>(() => {
    const raw = liveData.value?.alerts ?? props.conf?.alerts;
    return Array.isArray(raw) ? (raw as BiAlertItem[]) : [];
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

  const panels = computed<UnknownRecord[]>(() => {
    const raw = liveData.value?.panels ?? props.conf?.panels;
    return Array.isArray(raw) ? (raw as UnknownRecord[]) : [];
  });

  const tables = computed<UnknownRecord[]>(() =>
    resolveBiTables(props.conf?.tables as Parameters<typeof resolveBiTables>[0], liveData.value)
  );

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
      const res = await request<UnknownRecord>({
        url,
        method,
        signal: read.signal,
        ...(method === 'post' ? { data: payload } : { params: payload })
      });
      if (read.signal.aborted) return;
      if (res?.error) throw res.error;
      loadError.value = '';
      liveData.value = res?.data && typeof res.data === 'object' ? res.data : {};
    } catch (err: unknown) {
      const errObj = err as RequestErrorShape | null | undefined;
      if (!read.signal.aborted) loadError.value = errObj?.response?.data?.msg || errObj?.message || '加载面板数据失败';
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

  function handleFilterChange(item: UnknownRecord, value: unknown) {
    const fieldKey = String(item.Field || item.field || '');
    if (fieldKey) filterParams[fieldKey] = value;
    const filterType = String(item?.Type || item?.type || '');
    if (isInstantFilterType(filterType) || filterType.toLowerCase() === 'radio') {
      fetchData();
    }
  }

  function navigateToRoute(route?: string, query?: LocationQueryRaw) {
    if (!route) return;
    router.push({ path: route, query });
  }

  function openBiAction(act: UnknownRecord | null | undefined, row?: UnknownRecord) {
    if (!act) return;
    const mode = String(act.mode || act.Mode || '').toLowerCase();
    if (mode === 'route' || act.route) {
      navigateToRoute(String(act.route || act.targetUrl), act.query as LocationQueryRaw | undefined);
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
    const width = String(act.Width || act.width || (mode === 'confirm' ? '520px' : '720px'));
    const height = String(act.Height || act.height || 'auto');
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
      area: [width, height],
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

  return {
    authorizedPaths,
    loading,
    loadError,
    filterParams,
    title,
    subtitle,
    dataUrl,
    filterItems,
    getComponentProps,
    topActions,
    alerts,
    summaryCards,
    charts,
    panels,
    tables,
    updatedAtText,
    fetchData,
    loadReport,
    submitFilter,
    handleFilterChange,
    navigateToRoute,
    openBiAction
  };
}

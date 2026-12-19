<script setup lang="ts">
import { computed, defineAsyncComponent, h, reactive, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  NAlert,
  NButton,
  NCard,
  NDataTable,
  NEmpty,
  NProgress,
  NSpin,
  NTag
} from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useShellStore } from '@/store/modules/shell';
import { downloadUrlInPlace } from '@/utils/download';
import { DictCell, InlineRowActionsCell, MediaInfoCell, ProgressCell, TagCell } from './cells';
import { getButtonType, resolveColumnComponentType } from './column-helpers';
import { filterControlValue, getFilterPlaceholder, getFormComponent, isInstantFilterType, useZanFilterBar } from './composables/useZanFilterBar';
import { useVisiblePage } from './composables/useVisiblePage';
import DashboardMetrics from './dashboard/DashboardMetrics.vue';
import { createPageQuery } from './page-query';
import { useLayerScope } from './layer-helper';
import { indexDictColumn } from './legacy-column-compat-core';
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
const emptyRightFilters = ref<any[]>([]);
const { initFormItemOptions, clearOptionsCache, getComponentProps } = useZanFilterBar({
  formItems: filterItems,
  rightFormItems: emptyRightFilters,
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

const tables = computed<Array<Record<string, any>>>(() => {
  const confTables = Array.isArray(props.conf?.tables) ? props.conf.tables : [];
  const liveTables = Array.isArray(liveData.value?.tables) ? liveData.value.tables : [];
  if (liveTables.length > 0 && confTables.length === 0) return liveTables;
  if (confTables.length > 0) {
    return confTables.map((tbl: any, idx: number) => {
      const dataField = String(tbl?.dataField || '');
      const liveTbl = liveTables[idx];
      const resolvedRows =
        (dataField && Array.isArray(liveData.value?.[dataField]) ? liveData.value[dataField] : null) ??
        (Array.isArray(liveTbl?.rows) ? liveTbl.rows : null) ??
        (Array.isArray(tbl?.rows) ? tbl.rows : []);
      return {
        ...tbl,
        ...(liveTbl && typeof liveTbl === 'object' ? liveTbl : {}),
        rows: resolvedRows
      };
    });
  }
  return [];
});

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
      url, method, signal: read.signal,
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
  const comp =
    mode === 'confirm' ? ConfirmActionModal : mode === 'detail' ? DetailDrawer : GeneralForm;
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

function buildTableColumns(tbl: Record<string, any>): DataTableColumns<any> {
  const cols = Array.isArray(tbl.columns) ? tbl.columns : [];
  const mapped: DataTableColumns<any> = cols.map((col: any) => {
    const key = String(col.field || col.key || col.prop || '');
    const titleText = String(col.headerName || col.title || col.label || key);
    const type = resolveColumnComponentType(col);
    const dict = type === 'dict' ? indexDictColumn(col) : undefined;
    return {
      title: titleText,
      key,
      width: col.width ? Number(col.width) : undefined,
      ellipsis: type !== 'media-info' && type !== 'media' ? { tooltip: true } : false,
      render(row: any) {
        const val = row?.[key];
        if (type === 'media-info' || type === 'media') {
          return h(MediaInfoCell, {
            row,
            title: String(val ?? '-'),
            subtitle: col.subtitleField ? String(row?.[col.subtitleField] ?? '') : '',
            image: col.imageField ? String(row?.[col.imageField] ?? '') : String(row?.imageUrl ?? ''),
            badge: col.badgeField ? String(row?.[col.badgeField] ?? '') : '',
            badgeType: (col.badgeTypeField && row?.[col.badgeTypeField]) || col.badgeType || 'info'
          });
        }
        if (dict) {
          return h(DictCell, {
            value: val,
            dictKey: dict.dictKey,
            option: dict.byValue.get(String(val))
          });
        }
        if (type === 'tag' || type === 'tags') {
          const text = val === undefined || val === null ? '-' : String(val);
          const typeMap = (col.typeMap || {}) as Record<string, any>;
          return h(TagCell, {
            text,
            type: (col.typeField && row?.[col.typeField]) || typeMap[text] || col.tagType || 'default',
            extraText: col.extraField && row?.[col.extraField] !== undefined ? String(row[col.extraField]) : ''
          });
        }
        if (type === 'progress') {
          return h(ProgressCell, {
            value: val,
            status: (col.statusField && row?.[col.statusField]) || 'info'
          });
        }
        return h('span', { class: type === 'number' ? 'tabular-nums' : undefined }, val === undefined || val === null || val === '' ? '-' : String(val));
      }
    };
  });

  if (Array.isArray(tbl.rowActions) && tbl.rowActions.length > 0) {
    mapped.push({
      title: '操作',
      key: '__actions',
      width: tbl.actionWidth ? Number(tbl.actionWidth) : 130,
      fixed: 'right',
      render(row: any) {
        return h(InlineRowActionsCell, {
          actions: tbl.rowActions,
          row,
          onAction: (btn: any, r: any) => openBiAction(btn, r)
        });
      }
    });
  }
  return mapped;
}

const tableColumns = computed(() => tables.value.map(buildTableColumns));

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
    void initFormItemOptions();
    fetchData();
  },
  { immediate: true }
);

watch(() => shellStore.contextRevision, () => {
  stopRefresh();
  liveData.value = {};
  loadReport();
});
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

        <div
          v-if="panels.length > 0"
          class="grid gap-12px"
          :class="panels.length === 1 ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'"
        >
          <NCard
            v-for="(panel, pIdx) in panels"
            :key="`panel_${pIdx}`"
            size="small"
            :title="panel.title"
          >
            <template v-if="panel.route" #header-extra>
              <NButton size="tiny" text type="primary" @click="navigateToRoute(panel.route)">
                {{ panel.routeLabel || '进入管理' }} →
              </NButton>
            </template>
            <div v-if="panel.subtitle" class="text-12px opacity-65 mb-8px">{{ panel.subtitle }}</div>
            <div
              class="grid gap-8px"
              :style="{ gridTemplateColumns: `repeat(${Number(panel.columns) || 2}, minmax(0, 1fr))` }"
            >
              <component
                :is="item.route ? 'button' : 'div'"
                v-for="(item, iIdx) in panel.items || []"
                :type="item.route ? 'button' : undefined"
                :key="`pitem_${iIdx}`"
                class="text-left min-w-0 rounded-6px border border-[var(--zan-line)] px-10px py-8px transition-colors"
                :class="{ 'cursor-pointer hover:border-primary': Boolean(item.route) }"
                @click="item.route && navigateToRoute(item.route, item.query)"
              >
                <div class="flex items-center justify-between gap-6px">
                  <span class="text-12px font-500 truncate">{{ item.label }}</span>
                  <NTag v-if="item.badge" size="tiny" :type="item.badgeType || 'info'" :bordered="false">
                    {{ item.badge }}
                  </NTag>
                </div>
                <div class="text-15px font-600 tabular-nums mt-4px">
                  {{ item.value }}<span v-if="item.suffix" class="text-11px opacity-70 ml-2px">{{ item.suffix }}</span>
                </div>
                <div v-if="item.subtitle" class="text-11px opacity-65 mt-2px truncate">{{ item.subtitle }}</div>
                <NProgress
                  v-if="item.progress !== undefined"
                  class="mt-6px"
                  type="line"
                  :percentage="Number(item.progress) || 0"
                  :show-indicator="false"
                  :height="5"
                />
              </component>
            </div>
          </NCard>
        </div>

        <NCard
          v-for="(tbl, tIdx) in tables"
          :key="`tbl_${tIdx}`"
          size="small"
          :title="tbl.title"
        >
          <template v-if="tbl.route" #header-extra>
            <NButton size="tiny" text type="primary" @click="navigateToRoute(tbl.route)">
              {{ tbl.routeLabel || '查看更多' }} →
            </NButton>
          </template>
          <NDataTable
            v-if="tbl.rows && tbl.rows.length > 0"
            size="small"
            :bordered="true"
            :single-line="false"
            :columns="tableColumns[tIdx]"
            :data="tbl.rows"
            :max-height="tbl.maxHeight || 360"
            :scroll-x="tbl.scrollX || undefined"
          />
          <NEmpty v-else :description="tbl.emptyText || '暂无数据'" class="py-16px" />
        </NCard>
      </div>
    </NSpin>
  </div>
</template>

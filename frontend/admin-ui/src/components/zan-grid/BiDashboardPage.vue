<script setup lang="ts">
import { computed, defineAsyncComponent, h, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  NAlert,
  NButton,
  NCard,
  NDataTable,
  NEmpty,
  NProgress,
  NSpace,
  NSpin,
  NTag,
  useThemeVars
} from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { useShellStore } from '@/store/modules/shell';
import { downloadUrlInPlace } from '@/utils/download';
import { DictCell, InlineRowActionsCell, MediaInfoCell, ProgressCell, TagCell } from './cells';
import { getButtonType } from './column-helpers';
import { getFilterPlaceholder, getFormComponent, isInstantFilterType, useZanFilterBar } from './composables/useZanFilterBar';
import { useLayerScope } from './layer-helper';
import { normalizeHeaderCharts, normalizeSummaryCards, type HeaderChartSpec, type SummaryCardItem } from './protocol-normalizer';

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
const themeVars = useThemeVars();
const { openNaiveLayer } = useLayerScope();

const loading = ref(false);
const loadError = ref('');
const liveData = ref<Record<string, any>>({});
const filterParams = reactive<Record<string, any>>({});
let refreshTimer: ReturnType<typeof setInterval> | null = null;
let isActive = true;
let isUnmounted = false;

const title = computed(() => String(props.conf?.title || props.conf?.Title || '数据总览'));
const subtitle = computed(() => String(props.conf?.subtitle || props.conf?.description || ''));
const dataUrl = computed(() => String(props.conf?.dataUrl || props.conf?.DataUrl || '').trim());
const dataMethod = computed(() => String(props.conf?.dataMethod || 'get').toLowerCase());
const autoRefreshSec = computed(() => Math.max(0, Number(props.conf?.autoRefreshSec || 0)));

const filterItems = computed<any[]>(() =>
  Array.isArray(props.conf?.Filters) ? props.conf.Filters : Array.isArray(props.conf?.filters) ? props.conf.filters : []
);
const emptyRightFilters = ref<any[]>([]);
const { initFormItemOptions, getComponentProps } = useZanFilterBar({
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

const summaryCards = computed<Array<SummaryCardItem & { subtitle?: string; trend?: string; route?: string }>>(() => {
  const raw = liveData.value?.summary ?? liveData.value?.Summary ?? props.conf?.summary ?? props.conf?.Summary;
  if (!Array.isArray(raw)) return [];
  return normalizeSummaryCards(raw).map((base, idx) => {
    const src = raw[idx] || {};
    return {
      ...base,
      subtitle: src.subtitle ? String(src.subtitle) : undefined,
      trend: src.trend ? String(src.trend) : undefined,
      route: src.route ? String(src.route) : undefined
    };
  });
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

async function fetchData() {
  if (!dataUrl.value || isUnmounted) return;
  loading.value = true;
  loadError.value = '';
  try {
    const url = resolveCrudActionUrl(props.apiObj, dataUrl.value);
    const reqPayload: Record<string, any> = { ...shellStore.contextParams };
    Object.entries(filterParams).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        reqPayload[k] = v;
      }
    });
    const res =
      dataMethod.value === 'post'
        ? await request<any>({ url, method: 'post', data: reqPayload })
        : await request<any>({ url, method: 'get', params: reqPayload });
    if (isUnmounted) return;
    if (res?.error) {
      loadError.value = (res.error as any)?.response?.data?.msg || res.error.message || '加载面板数据失败';
      return;
    }
    liveData.value = (res?.data && typeof res.data === 'object' ? res.data : {}) as Record<string, any>;
  } catch (err: any) {
    if (!isUnmounted) {
      loadError.value = err?.message || '加载面板数据失败';
    }
  } finally {
    if (!isUnmounted) {
      loading.value = false;
    }
  }
}

function handleFilterChange(item: any) {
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
    const type = String(col.type || col.component || 'text').toLowerCase();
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
        if (type === 'dict') {
          return h(DictCell, {
            value: val,
            dictKey: col.dictKey || '',
            options: Array.isArray(col.options) ? col.options : []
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

function toneClass(tone?: string): string {
  if (tone === 'success') return 'text-emerald-600 dark:text-emerald-400';
  if (tone === 'warning') return 'text-amber-600 dark:text-amber-400';
  if (tone === 'error' || tone === 'danger') return 'text-rose-600 dark:text-rose-400';
  if (tone === 'primary' || tone === 'info') return 'text-indigo-600 dark:text-indigo-400';
  return '';
}

function startAutoRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
  if (autoRefreshSec.value > 0 && dataUrl.value) {
    refreshTimer = setInterval(() => {
      if (isActive && !isUnmounted) fetchData();
    }, autoRefreshSec.value * 1000);
  }
}

watch(
  () => props.conf,
  async () => {
    initDefaultFilters();
    await initFormItemOptions();
    await fetchData();
    startAutoRefresh();
  },
  { immediate: true }
);

watch(
  () => shellStore.contextRevision,
  () => {
    if (isActive && !isUnmounted) fetchData();
  }
);

onMounted(() => {
  isActive = true;
});

onActivated(() => {
  isActive = true;
});

onDeactivated(() => {
  isActive = false;
});

onBeforeUnmount(() => {
  isUnmounted = true;
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
});
</script>

<template>
  <div class="bi-dashboard-page flex flex-col gap-12px">
    <div class="flex flex-wrap items-center justify-between gap-10px">
      <div>
        <div class="flex items-center gap-8px">
          <h2 class="text-16px font-600 m-0">{{ title }}</h2>
          <NTag v-if="updatedAtText" size="tiny" :bordered="false" type="info">更新于 {{ updatedAtText }}</NTag>
        </div>
        <div v-if="subtitle" class="text-12px opacity-65 mt-2px">{{ subtitle }}</div>
      </div>

      <div class="flex flex-wrap items-center gap-8px">
        <template v-for="(item, idx) in filterItems" :key="item.Field || item.field || idx">
          <component
            :is="getFormComponent(item.Type || item.type)"
            v-model:value="filterParams[item.Field || item.field]"
            v-bind="getComponentProps(item)"
            size="small"
            :placeholder="getFilterPlaceholder(item)"
            style="width: 148px"
            @update:value="handleFilterChange(item)"
            @keyup.enter="fetchData"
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

        <NButton v-if="dataUrl" size="small" :loading="loading" @click="fetchData">刷新</NButton>
      </div>
    </div>

    <NAlert
      v-for="(al, idx) in alerts"
      :key="`alert_${idx}`"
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

    <NAlert v-if="loadError" type="warning" :title="loadError" />

    <NSpin :show="loading">
      <div class="flex flex-col gap-12px">
        <div
          v-if="summaryCards.length > 0"
          class="grid gap-10px"
          :class="
            summaryCards.length >= 6
              ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-6'
              : summaryCards.length === 5
                ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5'
                : summaryCards.length === 3
                  ? 'grid-cols-1 sm:grid-cols-3'
                  : 'grid-cols-2 sm:grid-cols-4'
          "
        >
          <div
            v-for="(card, idx) in summaryCards"
            :key="`kpi_${idx}`"
            class="bi-kpi-card"
            :class="{ 'cursor-pointer hover:border-primary': Boolean(card.route) }"
            :style="{
              '--kpi-accent': ['rgb(var(--primary-color))', '#0ea5e9', '#16a34a', '#d97706', '#7c3aed', '#e11d48'][idx % 6],
              backgroundColor: themeVars.cardColor,
              borderColor: themeVars.borderColor
            }"
            @click="card.route && navigateToRoute(card.route)"
          >
            <div class="text-12px opacity-70">{{ card.label }}</div>
            <div class="text-20px font-700 tabular-nums mt-4px" :class="toneClass(card.tone)">
              {{ card.value }}<span v-if="card.suffix" class="text-12px font-normal opacity-70 ml-2px">{{ card.suffix }}</span>
            </div>
            <div v-if="card.subtitle || card.trend" class="text-11px opacity-65 mt-4px flex items-center justify-between">
              <span>{{ card.subtitle }}</span>
              <span v-if="card.trend" class="font-500">{{ card.trend }}</span>
            </div>
          </div>
        </div>

        <HeaderChartStrip v-if="charts.length > 0" :charts="charts" :rows="[]" :columns="[]" />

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
              <div
                v-for="(item, iIdx) in panel.items || []"
                :key="`pitem_${iIdx}`"
                class="rounded-6px border border-[var(--n-border-color)] px-10px py-8px transition-colors"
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
              </div>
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
            :columns="buildTableColumns(tbl)"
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

<style scoped>
.bi-kpi-card {
  position: relative;
  padding: 12px 14px 12px 16px;
  border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  overflow: hidden;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.bi-kpi-card:hover {
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
}
.bi-kpi-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--kpi-accent, rgb(var(--primary-color)));
}
</style>

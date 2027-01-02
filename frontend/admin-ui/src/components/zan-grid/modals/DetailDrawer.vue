<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  NButton,
  NDataTable,
  NDescriptions,
  NDescriptionsItem,
  NEmpty,
  NPopconfirm,
  NResult,
  NSpace,
  NSpin
} from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { copyText } from '@/utils/clipboard';
import { DictCell } from '../cells';
import { normalizeSummaryCards, type SummaryCardItem } from '../protocol-normalizer';
import {
  buildDetailGetParams,
  buildDetailSections,
  normalizeDetailTables,
  type DetailActionSpec,
  type DetailSection,
  type DetailTableSpec
} from './detail-drawer-helpers';

interface Props {
  apiObj: string;
  title?: string;
  data?: Record<string, any>;
  chooseRow?: any[];
  columns?: any[];
  onClose?: () => void;
  onRefresh?: () => void;
}

const props = withDefaults(defineProps<Props>(), {
  title: '详情',
  data: () => ({}),
  chooseRow: () => [],
  columns: () => [],
  onClose: () => {},
  onRefresh: () => {}
});

const loading = ref(false);
const actionBusy = ref('');
const error = ref('');
const remoteDetail = ref<any>(null);

const sections = computed<DetailSection[]>(() =>
  buildDetailSections(remoteDetail.value ?? props.chooseRow?.[0] ?? null, props.columns)
);

const summaryCards = computed<SummaryCardItem[]>(() => {
  const payload = remoteDetail.value;
  if (!payload || typeof payload !== 'object') return [];
  return normalizeSummaryCards(payload.summary ?? payload.Summary);
});

const detailTables = computed<DetailTableSpec[]>(() => normalizeDetailTables(remoteDetail.value));

function toDictCellValue(value: unknown): string | number | undefined {
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (value === null || value === undefined) return undefined;
  return String(value);
}

const detailActions = computed<DetailActionSpec[]>(() => {
  const payload = remoteDetail.value;
  const fromPayload = payload && typeof payload === 'object' && Array.isArray(payload.actions) ? payload.actions : [];
  const fromConfig = Array.isArray(props.data?.actions) ? props.data.actions : [];
  return [...fromPayload, ...fromConfig].filter((a: any) => a && a.label && a.url);
});

async function runDetailAction(act: DetailActionSpec) {
  if (actionBusy.value) return;
  actionBusy.value = act.label;
  try {
    const row = props.chooseRow?.[0] || {};
    const url = resolveCrudActionUrl(props.apiObj, act.url);
    const method = (act.method || 'post').toLowerCase() as 'get' | 'post';
    const body = { ...(row.id !== undefined ? { id: row.id } : {}), ...(act.payload || {}) };
    const res =
      method === 'get'
        ? await request<any>({ url, method: 'get', params: body })
        : await request<any>({ url, method: 'post', data: body });
    if (res?.error) {
      const msg = (res.error as any)?.response?.data?.msg || res.error.message || `${act.label}失败`;
      window.$message?.error(msg);
      return;
    }
    window.$message?.success((res?.data as any)?.msg || `${act.label}成功`);
    props.onRefresh?.();
    if (act.closeOnSuccess) {
      props.onClose?.();
    } else {
      await loadRemoteDetail();
    }
  } finally {
    actionBusy.value = '';
  }
}

async function copyJson() {
  const source = remoteDetail.value ?? props.chooseRow?.[0] ?? {};
  const ok = await copyText(JSON.stringify(source, null, 2));
  if (ok) {
    window.$message?.success('已复制 JSON');
  } else {
    window.$message?.error('复制失败');
  }
}

async function loadRemoteDetail() {
  const detailUrl = String(props.data?.detailUrl || props.data?.DetailUrl || '').trim();
  if (!detailUrl) return;

  try {
    loading.value = true;
    error.value = '';
    const targetUrl = resolveCrudActionUrl(props.apiObj, detailUrl);
    const method = String(props.data?.method || 'post').trim().toLowerCase();
    const row = props.chooseRow?.[0] || {};
    const res =
      method === 'get'
        ? await request<Api.Common.Response<any>>({
            url: targetUrl,
            method: 'get',
            params: buildDetailGetParams(row, props.data?.argsTemplate || props.data?.ArgsTemplate)
          })
        : await request<Api.Common.Response<any>>({ url: targetUrl, method: 'post', data: row });
    if (res?.error) {
      error.value = (res.error as any)?.response?.data?.msg || res.error.message || '加载详情失败';
      return;
    }
    remoteDetail.value = res?.data ?? null;
  } catch (err: any) {
    error.value = err?.message || '加载详情失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  loadRemoteDetail();
});
</script>

<template>
  <div class="detail-drawer-container">
    <div v-if="loading" class="detail-center">
      <NSpin size="large" />
    </div>
    <div v-else-if="error" class="detail-center">
      <NResult status="error" :title="error" />
    </div>
    <div v-else-if="sections.length === 0 && summaryCards.length === 0 && detailTables.length === 0" class="detail-center">
      <NEmpty description="暂无详情数据" />
    </div>
    <div v-else class="detail-body">
      <div v-if="summaryCards.length > 0" class="grid grid-cols-2 sm:grid-cols-4 gap-8px">
        <div
          v-for="(card, cIdx) in summaryCards"
          :key="cIdx"
          class="rounded-6px border border-[var(--n-border-color)] px-10px py-8px"
        >
          <div class="text-11px opacity-65">{{ card.label }}</div>
          <div class="text-16px font-600 tabular-nums mt-2px">
            {{ card.value }}<span v-if="card.suffix" class="text-11px opacity-70 ml-2px">{{ card.suffix }}</span>
          </div>
        </div>
      </div>

      <div v-for="(section, sIdx) in sections" :key="sIdx" class="detail-section">
        <div v-if="section.title" class="section-title">{{ section.title }}</div>
        <NDescriptions bordered label-placement="left" :column="section.columns || 2" size="small">
          <NDescriptionsItem
            v-for="(item, iIdx) in section.items"
            :key="iIdx"
            :label="item.label"
            :span="item.span || 1"
          >
            <DictCell
              v-if="item.type === 'dict'"
              :value="toDictCellValue(item.value)"
              :dict-key="item.dictKey"
              :option="item.option"
              :tone="item.tone"
            />
            <pre v-else-if="item.type === 'json' || item.type === 'code'" class="detail-json">{{ item.value }}</pre>
            <span v-else class="detail-text">{{ item.value === '' || item.value == null ? '-' : item.value }}</span>
          </NDescriptionsItem>
        </NDescriptions>
      </div>

      <div v-for="(tbl, tIdx) in detailTables" :key="`tbl_${tIdx}`" class="detail-section">
        <div v-if="tbl.title" class="section-title">{{ tbl.title }}</div>
        <NDataTable
          size="small"
          :bordered="true"
          :columns="tbl.columns"
          :data="tbl.rows"
          :max-height="260"
        />
      </div>
    </div>

    <div class="detail-footer">
      <NSpace>
        <template v-for="(act, aIdx) in detailActions" :key="`dact_${aIdx}`">
          <NPopconfirm v-if="act.confirm" @positive-click="runDetailAction(act)">
            <template #trigger>
              <NButton size="small" :type="act.type || 'primary'" :loading="actionBusy === act.label">
                {{ act.label }}
              </NButton>
            </template>
            {{ act.confirm }}
          </NPopconfirm>
          <NButton
            v-else
            size="small"
            :type="act.type || 'primary'"
            :loading="actionBusy === act.label"
            @click="runDetailAction(act)"
          >
            {{ act.label }}
          </NButton>
        </template>
        <NButton size="small" @click="copyJson">复制 JSON</NButton>
        <NButton type="primary" size="small" @click="onClose?.()">关闭</NButton>
      </NSpace>
    </div>
  </div>
</template>

<style scoped>
.detail-drawer-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 6px;
}

.detail-center {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
}

.detail-body {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 8px;
}

.detail-text {
  word-break: break-word;
  white-space: pre-wrap;
}

.detail-json {
  margin: 0;
  padding: 8px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.08);
  font-size: 12px;
  line-height: 1.45;
  overflow-x: auto;
  max-height: 260px;
}

.detail-footer {
  flex-shrink: 0;
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
  margin-top: 10px;
  border-top: 1px solid var(--n-border-color);
}
</style>

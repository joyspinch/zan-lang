<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { NButton, NDataTable, NDescriptions, NDescriptionsItem, NEmpty, NPopconfirm, NResult, NSpace, NSpin, NTag } from 'naive-ui';
import { resolveCrudActionUrl } from '@/service/protocol';
import { request } from '@/service/request';
import { copyText } from '@/utils/clipboard';
import { useDictStore } from '@/store/modules/dict';
import { getDictColor } from '@/utils/dictColor';
import { normalizeSummaryCards, type SummaryCardItem } from '../protocol-normalizer';

interface DetailItem {
  label: string;
  value: any;
  type?: 'text' | 'dict' | 'json' | 'date' | 'code';
  dictKey?: string;
  span?: number;
}

interface DetailSection {
  title?: string;
  columns?: number;
  items: DetailItem[];
}

interface DetailTableSpec {
  title?: string;
  columns: Array<{ title: string; key: string; width?: number }>;
  rows: any[];
  emptyText?: string;
}

interface DetailActionSpec {
  label: string;
  url: string;
  method?: 'get' | 'post';
  type?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  confirm?: string;
  payload?: Record<string, any>;
  closeOnSuccess?: boolean;
}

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

const dictStore = useDictStore();
const loading = ref(false);
const actionBusy = ref('');
const error = ref('');
const remoteDetail = ref<any>(null);

type TagType = 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';

const VALID_TAG_TYPES = new Set<TagType>(['default', 'primary', 'info', 'success', 'warning', 'error']);

function resolveTagType(item: DetailItem): TagType {
  if (!item.dictKey) return 'info';
  const res = getDictColor(item.dictKey, item.value);
  const candidate = (typeof res === 'string' ? res : res?.type) as TagType | undefined;
  return candidate && VALID_TAG_TYPES.has(candidate) ? candidate : 'info';
}

function formatJsonValue(value: any): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return value;
      }
    }
    return value;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value ?? '');
  }
}

function isJsonLike(value: any): boolean {
  if (value && typeof value === 'object') return true;
  if (typeof value !== 'string') return false;
  const t = value.trim();
  return (t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'));
}

function formatDateValue(value: any): string {
  if (value === undefined || value === null || value === '') return '-';
  const num = Number(value);
  if (Number.isFinite(num) && num > 1_000_000_000) {
    const ms = num < 10_000_000_000 ? num * 1000 : num;
    return new Date(ms).toLocaleString();
  }
  return String(value);
}

function resolveOptionLabel(column: any, value: any): string | null {
  const opts = column?.options || column?.Options;
  if (Array.isArray(opts)) {
    const matched = opts.find((o: any) => String(o?.value ?? o?.Value) === String(value));
    if (matched) return String(matched.label ?? matched.Label ?? value);
  }
  const dictKey = column?.context?.dict || column?.dictKey || column?.DictKey;
  if (dictKey) {
    const label = dictStore.getDictLabel(dictKey, value);
    if (label && label !== String(value)) return label;
  }
  return null;
}

const sections = computed<DetailSection[]>(() => {
  const payload = remoteDetail.value ?? props.chooseRow?.[0] ?? null;
  if (!payload || typeof payload !== 'object') return [];

  if (Array.isArray(payload.sections)) {
    return payload.sections.map((sec: any) => ({
      title: sec.title || '',
      columns: Number(sec.columns) || 2,
      items: Array.isArray(sec.items) ? sec.items : []
    }));
  }

  const colMap = new Map<string, any>();
  (props.columns || []).forEach((col: any) => {
    const field = String(col?.field || col?.prop || '').trim();
    if (field) colMap.set(field, col);
  });

  const seen = new Set<string>();
  const items: DetailItem[] = [];

  (props.columns || []).forEach((col: any) => {
    const field = String(col?.field || col?.prop || '').trim();
    if (!field || seen.has(field)) return;
    if (String(col?.type || col?.component || '').toLowerCase() === 'button') return;
    if (!(field in payload)) return;
    seen.add(field);

    const raw = payload[field];
    const colType = String(col?.type || col?.component || '').toLowerCase();
    const dictKey = col?.context?.dict || col?.dictKey || col?.DictKey;
    const optLabel = resolveOptionLabel(col, raw);

    let type: DetailItem['type'] = 'text';
    let displayValue: any = raw;

    if (optLabel !== null) {
      type = 'dict';
      displayValue = optLabel;
    } else if (colType === 'date' || colType === 'datetime') {
      type = 'date';
      displayValue = formatDateValue(raw);
    } else if (isJsonLike(raw)) {
      type = 'json';
      displayValue = formatJsonValue(raw);
    }

    items.push({
      label: String(col?.headerName || col?.label || field),
      value: displayValue,
      type,
      dictKey,
      span: type === 'json' || String(displayValue ?? '').length > 60 ? 2 : 1
    });
  });

  Object.entries(payload).forEach(([key, raw]) => {
    if (seen.has(key) || key.startsWith('__')) return;
    seen.add(key);
    const jsonLike = isJsonLike(raw);
    items.push({
      label: key,
      value: jsonLike ? formatJsonValue(raw) : raw,
      type: jsonLike ? 'json' : 'text',
      span: jsonLike || String(raw ?? '').length > 60 ? 2 : 1
    });
  });

  return [{ title: '', columns: 2, items }];
});

const summaryCards = computed<SummaryCardItem[]>(() => {
  const payload = remoteDetail.value;
  if (!payload || typeof payload !== 'object') return [];
  return normalizeSummaryCards(payload.summary ?? payload.Summary);
});

const detailTables = computed<DetailTableSpec[]>(() => {
  const payload = remoteDetail.value;
  if (!payload || typeof payload !== 'object') return [];
  const raw = Array.isArray(payload.tables) ? payload.tables : payload.table ? [payload.table] : [];
  return raw
    .filter((t: any) => t && typeof t === 'object')
    .map((t: any) => ({
      title: t.title ? String(t.title) : undefined,
      columns: Array.isArray(t.columns)
        ? t.columns.map((c: any) => ({
            title: String(c.title || c.headerName || c.label || c.key || c.field || ''),
            key: String(c.key || c.field || c.prop || ''),
            width: c.width ? Number(c.width) : undefined
          }))
        : [],
      rows: Array.isArray(t.rows) ? t.rows : Array.isArray(t.data) ? t.data : [],
      emptyText: t.emptyText ? String(t.emptyText) : '暂无数据'
    }));
});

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

function buildDetailGetParams(row: Record<string, any>): Record<string, any> {
  const params: Record<string, any> = {};
  if (row.id !== undefined) params.id = row.id;
  const tpl = String(props.data?.argsTemplate || props.data?.ArgsTemplate || '').trim();
  if (tpl) {
    tpl.split('&').forEach(pair => {
      const idx = pair.indexOf('=');
      if (idx <= 0) return;
      const key = pair.slice(0, idx).trim();
      const rawVal = pair.slice(idx + 1).trim();
      if (!key) return;
      const interpolated = rawVal.replace(/\{([^}]+)\}/g, (_m, field) => {
        const v = row?.[String(field).trim()];
        return v === undefined || v === null ? '' : String(v);
      });
      if (interpolated !== '') params[key] = interpolated;
    });
  }
  return params;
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
        ? await request<Api.Common.Response<any>>({ url: targetUrl, method: 'get', params: buildDetailGetParams(row) })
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
            <NTag
              v-if="item.type === 'dict'"
              size="small"
              :type="resolveTagType(item)"
            >
              {{ item.value ?? '-' }}
            </NTag>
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

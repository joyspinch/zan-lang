<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  NAlert,
  NBadge,
  NButton,
  NCollapse,
  NCollapseItem,
  NEmpty,
  NInput,
  NRadioButton,
  NRadioGroup,
  NScrollbar,
  NSelect,
  NSpace,
  NSpin,
  NTabPane,
  NTabs,
  NTag
} from 'naive-ui';
import { request } from '@/service/request';
import { copyText as copyToClipboard } from '@/utils/clipboard';
import { downloadUrlInPlace } from '@/utils/download';
import {
  type ApiEndpoint,
  type ParamItem,
  authTagType,
  buildBodyExample,
  buildCurlPreview,
  deriveBlock,
  deriveSection,
  extractOpenApiParams,
  extractOpenApiResponses,
  isApiEndpoint,
  methodTagType,
  parseTextParams,
  sectionSortRank
} from './api-docs/api-docs-parser';
import ApiDocsTryPanel from './api-docs/ApiDocsTryPanel.vue';

interface Props {
  apiObj: string;
  conf?: Record<string, any>;
}

const props = withDefaults(defineProps<Props>(), {
  conf: () => ({})
});

const loading = ref(true);
const loadError = ref('');
const apiMeta = ref({ version: '1.0.0' });
const endpoints = ref<ApiEndpoint[]>([]);

// Filters
const keyword = ref('');
const selectedSection = ref('');
const selectedMethod = ref('ALL');
const selectedAuth = ref('ALL');
const selectedKey = ref('');
const expandedBlocks = ref<string[]>([]);
const activeDetailTab = ref('doc');

const openapiUrl = computed(() => String(props.conf?.Conf?.openapiUrl || '/api/docs.json'));
const listUrl = computed(() => String(props.conf?.Conf?.listUrl || '/admin/system/docs/list'));

let docsAbortController: AbortController | null = null;
let docsSeq = 0;

async function fetchDocs() {
  docsAbortController?.abort();
  const controller = new AbortController();
  docsAbortController = controller;
  const reqId = ++docsSeq;
  const timer = setTimeout(() => controller.abort(), 20000);
  loading.value = true;
  loadError.value = '';
  try {
    const [listRes, specRes] = await Promise.all([
      request<any>({
        url: listUrl.value,
        method: 'post',
        data: { all: 1, page: 1, pageSize: 500 },
        signal: controller.signal
      } as any),
      fetch(openapiUrl.value, { credentials: 'include', signal: controller.signal })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
    ]);

    if (reqId !== docsSeq || controller.signal.aborted) return;

    if (specRes?.info) {
      apiMeta.value = {
        version: String(specRes.info.version || '1.0.0')
      };
    }

    // Index OpenAPI operations by "METHOD path"
    const opMap = new Map<string, any>();
    if (specRes?.paths && typeof specRes.paths === 'object') {
      for (const [p, methodsObj] of Object.entries<any>(specRes.paths)) {
        if (!methodsObj || typeof methodsObj !== 'object') continue;
        for (const [m, op] of Object.entries<any>(methodsObj)) {
          opMap.set(`${m.toUpperCase()} ${p}`, op);
        }
      }
    }

    const listRows: any[] = Array.isArray(listRes?.data?.data)
      ? listRes.data.data
      : Array.isArray(listRes?.data)
        ? listRes.data
        : [];

    const merged: ApiEndpoint[] = [];
    const seen = new Set<string>();

    for (const row of listRows) {
      const method = String(row.method || 'GET').toUpperCase();
      const path = String(row.path || '');
      if (!isApiEndpoint(method, path)) continue;
      const key = `${method} ${path}`;
      seen.add(key);

      const op = opMap.get(key);
      let params: ParamItem[] = [];
      if (Array.isArray(row.paramItems) && row.paramItems.length > 0) {
        params = row.paramItems.map((p: any) => ({
          name: String(p.name || ''),
          in: String(p.in || 'query'),
          type: String(p.type || 'string'),
          required: Boolean(p.required),
          defaultVal: String(p.default || ''),
          description: String(p.description || '')
        }));
      } else if (op) {
        params = extractOpenApiParams(op);
      } else {
        params = [
          ...parseTextParams(row.params, 'query'),
          ...parseTextParams(row.requestBody, 'body')
        ];
      }

      // Also detect path placeholders like {id}
      const placeholderMatches = path.match(/\{([^}]+)\}/g) || [];
      for (const ph of placeholderMatches) {
        const name = ph.slice(1, -1);
        if (!params.some(p => p.name === name && p.in === 'path')) {
          params.unshift({
            name,
            in: 'path',
            type: 'string',
            required: true,
            defaultVal: '',
            description: '路径参数'
          });
        }
      }

      merged.push({
        key,
        method,
        path,
        title: String(row.title && row.title !== '—' ? row.title : op?.summary || '未填写接口说明'),
        authText: String(row.authText || (op?.['x-auth'] ? '需要权限' : op?.['x-login'] ? '需要登录' : '公开')),
        section: String(row.section || deriveSection(path)),
        block: String(row.block || deriveBlock(path)),
        action: String(row.action || op?.operationId || ''),
        params,
        bodyExample: buildBodyExample(params),
        responses: extractOpenApiResponses(op, String(row.responses || ''), String(row.sample || '')),
        responsesText: String(row.responses || ''),
        sample: String(row.sample || '')
      });
    }

    // Fallback: include any OpenAPI operations not returned by list
    for (const [key, op] of opMap.entries()) {
      if (seen.has(key)) continue;
      const spaceIdx = key.indexOf(' ');
      const method = key.slice(0, spaceIdx);
      const path = key.slice(spaceIdx + 1);
      if (!isApiEndpoint(method, path)) continue;
      const params = extractOpenApiParams(op);
      merged.push({
        key,
        method,
        path,
        title: String(op?.summary || '未填写接口说明'),
        authText: op?.['x-auth'] ? '需要权限' : op?.['x-login'] ? '需要登录' : '公开',
        section: deriveSection(path),
        block: deriveBlock(path),
        action: String(op?.operationId || ''),
        params,
        bodyExample: buildBodyExample(params),
        responses: extractOpenApiResponses(op, '', ''),
        responsesText: '',
        sample: ''
      });
    }

    merged.sort((a, b) => {
      const ra = sectionSortRank(a.section);
      const rb = sectionSortRank(b.section);
      if (ra !== rb) return ra - rb;
      return a.path.localeCompare(b.path) || a.method.localeCompare(b.method);
    });

    endpoints.value = merged;

    // Expand top 3 groups by default and select first item
    const firstBlocks = Array.from(new Set(merged.map(e => e.block))).slice(0, 3);
    expandedBlocks.value = firstBlocks;
    if (!selectedKey.value || !merged.some(e => e.key === selectedKey.value)) {
      selectedKey.value = merged[0]?.key || '';
    }
  } catch (err: any) {
    if (reqId !== docsSeq || controller.signal.aborted) return;
    loadError.value = err?.message || '加载接口文档失败';
  } finally {
    clearTimeout(timer);
    if (reqId === docsSeq) {
      loading.value = false;
    }
  }
}

// Clean business-oriented top section tabs: 全部 / /api / /admin / 公开接口与探针
const sectionTabs = computed(() => {
  const apiCount = endpoints.value.filter(e => e.section === '/api').length;
  const adminCount = endpoints.value.filter(e => e.section === '/admin').length;
  const otherCount = endpoints.value.length - apiCount - adminCount;

  const list: Array<{ value: string; label: string; count: number }> = [
    { value: '', label: '全部接口', count: endpoints.value.length }
  ];
  if (apiCount > 0) list.push({ value: '/api', label: '/api 开放与壳接口', count: apiCount });
  if (adminCount > 0) list.push({ value: '/admin', label: '/admin 管理后台接口', count: adminCount });
  if (otherCount > 0) list.push({ value: '__other__', label: '认证与健康探针', count: otherCount });
  return list;
});

const majorSectionSet = computed(() => new Set(['/api', '/admin']));

const filteredEndpoints = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return endpoints.value.filter(ep => {
    if (selectedSection.value === '__other__') {
      if (majorSectionSet.value.has(ep.section)) return false;
    } else if (selectedSection.value && ep.section !== selectedSection.value) {
      return false;
    }
    if (selectedMethod.value !== 'ALL' && ep.method !== selectedMethod.value) return false;
    if (selectedAuth.value !== 'ALL' && ep.authText !== selectedAuth.value) return false;
    if (kw) {
      const hay = `${ep.method} ${ep.path} ${ep.title} ${ep.block} ${ep.action} ${ep.params.map(p => p.name).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
});

const groupedEndpoints = computed(() => {
  const map = new Map<string, ApiEndpoint[]>();
  for (const ep of filteredEndpoints.value) {
    const arr = map.get(ep.block) || [];
    arr.push(ep);
    map.set(ep.block, arr);
  }
  return Array.from(map.entries()).map(([block, items]) => ({ block, items }));
});

const activeEndpoint = computed(() => {
  const found = filteredEndpoints.value.find(e => e.key === selectedKey.value);
  return found || filteredEndpoints.value[0] || null;
});

watch(filteredEndpoints, list => {
  if (list.length > 0 && !list.some(e => e.key === selectedKey.value)) {
    selectedKey.value = list[0].key;
  }
  // Auto expand matched groups when filtering
  if (keyword.value.trim() || selectedSection.value || selectedMethod.value !== 'ALL' || selectedAuth.value !== 'ALL') {
    expandedBlocks.value = Array.from(new Set(list.map(e => e.block))).slice(0, 10);
  }
});

const activeBodyParams = computed(() => (activeEndpoint.value?.params || []).filter(p => p.in === 'body'));

const curlPreview = computed(() => {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8099';
  return buildCurlPreview(activeEndpoint.value, origin);
});

function resetFilters() {
  keyword.value = '';
  selectedSection.value = '';
  selectedMethod.value = 'ALL';
  selectedAuth.value = 'ALL';
}

async function copyText(text: string, label = '已复制') {
  const ok = await copyToClipboard(text);
  if (ok) {
    window.$message?.success(label);
  } else {
    window.$message?.error('复制失败');
  }
}

function downloadOpenApi() {
  downloadUrlInPlace(openapiUrl.value, 'openapi.json');
}

const methodOptions = [
  { label: '全部方法', value: 'ALL' },
  { label: 'GET', value: 'GET' },
  { label: 'POST', value: 'POST' },
  { label: 'PUT', value: 'PUT' },
  { label: 'DELETE', value: 'DELETE' }
];

const authOptions = [
  { label: '全部认证', value: 'ALL' },
  { label: '公开', value: '公开' },
  { label: '需要登录', value: '需要登录' },
  { label: '需要权限', value: '需要权限' }
];

onMounted(() => {
  fetchDocs();
});

onBeforeUnmount(() => {
  docsSeq += 1;
  docsAbortController?.abort();
  docsAbortController = null;
});
</script>

<template>
  <div class="apidocs-shell">
    <!-- Top filter & toolbar -->
    <div class="apidocs-topbar">
      <div class="apidocs-topbar-row">
        <div class="apidocs-title-area">
          <span class="apidocs-title">接口文档</span>
          <NTag size="small" type="info" :bordered="false">OpenAPI {{ apiMeta.version }}</NTag>
          <NTag size="small" :bordered="false">
            共 {{ filteredEndpoints.length }} / {{ endpoints.length }} 个接口
          </NTag>
        </div>

        <NSpace :size="8" align="center" wrap>
          <NInput
            v-model:value="keyword"
            size="small"
            clearable
            placeholder="搜索路径、摘要、分组或参数..."
            style="width: 240px"
          />
          <NSelect v-model:value="selectedMethod" size="small" :options="methodOptions" style="width: 112px" />
          <NSelect v-model:value="selectedAuth" size="small" :options="authOptions" style="width: 118px" />
          <NButton size="small" @click="resetFilters">重置</NButton>
          <NButton size="small" type="info" secondary @click="downloadOpenApi">导出 OpenAPI JSON</NButton>
          <NButton size="small" :loading="loading" @click="fetchDocs">刷新</NButton>
        </NSpace>
      </div>

      <div v-if="sectionTabs.length > 1" class="apidocs-section-tabs">
        <NRadioGroup v-model:value="selectedSection" size="small">
          <NRadioButton v-for="tab in sectionTabs" :key="tab.value || '__all__'" :value="tab.value">
            {{ tab.label }} ({{ tab.count }})
          </NRadioButton>
        </NRadioGroup>
      </div>
    </div>

    <div v-if="loading && endpoints.length === 0" class="apidocs-center">
      <NSpin size="medium" />
    </div>
    <NAlert v-else-if="loadError" type="error" :title="loadError" class="m-12px" />

    <!-- Dual-pane explorer -->
    <div v-else class="apidocs-body">
      <!-- Left navigation tree -->
      <div class="apidocs-sidebar">
        <NScrollbar v-if="groupedEndpoints.length > 0" class="h-full">
          <NCollapse v-model:expanded-names="expandedBlocks" arrow-placement="left" class="apidocs-group-collapse">
            <NCollapseItem v-for="grp in groupedEndpoints" :key="grp.block" :name="grp.block">
              <template #header>
                <div class="group-header">
                  <span class="group-name" :title="grp.block">{{ grp.block }}</span>
                  <NBadge :value="grp.items.length" type="info" :max="999" />
                </div>
              </template>

              <div class="endpoint-list">
                <button
                  v-for="ep in grp.items"
                  :key="ep.key"
                  type="button"
                  class="endpoint-item"
                  :class="{ active: activeEndpoint?.key === ep.key }"
                  :aria-pressed="activeEndpoint?.key === ep.key"
                  @click="selectedKey = ep.key"
                >
                  <div class="endpoint-item-top">
                    <NTag
                      size="tiny"
                      :type="methodTagType(ep.method)"
                      :bordered="false"
                      class="method-badge"
                    >
                      {{ ep.method }}
                    </NTag>
                    <span class="endpoint-path" :title="ep.path">{{ ep.path }}</span>
                  </div>
                  <div class="endpoint-summary" :title="ep.title">{{ ep.title }}</div>
                </button>
              </div>
            </NCollapseItem>
          </NCollapse>
        </NScrollbar>
        <div v-else class="apidocs-center">
          <NEmpty description="没有匹配的接口" />
        </div>
      </div>

      <!-- Right documentation + try-it-out pane -->
      <div class="apidocs-detail">
        <NScrollbar v-if="activeEndpoint" class="h-full">
          <div class="detail-inner">
            <!-- Header card -->
            <div class="endpoint-hero">
              <div class="hero-line">
                <NTag size="medium" :type="methodTagType(activeEndpoint.method)" strong>
                  {{ activeEndpoint.method }}
                </NTag>
                <code class="hero-path">{{ activeEndpoint.path }}</code>
                <NButton size="tiny" quaternary type="primary" @click="copyText(activeEndpoint.path, '已复制路径')">
                  复制路径
                </NButton>
                <NTag size="small" :type="authTagType(activeEndpoint.authText)" :bordered="false">
                  {{ activeEndpoint.authText }}
                </NTag>
              </div>
              <div class="hero-summary">{{ activeEndpoint.title }}</div>
              <div v-if="activeEndpoint.action" class="hero-meta">
                <span>所属模块：<strong>{{ activeEndpoint.block }}</strong></span>
                <span class="mx-8px text-#ccc">|</span>
                <span>控制器动作：<code>{{ activeEndpoint.action }}</code></span>
              </div>
            </div>

            <NTabs v-model:value="activeDetailTab" type="line" size="small" class="mt-12px">
              <NTabPane name="doc" tab="接口文档">
                <!-- Request Parameters -->
                <div class="doc-section">
                  <div class="doc-section-title">请求参数</div>
                  <table v-if="activeEndpoint.params.length > 0" class="doc-table">
                    <thead>
                      <tr>
                        <th style="width: 180px">参数名</th>
                        <th style="width: 90px">位置</th>
                        <th style="width: 110px">类型</th>
                        <th style="width: 80px">必填</th>
                        <th>默认值 / 说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="p in activeEndpoint.params" :key="`${p.in}:${p.name}`">
                        <td><code>{{ p.name }}</code></td>
                        <td><NTag size="tiny" :bordered="false">{{ p.in }}</NTag></td>
                        <td><span class="text-12px text-#666">{{ p.type }}</span></td>
                        <td>
                          <NTag size="tiny" :type="p.required ? 'error' : 'default'" :bordered="false">
                            {{ p.required ? '必填' : '可选' }}
                          </NTag>
                        </td>
                        <td>
                          <span v-if="p.defaultVal">默认：<code>{{ p.defaultVal }}</code></span>
                          <span v-if="p.defaultVal && p.description"> · </span>
                          <span>{{ p.description || (!p.defaultVal ? '—' : '') }}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <div v-else class="doc-empty-hint">该接口无需请求参数</div>
                </div>

                <!-- Request Body Example -->
                <div v-if="activeBodyParams.length > 0" class="doc-section">
                  <div class="doc-section-header">
                    <span class="doc-section-title">请求体示例 (application/json)</span>
                    <NButton size="tiny" quaternary @click="copyText(activeEndpoint.bodyExample, '已复制请求体')">
                      复制
                    </NButton>
                  </div>
                  <pre class="doc-code">{{ activeEndpoint.bodyExample }}</pre>
                </div>

                <!-- Responses -->
                <div class="doc-section">
                  <div class="doc-section-title">响应定义</div>
                  <div class="response-list">
                    <div v-for="resp in activeEndpoint.responses" :key="resp.status" class="response-card">
                      <div class="response-head">
                        <NTag
                          size="small"
                          :type="resp.status.startsWith('2') ? 'success' : resp.status.startsWith('4') ? 'warning' : 'error'"
                        >
                          {{ resp.status }}
                        </NTag>
                        <span class="response-desc">{{ resp.description }}</span>
                        <span class="response-ct">{{ resp.contentType }}</span>
                      </div>
                      <pre v-if="resp.example" class="doc-code mt-6px">{{ resp.example }}</pre>
                    </div>
                  </div>
                </div>

                <!-- cURL -->
                <div class="doc-section">
                  <div class="doc-section-header">
                    <span class="doc-section-title">cURL 示例</span>
                    <NButton size="tiny" quaternary @click="copyText(curlPreview, '已复制 cURL')">
                      复制 cURL
                    </NButton>
                  </div>
                  <pre class="doc-code">{{ curlPreview }}</pre>
                </div>
              </NTabPane>

              <NTabPane name="try" tab="在线调试">
                <ApiDocsTryPanel :endpoint="activeEndpoint" />
              </NTabPane>
            </NTabs>
          </div>
        </NScrollbar>
        <div v-else class="apidocs-center">
          <NEmpty description="请从左侧选择一个接口查看文档" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.apidocs-shell {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 148px);
  min-height: 520px;
  overflow: hidden;
}

.apidocs-topbar {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--n-border-color, #e5e7eb);
}

.apidocs-topbar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.apidocs-title-area {
  display: flex;
  align-items: center;
  gap: 8px;
}

.apidocs-title {
  font-size: 15px;
  font-weight: 600;
}

.apidocs-section-tabs {
  overflow-x: auto;
  padding-bottom: 2px;
}

.apidocs-center {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 260px;
}

.apidocs-body {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
  padding-top: 10px;
}

.apidocs-sidebar {
  width: 340px;
  flex-shrink: 0;
  border-right: 1px solid var(--n-border-color, #e5e7eb);
  padding-right: 10px;
  min-height: 0;
}

.group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-right: 6px;
}

.group-name {
  font-weight: 600;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.endpoint-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.endpoint-item {
  width: 100%;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  text-align: left;
  font: inherit;
  transition: background-color 0.15s, border-color 0.15s;
}

.endpoint-item:focus-visible {
  outline: 2px solid var(--n-color-target, #6366f1);
  outline-offset: -2px;
}

.endpoint-item:hover {
  background-color: rgba(99, 102, 241, 0.06);
}

.endpoint-item.active {
  background-color: rgba(99, 102, 241, 0.12);
  border-color: rgba(99, 102, 241, 0.35);
}

.endpoint-item-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.method-badge {
  flex-shrink: 0;
  min-width: 44px;
  justify-content: center;
  font-weight: 600;
}

.endpoint-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.endpoint-summary {
  margin-top: 2px;
  padding-left: 50px;
  font-size: 12px;
  color: #6b7280;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apidocs-detail {
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.detail-inner {
  padding: 2px 8px 16px 2px;
}

.endpoint-hero {
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--n-border-color, #e5e7eb);
  background: rgba(128, 128, 128, 0.03);
}

.hero-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.hero-path {
  font-size: 14px;
  font-weight: 600;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.hero-summary {
  margin-top: 6px;
  font-size: 14px;
  font-weight: 500;
}

.hero-meta {
  margin-top: 4px;
  font-size: 12px;
  color: #6b7280;
}

.doc-section {
  margin-bottom: 16px;
}

.doc-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.doc-section-title {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 6px;
}

.doc-section-header .doc-section-title {
  margin-bottom: 0;
}

.doc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  border: 1px solid var(--n-border-color, #e5e7eb);
  border-radius: 6px;
}

.doc-table th,
.doc-table td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--n-border-color, #e5e7eb);
  text-align: left;
}

.doc-table th {
  background: rgba(128, 128, 128, 0.05);
  font-weight: 600;
}

.doc-empty-hint {
  font-size: 12px;
  color: #888;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(128, 128, 128, 0.04);
}

.response-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.response-card {
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--n-border-color, #e5e7eb);
}

.response-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.response-desc {
  font-size: 13px;
  font-weight: 500;
}

.response-ct {
  margin-left: auto;
  font-size: 12px;
  color: #6b7280;
  font-family: monospace;
}

.doc-code {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(128, 128, 128, 0.07);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  overflow-x: auto;
  max-height: 240px;
}

.doc-code-tall {
  max-height: 360px;
}

.try-panel {
  padding-top: 4px;
}
</style>

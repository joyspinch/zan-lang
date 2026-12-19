import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef } from 'vue';
import { request } from '@/service/request';
import {
  type ApiEndpoint,
  type ParamItem,
  buildBodyExample,
  deriveBlock,
  deriveSection,
  extractOpenApiParams,
  extractOpenApiResponses,
  isApiEndpoint,
  parseTextParams,
  sectionSortRank
} from './api-docs-parser';

export interface ApiDocsGroup {
  block: string;
  items: ApiEndpoint[];
}

export interface ApiDocsSectionTab {
  value: string;
  label: string;
  count: number;
}

export interface UseApiDocsCatalogOptions {
  listUrl: ComputedRef<string>;
  openapiUrl: ComputedRef<string>;
}

export function mergeApiDocsEndpoints(listRows: Record<string, any>[], specRes: Record<string, any> | null): ApiEndpoint[] {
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

  return merged;
}

export function useApiDocsCatalog(options: UseApiDocsCatalogOptions) {
  const { listUrl, openapiUrl } = options;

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

      const listRows: Record<string, any>[] = Array.isArray(listRes?.data?.data)
        ? listRes.data.data
        : Array.isArray(listRes?.data)
          ? listRes.data
          : [];

      const merged = mergeApiDocsEndpoints(listRows, specRes);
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
  const sectionTabs = computed<ApiDocsSectionTab[]>(() => {
    const apiCount = endpoints.value.filter(e => e.section === '/api').length;
    const adminCount = endpoints.value.filter(e => e.section === '/admin').length;
    const otherCount = endpoints.value.length - apiCount - adminCount;

    const list: ApiDocsSectionTab[] = [{ value: '', label: '全部接口', count: endpoints.value.length }];
    if (apiCount > 0) list.push({ value: '/api', label: '/api 开放与壳接口', count: apiCount });
    if (adminCount > 0) list.push({ value: '/admin', label: '/admin 管理后台接口', count: adminCount });
    if (otherCount > 0) list.push({ value: '__other__', label: '认证与健康探针', count: otherCount });
    return list;
  });

  const majorSectionSet = new Set(['/api', '/admin']);

  const filteredEndpoints = computed(() => {
    const kw = keyword.value.trim().toLowerCase();
    return endpoints.value.filter(ep => {
      if (selectedSection.value === '__other__') {
        if (majorSectionSet.has(ep.section)) return false;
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

  const groupedEndpoints = computed<ApiDocsGroup[]>(() => {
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

  function resetFilters() {
    keyword.value = '';
    selectedSection.value = '';
    selectedMethod.value = 'ALL';
    selectedAuth.value = 'ALL';
  }

  onMounted(() => {
    fetchDocs();
  });

  onBeforeUnmount(() => {
    docsSeq += 1;
    docsAbortController?.abort();
    docsAbortController = null;
  });

  return {
    loading,
    loadError,
    apiMeta,
    endpoints,
    keyword,
    selectedSection,
    selectedMethod,
    selectedAuth,
    selectedKey,
    expandedBlocks,
    sectionTabs,
    filteredEndpoints,
    groupedEndpoints,
    activeEndpoint,
    fetchDocs,
    resetFilters
  };
}

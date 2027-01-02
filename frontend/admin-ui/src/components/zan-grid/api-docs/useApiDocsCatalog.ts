import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef } from 'vue';
import { request } from '@/service/request';
import type { ApiEndpoint } from './api-docs-parser';
import {
  type ApiDocsGroup,
  type ApiDocsSectionTab,
  buildApiDocsSectionTabs,
  extractApiDocsListRows,
  filterApiDocsEndpoints,
  groupApiDocsEndpoints,
  mergeApiDocsEndpoints
} from './api-docs-catalog-helpers';

export { type ApiDocsGroup, type ApiDocsSectionTab, mergeApiDocsEndpoints } from './api-docs-catalog-helpers';

export interface UseApiDocsCatalogOptions {
  listUrl: ComputedRef<string>;
  openapiUrl: ComputedRef<string>;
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
        request<unknown>({
          url: listUrl.value,
          method: 'post',
          data: { all: 1, page: 1, pageSize: 500 },
          signal: controller.signal
        }),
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

      const listRows = extractApiDocsListRows(listRes);
      const merged = mergeApiDocsEndpoints(listRows, specRes);
      endpoints.value = merged;

      // Expand top 3 groups by default and select first item
      const firstBlocks = Array.from(new Set(merged.map(e => e.block))).slice(0, 3);
      expandedBlocks.value = firstBlocks;
      if (!selectedKey.value || !merged.some(e => e.key === selectedKey.value)) {
        selectedKey.value = merged[0]?.key || '';
      }
    } catch (err: unknown) {
      if (reqId !== docsSeq || controller.signal.aborted) return;
      loadError.value = err instanceof Error && err.message ? err.message : '加载接口文档失败';
    } finally {
      clearTimeout(timer);
      if (reqId === docsSeq) {
        loading.value = false;
      }
    }
  }

  // Clean business-oriented top section tabs: 全部 / /api / /admin / 公开接口与探针
  const sectionTabs = computed<ApiDocsSectionTab[]>(() => buildApiDocsSectionTabs(endpoints.value));

  const filteredEndpoints = computed(() =>
    filterApiDocsEndpoints(endpoints.value, {
      keyword: keyword.value,
      section: selectedSection.value,
      method: selectedMethod.value,
      auth: selectedAuth.value
    })
  );

  const groupedEndpoints = computed<ApiDocsGroup[]>(() => groupApiDocsEndpoints(filteredEndpoints.value));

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

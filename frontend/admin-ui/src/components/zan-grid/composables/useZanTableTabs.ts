import { computed, ref, type Ref } from 'vue';
import { resolveCrudActionUrl } from '@/service/protocol';

export const appendApiPath = (base: string, path: string) => resolveCrudActionUrl(base, path);

export function splitApiObj(apiObj: string) {
  const source = String(apiObj || '').trim();
  const hashIndex = source.indexOf('#');
  const beforeHash = hashIndex >= 0 ? source.slice(0, hashIndex) : source;
  const hash = hashIndex >= 0 ? source.slice(hashIndex) : '';
  const queryIndex = beforeHash.indexOf('?');

  return {
    path: queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash,
    query: queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '',
    hash
  };
}

export function replaceApiController(apiObj: string, controllerName: string): string {
  const { path, query, hash } = splitApiObj(apiObj);
  const segments = path
    .split('/')
    .map(segment => segment.trim())
    .filter(Boolean);

  if (segments.length === 0) return '';

  segments[segments.length - 1] = String(controllerName || '').trim();
  const nextPath = `/${segments.join('/')}`;
  return `${nextPath}${query ? `?${query}` : ''}${hash}`;
}

export const getTabIndex = (tab: any): string =>
  String(tab?.Index ?? tab?.index ?? tab?.Value ?? tab?.value ?? '').trim();

export const getTabField = (tab: any): string =>
  String(tab?.Field ?? tab?.field ?? '').trim() || 'tab';

export function resolveTabMode(data: any): 'pages' | 'tags' {
  const mode = String(
    data?.Conf?.tabMode ||
      data?.Conf?.TabMode ||
      data?.Conf?.tabsMode ||
      data?.Conf?.TabsMode ||
      data?.tabMode ||
      data?.TabMode ||
      ''
  ).toLowerCase();

  if (['1', 'page', 'pages', 'tab', 'tabs', 'view', 'views'].includes(mode)) {
    return 'pages';
  }

  if (['0', 'tag', 'tags', 'param', 'params', 'query', 'filter'].includes(mode)) {
    return 'tags';
  }

  return Array.isArray(data?.Tabs) &&
    data.Tabs.length > 0 &&
    (!Array.isArray(data?.Columns) || data.Columns.length === 0)
    ? 'pages'
    : 'tags';
}

export interface UseZanTableTabsOptions {
  params: Record<string, any>;
  currentPage: Ref<number>;
  onRefresh: () => void;
}

export function useZanTableTabs(options: UseZanTableTabsOptions) {
  const tabs = ref<any[]>([]);
  const tabMode = ref<'pages' | 'tags'>('tags');
  const activePageTab = ref('');

  const isPageTabs = computed(() => tabMode.value === 'pages');
  const activeTabKey = computed(() => (isPageTabs.value ? activePageTab.value : String(options.params.tab || '')));
  const activeTabField = computed(() => {
    if (tabs.value.length === 0) return 'tab';
    return getTabField(tabs.value[0]);
  });
  const activeFilterTabValue = computed(() => String(options.params[activeTabField.value] ?? options.params.tab ?? ''));

  const handleFilterTabChange = (val: string) => {
    const matched = tabs.value.find(item => getTabIndex(item) === val);
    const field = matched ? getTabField(matched) : activeTabField.value;
    options.params[field] = val;
    if (field !== 'tab') {
      options.params.tab = val;
    }
    options.currentPage.value = 1;
    options.onRefresh();
  };

  return {
    tabs,
    tabMode,
    activePageTab,
    isPageTabs,
    activeTabKey,
    activeTabField,
    activeFilterTabValue,
    handleFilterTabChange
  };
}

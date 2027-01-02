import { computed, ref, type Ref } from 'vue';
import { resolveCrudActionUrl } from '@/service/protocol';
import { getTabField, getTabIndex, replaceApiController, resolveTabMode, splitApiObj } from './model/table-tab-helpers';

export { getTabField, getTabIndex, replaceApiController, resolveTabMode, splitApiObj };

export const appendApiPath = (base: string, path: string) => resolveCrudActionUrl(base, path);

type UnknownRecord = Record<string, unknown>;

export interface UseZanTableTabsOptions {
  params: UnknownRecord;
  currentPage: Ref<number>;
  onRefresh: () => void;
}

export function useZanTableTabs(options: UseZanTableTabsOptions) {
  const tabs = ref<UnknownRecord[]>([]);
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

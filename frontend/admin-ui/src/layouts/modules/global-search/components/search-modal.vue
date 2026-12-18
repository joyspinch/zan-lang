<script lang="ts" setup>
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useDebounceFn } from '@vueuse/core';
import { NSpin, NTag } from 'naive-ui';
import type { InputInst } from 'naive-ui';
import { useRouteStore } from '@/store/modules/route';
import { useAppStore } from '@/store/modules/app';
import { useShellStore } from '@/store/modules/shell';
import { request } from '@/service/request';
import { $t } from '@/locales';
import SearchFooter from './search-footer.vue';

defineProps<{ placeholder: string }>();
defineOptions({ name: 'SearchModal' });

interface RemoteSearchHit {
  module: string;
  group: string;
  title: string;
  link: string;
}

type SearchEntry =
  | { kind: 'menu'; id: string; menu: App.Global.Menu }
  | { kind: 'remote'; id: string; hit: RemoteSearchHit };

const router = useRouter();
const appStore = useAppStore();
const routeStore = useRouteStore();
const shellStore = useShellStore();

const isMobile = computed(() => appStore.isMobile);

const inputRef = ref<InputInst | null>(null);
const keyword = ref('');
const activeIndex = ref(0);
const resultOptions = shallowRef<App.Global.Menu[]>([]);
const remoteHits = shallowRef<RemoteSearchHit[]>([]);
const remoteLoading = ref(false);
let searchSeq = 0;

const requestHits = useDebounceFn(search, 220);
const remoteFailed = ref(false);

const visible = defineModel<boolean>('show', { required: true });

const defaultMenus = computed<App.Global.Menu[]>(() =>
  routeStore.recentMenus.length ? routeStore.recentMenus : routeStore.searchMenus.slice(0, 8)
);

const displayedMenus = computed<App.Global.Menu[]>(() =>
  keyword.value.trim().length > 0 ? resultOptions.value : defaultMenus.value
);

const isDefaultMode = computed(() => keyword.value.trim().length === 0);

const flatEntries = computed<SearchEntry[]>(() => {
  const list: SearchEntry[] = displayedMenus.value.map(menu => ({
    kind: 'menu',
    id: `menu:${menu.routePath}`,
    menu
  }));
  remoteHits.value.forEach((hit, idx) => {
    list.push({
      kind: 'remote',
      id: `remote:${hit.module}:${hit.link}:${idx}`,
      hit
    });
  });
  return list;
});

watch(visible, open => {
  if (!open) resetSearchState();
  if (open) {
    activeIndex.value = 0;
    nextTick(() => {
      inputRef.value?.focus();
    });
  }
});

watch(flatEntries, entries => {
  if (entries.length === 0) {
    activeIndex.value = -1;
  } else if (activeIndex.value < 0 || activeIndex.value >= entries.length) {
    activeIndex.value = 0;
  }
});

// Local matches must be current even when Enter follows the last keystroke immediately.
watch(keyword, () => {
  const seq = ++searchSeq;
  remoteHits.value = [];
  remoteFailed.value = false;
  const trimKeyword = keyword.value.trim();
  const lower = trimKeyword.toLocaleLowerCase();
  resultOptions.value = lower
    ? routeStore.searchMenus.filter(menu => {
        const title = (menu.i18nKey ? $t(menu.i18nKey) : menu.label).toLocaleLowerCase();
        return title.includes(lower) || menu.routePath.toLocaleLowerCase().includes(lower);
      })
    : [];
  activeIndex.value = 0;

  const searchUrl = shellStore.globalSearchUrl;
  remoteLoading.value = Boolean(searchUrl && trimKeyword.length >= 2);
  if (remoteLoading.value) requestHits(seq, searchUrl, trimKeyword);
}, { flush: 'sync' });

async function search(seq: number, searchUrl: string, trimKeyword: string) {
  if (seq !== searchSeq || !visible.value) return;
  try {
    const res = await request<{ items?: any[] }>({
      url: searchUrl,
      method: 'get',
      params: { kw: trimKeyword }
    });
    if (seq !== searchSeq) return;
    if (res.error) throw res.error;
    const rawItems = Array.isArray(res?.data?.items)
      ? res.data.items
      : Array.isArray(res?.data)
        ? (res.data as any[])
        : [];
    remoteHits.value = rawItems
      .map((it: any) => ({
        module: String(it?.module || ''),
        group: String(it?.group || '业务'),
        title: String(it?.title || '').trim(),
        link: String(it?.link || '').trim()
      }))
      .filter(it => it.title && /^(?:\/(?!\/)|https?:\/\/)/i.test(it.link));
  } catch {
    if (seq === searchSeq) remoteFailed.value = true;
  } finally {
    if (seq === searchSeq) remoteLoading.value = false;
  }
}

function resetSearchState() {
  searchSeq += 1;
  resultOptions.value = [];
  remoteHits.value = [];
  remoteLoading.value = false;
  keyword.value = '';
  activeIndex.value = 0;
}

function openMenu(menu: App.Global.Menu) {
  handleClose();
  router.push(menu.routePath);
}

function openRemoteHit(hit: RemoteSearchHit) {
  if (!hit.link) return;
  handleClose();
  if (hit.link.startsWith('/')) {
    router.push(hit.link);
  } else if (/^https?:\/\//i.test(hit.link)) {
    window.open(hit.link, '_blank', 'noopener,noreferrer');
  }
}

function openEntry(entry?: SearchEntry) {
  if (!entry) return;
  if (entry.kind === 'menu') {
    openMenu(entry.menu);
  } else {
    openRemoteHit(entry.hit);
  }
}

function scrollActiveIntoView() {
  nextTick(() => {
    const el = document.querySelector('[data-search-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  });
}

function handleClose() {
  if (!visible.value) return;
  visible.value = false;
}

/** key up */
function handleUp(ev: KeyboardEvent) {
  if (!visible.value || ev.isComposing || ev.keyCode === 229) return;
  const { length } = flatEntries.value;
  if (length === 0) return;
  ev.preventDefault();
  activeIndex.value = activeIndex.value <= 0 ? length - 1 : activeIndex.value - 1;
  scrollActiveIntoView();
}

/** key down */
function handleDown(ev: KeyboardEvent) {
  if (!visible.value || ev.isComposing || ev.keyCode === 229) return;
  const { length } = flatEntries.value;
  if (length === 0) return;
  ev.preventDefault();
  activeIndex.value = activeIndex.value >= length - 1 ? 0 : activeIndex.value + 1;
  scrollActiveIntoView();
}

/** key enter */
function handleEnter(ev: KeyboardEvent) {
  if (!visible.value || ev.isComposing || ev.keyCode === 229) return;
  const entry = flatEntries.value[activeIndex.value];
  if (!entry) return;
  ev.preventDefault();
  openEntry(entry);
}

</script>

<template>
  <NModal
    v-model:show="visible"
    :segmented="{ footer: 'soft' }"
    :closable="false"
    preset="card"
    footer-style="padding: 0; margin: 0"
    class="fixed left-0 right-0"
    :class="[isMobile ? 'size-full top-0px rounded-0' : 'w-630px top-50px']"
    @after-enter="inputRef?.focus()"
    :aria-label="placeholder"
  >
    <NInputGroup>
      <NInput
        ref="inputRef"
        v-model:value="keyword"
        clearable
        :placeholder="placeholder"
        :input-props="{ 'aria-label': placeholder }"
        @keydown.up="handleUp"
        @keydown.down="handleDown"
        @keydown.enter="handleEnter"
      >
        <template #prefix>
          <icon-uil-search class="text-15px text-#94a3b8" />
        </template>
      </NInput>
      <NButton v-if="isMobile" type="primary" ghost @click="handleClose">{{ $t('common.cancel') }}</NButton>
    </NInputGroup>

    <div class="mt-16px" aria-live="polite">
      <div>
        <div v-if="remoteFailed" role="status" class="mb-8px text-13px">业务记录查询失败，请稍后重试</div>
        <NEmpty v-if="!remoteFailed && !remoteLoading && flatEntries.length === 0" :description="$t('common.noData')" />
        <NScrollbar v-else style="max-height: min(360px, 56vh)">
          <div class="flex flex-col gap-10px pb-6px pr-4px">
            <div v-if="displayedMenus.length > 0">
              <div class="mb-6px text-12px font-medium opacity-60">
                {{ isDefaultMode ? (routeStore.recentMenus.length ? '最近访问' : '快捷菜单') : '菜单导航' }}
              </div>
              <div class="flex flex-col gap-5px">
                <button
                  type="button"
                  tabindex="-1"
                  v-for="(menu, idx) in displayedMenus"
                  :key="menu.routePath"
                  :data-search-active="activeIndex === idx ? 'true' : undefined"
                  class="search-item"
                  :class="{ 'is-active': activeIndex === idx }"
                  @mouseenter="activeIndex = idx"
                  @click="openMenu(menu)"
                >
                  <div class="flex min-w-0 items-center gap-10px">
                    <component :is="menu.icon" v-if="menu.icon" class="shrink-0 text-16px opacity-80" />
                    <span class="truncate text-13.5px font-500">
                      {{ menu.i18nKey ? $t(menu.i18nKey) : menu.label }}
                    </span>
                    <span class="truncate text-11.5px opacity-50 font-mono">{{ menu.routePath }}</span>
                  </div>
                  <icon-ant-design-enter-outlined class="ml-8px shrink-0 text-15px opacity-60" />
                </button>
              </div>
            </div>

            <div
              v-if="remoteHits.length > 0"
              class="pt-8px"
              :class="{ 'border-t border-black/8 dark:border-white/10': displayedMenus.length > 0 }"
            >
              <div class="mb-6px text-12px font-medium opacity-60">业务记录</div>
              <div class="flex flex-col gap-5px">
                <button
                  type="button"
                  tabindex="-1"
                  v-for="(hit, idx) in remoteHits"
                  :key="`${hit.module}-${hit.link}-${idx}`"
                  :data-search-active="activeIndex === displayedMenus.length + idx ? 'true' : undefined"
                  class="search-item"
                  :class="{ 'is-active': activeIndex === displayedMenus.length + idx }"
                  @mouseenter="activeIndex = displayedMenus.length + idx"
                  @click="openRemoteHit(hit)"
                >
                  <div class="flex min-w-0 items-center gap-8px">
                    <NTag size="small" :bordered="false" type="info">{{ hit.group }}</NTag>
                    <span class="truncate text-13px">{{ hit.title }}</span>
                  </div>
                  <icon-ant-design-enter-outlined class="ml-8px shrink-0 text-15px opacity-60" />
                </button>
              </div>
            </div>
          </div>
        </NScrollbar>
        <NSpin v-if="remoteLoading" size="small" />
      </div>
    </div>
    <template #footer>
      <SearchFooter v-if="!isMobile" />
    </template>
  </NModal>
</template>

<style lang="scss" scoped>
.search-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
  cursor: pointer;
  border: 1px solid transparent;
  background: transparent;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.search-item.is-active {
  background: var(--zan-active);
  border-color: rgb(var(--primary-color) / 28%);
  color: var(--zan-accent);
}
</style>

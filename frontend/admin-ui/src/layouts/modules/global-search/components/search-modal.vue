<script lang="ts" setup>
import { computed, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import { onKeyStroke, useDebounceFn } from '@vueuse/core';
import { NSpin, NTag } from 'naive-ui';
import { useRouteStore } from '@/store/modules/route';
import { useAppStore } from '@/store/modules/app';
import { useShellStore } from '@/store/modules/shell';
import { request } from '@/service/request';
import { $t } from '@/locales';
import SearchResult from './search-result.vue';
import SearchFooter from './search-footer.vue';

defineOptions({ name: 'SearchModal' });

interface RemoteSearchHit {
  module: string;
  group: string;
  title: string;
  link: string;
}

const router = useRouter();
const appStore = useAppStore();
const routeStore = useRouteStore();
const shellStore = useShellStore();

const isMobile = computed(() => appStore.isMobile);

const keyword = ref('');
const activePath = ref('');
const resultOptions = shallowRef<App.Global.Menu[]>([]);
const remoteHits = shallowRef<RemoteSearchHit[]>([]);
const remoteLoading = ref(false);
let searchSeq = 0;

const handleSearch = useDebounceFn(search, 260);

const visible = defineModel<boolean>('show', { required: true });

async function search() {
  const trimKeyword = keyword.value.trim();
  const lower = trimKeyword.toLocaleLowerCase();
  resultOptions.value = routeStore.searchMenus.filter(menu => {
    const title = (menu.i18nKey ? $t(menu.i18nKey) : menu.label).toLocaleLowerCase();
    return lower && title.includes(lower);
  });
  activePath.value = resultOptions.value[0]?.routePath ?? '';

  const searchUrl = shellStore.globalSearchUrl;
  const seq = ++searchSeq;
  if (!searchUrl || trimKeyword.length < 2) {
    remoteHits.value = [];
    remoteLoading.value = false;
    return;
  }
  remoteLoading.value = true;
  try {
    const res = await request<{ items?: any[] }>({
      url: searchUrl,
      method: 'get',
      params: { kw: trimKeyword }
    });
    if (seq !== searchSeq) return;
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
      .filter(it => Boolean(it.title));
  } catch {
    if (seq === searchSeq) remoteHits.value = [];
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
  activePath.value = '';
}

function openRemoteHit(hit: RemoteSearchHit) {
  if (!hit.link) return;
  handleClose();
  if (hit.link.startsWith('/')) {
    router.push(hit.link);
  } else if (hit.link.startsWith('http://') || hit.link.startsWith('https://')) {
    window.open(hit.link, '_blank', 'noopener,noreferrer');
  }
}

function handleClose() {
  if (!visible.value) return;
  visible.value = false;
}

/** key up */
function handleUp() {
  if (!visible.value) return;
  const { length } = resultOptions.value;
  if (length === 0) return;

  const index = getActivePathIndex();
  if (index === -1) return;

  const activeIndex = index === 0 ? length - 1 : index - 1;

  activePath.value = resultOptions.value[activeIndex].routePath;
}

/** key down */
function handleDown() {
  if (!visible.value) return;
  const { length } = resultOptions.value;
  if (length === 0) return;

  const index = getActivePathIndex();
  if (index === -1) return;

  const activeIndex = index === length - 1 ? 0 : index + 1;

  activePath.value = resultOptions.value[activeIndex].routePath;
}

function getActivePathIndex() {
  return resultOptions.value.findIndex(item => item.routePath === activePath.value);
}

/** key enter */
function handleEnter() {
  if (!visible.value) return;
  if (resultOptions.value?.length === 0 || activePath.value === '') return;
  const target = activePath.value;
  handleClose();
  router.push(target);
}

function registerShortcut() {
  onKeyStroke('Escape', handleClose);
  onKeyStroke('Enter', handleEnter);
  onKeyStroke('ArrowUp', handleUp);
  onKeyStroke('ArrowDown', handleDown);
}

registerShortcut();
</script>

<template>
  <NModal
    v-model:show="visible"
    :segmented="{ footer: 'soft' }"
    :closable="false"
    preset="card"
    auto-focus
    footer-style="padding: 0; margin: 0"
    class="fixed left-0 right-0"
    :class="[isMobile ? 'size-full top-0px rounded-0' : 'w-630px top-50px']"
    @after-leave="resetSearchState"
  >
    <NInputGroup>
      <NInput v-model:value="keyword" clearable :placeholder="$t('common.keywordSearch')" @input="handleSearch">
        <template #prefix>
          <icon-uil-search class="text-15px text-#c2c2c2" />
        </template>
      </NInput>
      <NButton v-if="isMobile" type="primary" ghost @click="handleClose">{{ $t('common.cancel') }}</NButton>
    </NInputGroup>

    <div class="mt-20px">
      <NSpin :show="remoteLoading">
        <NEmpty
          v-if="resultOptions.length === 0 && remoteHits.length === 0"
          :description="$t('common.noData')"
        />
        <template v-else>
          <SearchResult
            v-if="resultOptions.length > 0"
            v-model:path="activePath"
            :options="resultOptions"
            @enter="handleEnter"
          />
          <div v-if="remoteHits.length > 0" class="mt-12px border-t border-black/8 pt-10px dark:border-white/10">
            <div class="mb-6px text-12px font-medium opacity-65">业务记录</div>
            <NScrollbar style="max-height: 240px">
              <div class="flex flex-col gap-6px pb-6px">
                <div
                  v-for="(hit, idx) in remoteHits"
                  :key="`${hit.module}-${hit.link}-${idx}`"
                  class="flex cursor-pointer items-center justify-between rounded-6px bg-black/4 px-12px py-8px transition-colors hover:bg-primary/12 dark:bg-white/6"
                  @click="openRemoteHit(hit)"
                >
                  <div class="flex min-w-0 items-center gap-8px">
                    <NTag size="small" :bordered="false" type="info">{{ hit.group }}</NTag>
                    <span class="truncate text-13px">{{ hit.title }}</span>
                  </div>
                  <icon-ant-design-enter-outlined class="ml-8px shrink-0 text-16px opacity-60" />
                </div>
              </div>
            </NScrollbar>
          </div>
        </template>
      </NSpin>
    </div>
    <template #footer>
      <SearchFooter v-if="!isMobile" />
    </template>
  </NModal>
</template>

<style lang="scss" scoped></style>

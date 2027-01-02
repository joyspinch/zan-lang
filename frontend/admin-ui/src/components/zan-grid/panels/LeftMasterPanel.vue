<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, ref, shallowRef, watch, type VNodeChild } from 'vue';
import { NButton, NEmpty, NInput, NSkeleton, NTag, NTree, NVirtualList, type TreeOption, type VirtualListInst } from 'naive-ui';
import { postDataAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import { unwrapListPayload } from '@/utils/payload';
import { createPageQuery } from '../protocol/page-query';
import {
  buildMasterTreeOptions,
  mapMasterItemActionType,
  matchesMasterItem
} from './left-master-helpers';
import type { LeftPanelSpec } from '../protocol/protocol-normalizer';

type ItemRecord = Record<string, unknown>;

interface Props {
  spec: LeftPanelSpec;
  apiObj: string;
  narrow: boolean;
  selectedValue?: string | number | null;
}

const props = withDefaults(defineProps<Props>(), {
  selectedValue: null
});

const emit = defineEmits<{
  select: [value: string | number, item: ItemRecord];
  action: [action: ItemRecord, item?: ItemRecord];
  loaded: [items: ItemRecord[]];
  empty: [];
}>();

const loading = ref(false);
const keyword = ref('');
const rawItems = shallowRef<ItemRecord[]>([]);
const title = computed(() => props.spec.title || '分类');
const failed = ref(false);
const expanded = ref(false);
const toggle = ref<HTMLButtonElement>();
const list = ref<VirtualListInst>();
const itemsHost = ref<HTMLElement>();
let pendingFocus: number | undefined;
const request = createPageQuery<string>();
const pattern = computed(() => keyword.value.trim().toLowerCase());

const idField = computed(() => props.spec.idField || 'id');
const valueField = computed(() => props.spec.valueField || idField.value);
const labelField = computed(() => props.spec.labelField || 'name');
const parentField = computed(() => props.spec.parentField || 'parentId');
const badgeField = computed(() => props.spec.badgeField || '');
const subtitleField = computed(() => props.spec.subtitleField || '');

function matches(item: ItemRecord, term: string) {
  return matchesMasterItem(item, term, {
    labelField: labelField.value,
    subtitleField: subtitleField.value,
    valueField: valueField.value
  });
}

const filteredItems = computed(() => pattern.value
  ? rawItems.value.filter(item => matches(item, pattern.value)) : rawItems.value);
const listRowHeight = computed(() => subtitleField.value ? 56 : 40);
watch([pattern, rawItems, expanded], () => { pendingFocus = undefined; });
watch(pattern, () => list.value?.scrollTo({ top: 0 }), { flush: 'post' });

// A long jump mounts its destination only after the native scroll event.
function focusPendingRow() {
  if (pendingFocus === undefined) return;
  nextTick(() => {
    if (pendingFocus === undefined) return;
    const target = itemsHost.value?.querySelector<HTMLButtonElement>(`[data-row="${pendingFocus}"]`);
    if (!target) return;
    pendingFocus = undefined;
    if (document.activeElement === document.body || itemsHost.value?.contains(document.activeElement)) {
      target.focus({ preventScroll: true });
    }
  });
}

function moveInList(event: KeyboardEvent, index: number) {
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
  const last = filteredItems.value.length - 1;
  const targets: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: last };
  const target = targets[event.key];
  if (typeof target !== 'number') return;
  event.preventDefault();
  pendingFocus = Math.max(0, Math.min(last, target));
  list.value?.scrollTo({ index: pendingFocus });
  focusPendingRow();
}

function filterTree(term: string, option: TreeOption) {
  return matches(option._raw as ItemRecord, term);
}

const treeOptions = computed<TreeOption[]>(() =>
  buildMasterTreeOptions(rawItems.value, {
    idField: idField.value,
    valueField: valueField.value,
    labelField: labelField.value,
    parentField: parentField.value
  })
);

const selectedKeys = computed(() => {
  if (props.selectedValue === null || props.selectedValue === undefined || props.selectedValue === '') return [];
  return [String(props.selectedValue)];
});

const selectedItem = computed(() => {
  const val = String(props.selectedValue ?? '');
  if (!val) return null;
  return rawItems.value.find(item => String(item[valueField.value] ?? '') === val) || null;
});

function mapItemActionType(act: ItemRecord) {
  return mapMasterItemActionType(act);
}

function toSelectValue(item: ItemRecord): string | number {
  const raw = item[valueField.value];
  return typeof raw === 'number' ? raw : String(raw ?? '');
}

function renderTreeSuffix({ option }: { option: TreeOption }) {
  const raw = option._raw as ItemRecord | undefined;
  if (!raw) return null;

  const nodes: VNodeChild[] = [];
  if (badgeField.value) {
    const badge = raw[badgeField.value];
    if (badge !== undefined && badge !== null && badge !== '') {
      nodes.push(h(NTag, { size: 'tiny', bordered: false, type: 'info' }, () => String(badge)));
    }
  }

  const actions = props.spec.itemActions || [];
  if (actions.length > 0) {
    const isSelected = String(raw[valueField.value] ?? '') === String(props.selectedValue ?? '');
    nodes.push(
      h(
        'span',
        {
          class: ['left-tree-inline-actions', isSelected ? 'is-visible' : ''],
          onClick: (e: MouseEvent) => e.stopPropagation()
        },
        actions.map((act, idx) =>
          h(
            NButton,
            {
              key: idx,
              size: 'tiny',
              text: true,
              type: mapItemActionType(act),
              style: { fontSize: '11px', padding: '0 3px' },
              onClick: (e: MouseEvent) => {
                e.stopPropagation();
                emit('action', act, raw);
              }
            },
            () => String(act.Name || act.Action || '')
          )
        )
      )
    );
  }

  if (nodes.length === 0) return null;
  return h('div', { class: 'flex items-center gap-6px' }, nodes);
}

function closePanel() {
  if (!props.narrow || !expanded.value) return;
  expanded.value = false;
  nextTick(() => toggle.value?.focus());
}

function selectItem(item: ItemRecord) {
  pendingFocus = undefined;
  emit('select', toSelectValue(item), item);
  closePanel();
}

function handleTreeSelect(keys: Array<string | number>) {
  if (!keys.length) return;
  const item = rawItems.value.find(row => String(row[valueField.value]) === String(keys[0]));
  if (item) selectItem(item);
}

async function loadData(keepSelection = true, force = false) {
  const url = resolveCrudActionUrl(props.apiObj, props.spec.dataUrl);
  const read = request.start(url, force || !keepSelection);
  if (!read) return;
  loading.value = true;
  failed.value = false;
  try {
    const res = await postDataAsync(false, url, {}, read.signal);
    if (read.signal.aborted) return;
    if (res.error) throw res.error;
    const list = unwrapListPayload<ItemRecord>(res.data);
    rawItems.value = list;
    emit('loaded', list);
    const target = (keepSelection && selectedItem.value) || list[0];
    if (target) emit('select', toSelectValue(target), target);
    else emit('empty');
  } catch {
    if (!read.signal.aborted) failed.value = true;
  } finally {
    if (read.finish()) loading.value = false;
  }
}

watch([() => props.apiObj, () => props.spec], () => {
  rawItems.value = [];
  keyword.value = '';
  expanded.value = false;
  void loadData(false);
}, { immediate: true });
onBeforeUnmount(request.cancel);

defineExpose({ refresh: () => loadData(true, true), selectedItem, loading, failed });
</script>

<template>
  <aside class="master-panel" :class="{ narrow }" :aria-label="title" :aria-busy="loading"
    :style="{ width: narrow ? '100%' : `${spec.width || 248}px` }" @keydown.esc="closePanel">
    <div class="master-heading">
      <button v-if="narrow" ref="toggle" type="button" class="master-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
        <span>{{ title }}</span>
        <strong class="truncate">{{ selectedItem?.[labelField] ?? (loading ? '加载中' : failed ? '加载失败' : '暂无数据') }}</strong>
        <icon-lucide-chevron-down class="shrink-0" :class="{ 'rotate-180': expanded }" />
      </button>
      <strong v-else class="truncate">{{ title }}</strong>
      <NButton size="small" quaternary :loading="loading" :aria-label="`刷新${title}`" :title="`刷新${title}`" @click="loadData()">
        <template #icon><icon-lucide-refresh-cw /></template>
      </NButton>
    </div>
    <div v-if="failed" role="alert" class="master-error">
      {{ rawItems.length ? '刷新失败，已保留上次结果' : `${title}加载失败` }}
      <NButton text type="primary" size="small" @click="loadData()">重试</NButton>
    </div>
    <div v-if="!narrow || expanded" class="master-content">
      <div v-if="spec.tools?.length" class="flex flex-wrap gap-4px">
        <NButton v-for="(tool, idx) in spec.tools" :key="idx" size="small"
          :type="mapItemActionType(tool)"
          @click="emit('action', tool, selectedItem || undefined)">{{ tool.Name }}</NButton>
      </div>
      <NInput v-if="spec.searchable !== false" v-model:value="keyword" size="small" clearable
        :placeholder="`搜索${title}`" :input-props="{ 'aria-label': `搜索${title}` }">
        <template #prefix><icon-lucide-search /></template>
      </NInput>
      <div v-if="loading && !rawItems.length" class="master-skeleton" role="status" :aria-label="`正在加载${title}`">
        <NSkeleton text :repeat="4" />
      </div>
      <NEmpty v-else-if="!rawItems.length && !failed" size="small" :description="`暂无${title}`" class="py-16px" />
      <div v-else-if="rawItems.length" ref="itemsHost" class="master-items">
        <NTree v-if="spec.mode === 'tree'" block-line default-expand-all virtual-scroll ellipsis :cancelable="false"
          :pattern="pattern" :filter="filterTree" :show-irrelevant-nodes="false" :data="treeOptions" :selected-keys="selectedKeys"
          :render-suffix="renderTreeSuffix" @update:selected-keys="handleTreeSelect">
          <template #empty>
            <NEmpty size="small" :description="`没有匹配的${title}`">
              <template #extra><NButton text type="primary" @click="keyword = ''">清空搜索</NButton></template>
            </NEmpty>
          </template>
        </NTree>
        <NEmpty v-else-if="!filteredItems.length" size="small" :description="`没有匹配的${title}`" class="py-16px">
          <template #extra><NButton text type="primary" @click="keyword = ''">清空搜索</NButton></template>
        </NEmpty>
        <NVirtualList v-else ref="list" :items="filteredItems" :key-field="valueField" :item-size="listRowHeight"
          :default-scroll-key="selectedValue ?? undefined" @scroll="focusPendingRow" v-slot="{ item, index }">
          <div class="master-row" :class="{ selected: item === selectedItem }" :style="{ height: `${listRowHeight}px` }">
            <button type="button" :data-row="index" :aria-pressed="item === selectedItem" :title="String(item[labelField] ?? '')"
              @keydown="moveInList($event, index)" @click="selectItem(item)">
              <span class="min-w-0">
                <span class="block truncate">{{ item[labelField] }}</span>
                <small v-if="subtitleField && item[subtitleField]" class="block truncate">{{ item[subtitleField] }}</small>
              </span>
              <span v-if="badgeField && item[badgeField] != null && item[badgeField] !== ''" class="master-count">{{ item[badgeField] }}</span>
            </button>
            <div v-if="spec.itemActions?.length" class="master-actions">
              <NButton v-for="(act, idx) in spec.itemActions" :key="idx" size="tiny" text :type="mapItemActionType(act)"
                @click="emit('action', act, item)">{{ act.Name || act.Action }}</NButton>
            </div>
          </div>
        </NVirtualList>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.master-panel, .master-content { display: flex; flex-direction: column; min-height: 0; gap: 10px; }
.master-panel {
  flex: none;
  max-width: 40%;
  padding: 10px 12px;
  border-right: 1px solid var(--zan-line);
  background: var(--zan-surface);
  color: var(--zan-ink);
}
.master-content { flex: 1; }
.master-heading, .master-toggle, .master-row, .master-row button, .master-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.master-heading { font-size: 14px; }
.master-error { font-size: 12px; color: var(--zan-muted); }
.master-items { flex: 1; min-height: 0; overflow: auto; }
.master-items :deep(.n-tree-node--selected .n-tree-node-content) { color: var(--zan-accent); font-weight: 600; }
.master-row { border-radius: var(--zan-control-radius); }
.master-row:hover, .master-row:focus-within { background: var(--zan-subtle); }
.master-row.selected { color: var(--zan-accent); background: var(--zan-active); font-weight: 600; }
.master-row > button, .master-toggle {
  flex: 1; min-width: 0; text-align: left; font-size: 13px; cursor: pointer;
  background: transparent; border: 0; color: inherit;
  outline-offset: -2px; border-radius: inherit;
}
.master-row > button { padding: 0 10px; height: 100%; }
.master-row small { color: var(--zan-muted); font-size: 12px; font-weight: 400; }
.master-count { font-variant-numeric: tabular-nums; font-size: 12px; }
.master-actions, :deep(.left-tree-inline-actions) { display: inline-flex; gap: 6px; padding-right: 4px; }
@media (hover: hover) {
  .master-row:not(:hover, :focus-within, .selected) .master-actions,
  :deep(.n-tree-node:not(:hover, :focus-within) .left-tree-inline-actions:not(.is-visible)) { opacity: 0; }
}
.master-panel.narrow {
  max-width: 100%; padding: 4px var(--zan-gutter); border-right: 0; border-bottom: 1px solid var(--zan-line);
}
.master-toggle { justify-content: flex-start; min-height: 40px; }
.master-toggle > span { color: var(--zan-muted); white-space: nowrap; }
.master-toggle > strong { color: var(--zan-accent); }
.narrow .master-content { flex: none; height: min(34dvh, 260px); padding-bottom: 8px; }
.narrow .master-heading .n-button { min-width: 40px; min-height: 40px; }
@media (prefers-reduced-motion: no-preference) {
  .master-skeleton { animation: show-skeleton 120ms 150ms backwards; }
  @keyframes show-skeleton { from { opacity: 0; } }
}
</style>

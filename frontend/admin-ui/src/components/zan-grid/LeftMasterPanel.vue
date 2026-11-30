<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue';
import { NButton, NEmpty, NInput, NSpace, NSpin, NTag, NTree, type TreeOption } from 'naive-ui';
import { postDataAsync } from '@/service/api/common';
import { resolveCrudActionUrl } from '@/service/protocol';
import type { LeftPanelSpec } from './protocol-normalizer';

interface Props {
  spec: LeftPanelSpec;
  apiObj: string;
  selectedValue?: string | number | null;
}

const props = withDefaults(defineProps<Props>(), {
  selectedValue: null
});

const emit = defineEmits<{
  select: [value: string | number, item: Record<string, any>];
  action: [action: Record<string, any>, item?: Record<string, any>];
  loaded: [items: Record<string, any>[]];
}>();

const loading = ref(false);
const keyword = ref('');
const rawItems = ref<Record<string, any>[]>([]);

const idField = computed(() => props.spec.idField || 'id');
const valueField = computed(() => props.spec.valueField || idField.value);
const labelField = computed(() => props.spec.labelField || 'name');
const parentField = computed(() => props.spec.parentField || 'parentId');
const badgeField = computed(() => props.spec.badgeField || '');
const subtitleField = computed(() => props.spec.subtitleField || '');

const filteredItems = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return rawItems.value;
  return rawItems.value.filter(item => {
    const label = String(item[labelField.value] ?? '').toLowerCase();
    const sub = subtitleField.value ? String(item[subtitleField.value] ?? '').toLowerCase() : '';
    const val = String(item[valueField.value] ?? '').toLowerCase();
    return label.includes(kw) || sub.includes(kw) || val.includes(kw);
  });
});

function buildTreeOptions(items: Record<string, any>[]): TreeOption[] {
  const byId = new Map<string, TreeOption & { _raw: Record<string, any>; _parent: string }>();
  items.forEach(item => {
    const key = String(item[valueField.value] ?? item[idField.value] ?? '');
    const idKey = String(item[idField.value] ?? key);
    const parent = String(item[parentField.value] ?? '0');
    byId.set(idKey, {
      key,
      label: String(item[labelField.value] ?? key),
      children: [],
      _raw: item,
      _parent: parent
    });
  });

  const roots: TreeOption[] = [];
  byId.forEach(node => {
    const p = node._parent;
    if (p && p !== '0' && byId.has(p) && p !== String(node._raw[idField.value])) {
      byId.get(p)!.children!.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

const treeOptions = computed<TreeOption[]>(() => buildTreeOptions(filteredItems.value));

const selectedKeys = computed(() => {
  if (props.selectedValue === null || props.selectedValue === undefined || props.selectedValue === '') return [];
  return [String(props.selectedValue)];
});

const selectedItem = computed(() => {
  const val = String(props.selectedValue ?? '');
  if (!val) return null;
  return rawItems.value.find(item => String(item[valueField.value] ?? '') === val) || null;
});

function mapItemActionType(act: Record<string, any>): 'primary' | 'error' | 'warning' | 'info' | 'default' {
  const t = String(act?.Type || act?.type || '').toLowerCase();
  const n = String(act?.Name || act?.name || '');
  if (t === 'danger' || t === 'error' || /删除|移除/.test(n)) return 'error';
  if (t === 'warning' || /禁用|停用/.test(n)) return 'warning';
  if (t === 'primary' || /编辑|修改/.test(n)) return 'primary';
  return 'default';
}

function renderTreeSuffix({ option }: { option: TreeOption }) {
  const raw = (option as any)._raw as Record<string, any> | undefined;
  if (!raw) return null;

  const nodes: any[] = [];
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
            () => act.Name || act.Action
          )
        )
      )
    );
  }

  if (nodes.length === 0) return null;
  return h('div', { class: 'flex items-center gap-6px' }, nodes);
}

function handleTreeSelect(keys: Array<string | number>) {
  if (!keys.length) return;
  const key = String(keys[0]);
  const item = rawItems.value.find(row => String(row[valueField.value] ?? '') === key);
  if (item) {
    emit('select', item[valueField.value], item);
  }
}

function handleListClick(item: Record<string, any>) {
  emit('select', item[valueField.value], item);
}

async function loadData(keepSelection = true) {
  if (!props.spec.dataUrl || !props.apiObj) return;
  loading.value = true;
  try {
    const url = resolveCrudActionUrl(props.apiObj, props.spec.dataUrl);
    const res: any = await postDataAsync(false, url, {});
    const payload = res?.data;
    const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
    rawItems.value = list;
    emit('loaded', list);

    if (list.length > 0) {
      const currentVal = String(props.selectedValue ?? '');
      const existing = keepSelection && currentVal ? list.find((r: any) => String(r[valueField.value] ?? '') === currentVal) : null;
      const target = existing || list[0];
      emit('select', target[valueField.value], target);
    }
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.apiObj, props.spec.dataUrl],
  () => {
    loadData(false);
  }
);

onMounted(() => {
  loadData(false);
});

defineExpose({
  refresh: () => loadData(true),
  selectedItem
});
</script>

<template>
  <div
    class="flex flex-col border-r border-[var(--n-border-color)] pr-12px mr-12px shrink-0"
    :style="{ width: `${spec.width || 248}px` }"
  >
    <div class="flex items-center justify-between gap-6px mb-8px">
      <span class="text-14px font-600 truncate">{{ spec.title || '分类列表' }}</span>
      <NSpace :size="4">
        <NButton
          v-for="(tool, idx) in spec.tools || []"
          :key="idx"
          size="tiny"
          :type="(tool.Type === 'danger' ? 'error' : tool.Type) || 'primary'"
          @click="emit('action', tool, selectedItem || undefined)"
        >
          {{ tool.Name }}
        </NButton>
        <NButton size="tiny" quaternary @click="loadData(true)">刷新</NButton>
      </NSpace>
    </div>

    <NInput
      v-if="spec.searchable !== false"
      v-model:value="keyword"
      size="small"
      clearable
      placeholder="搜索..."
      class="mb-8px"
    />

    <div class="flex-1 min-h-0 overflow-auto">
      <NSpin :show="loading">
        <NEmpty v-if="!loading && filteredItems.length === 0" description="暂无数据" class="py-24px" />

        <NTree
          v-else-if="spec.mode === 'tree'"
          block-line
          default-expand-all
          :data="treeOptions"
          :selected-keys="selectedKeys"
          :render-suffix="renderTreeSuffix"
          @update:selected-keys="handleTreeSelect"
        />

        <div v-else class="flex flex-col gap-4px">
          <div
            v-for="item in filteredItems"
            :key="String(item[valueField])"
            class="left-list-row px-10px py-8px rounded-6px cursor-pointer border transition-colors"
            :class="
              String(item[valueField]) === String(selectedValue ?? '')
                ? 'is-selected border-[var(--n-color-target)] bg-[var(--n-color-hover)] font-500'
                : 'border-transparent hover:bg-[var(--n-color-hover)]'
            "
            @click="handleListClick(item)"
          >
            <div class="flex items-center justify-between gap-6px">
              <span class="truncate text-13px">{{ item[labelField] }}</span>
              <div class="flex items-center gap-4px shrink-0">
                <div v-if="(spec.itemActions || []).length > 0" class="left-item-actions" @click.stop>
                  <NButton
                    v-for="(act, idx) in spec.itemActions"
                    :key="idx"
                    size="tiny"
                    text
                    :type="mapItemActionType(act)"
                    @click.stop="emit('action', act, item)"
                  >
                    {{ act.Name }}
                  </NButton>
                </div>
                <NTag
                  v-if="badgeField && item[badgeField] !== undefined && item[badgeField] !== ''"
                  size="tiny"
                  :bordered="false"
                  type="info"
                >
                  {{ item[badgeField] }}
                </NTag>
              </div>
            </div>
            <div v-if="subtitleField && item[subtitleField]" class="text-11px text-#888 truncate mt-2px">
              {{ item[subtitleField] }}
            </div>
          </div>
        </div>
      </NSpin>
    </div>
  </div>
</template>

<style scoped>
.left-list-row .left-item-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  opacity: 0;
  transition: opacity 0.15s ease;
}

.left-list-row:hover .left-item-actions,
.left-list-row.is-selected .left-item-actions {
  opacity: 1;
}

:deep(.left-tree-inline-actions) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.15s ease;
}

:deep(.n-tree-node:hover .left-tree-inline-actions),
:deep(.left-tree-inline-actions.is-visible) {
  opacity: 1;
}
</style>

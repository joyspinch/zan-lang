<script setup lang="ts">
import { computed, ref } from 'vue';
import { NAlert, NButton, NCheckbox, NInput, NSpace, NTag } from 'naive-ui';

interface PermBitSpec {
  bit: number;
  name: string;
  label?: string;
  value: string;
}

interface PermScreenSpec {
  screen: string;
  name: string;
  bits: PermBitSpec[];
}

interface Props {
  value?: string | string[];
  modelValue?: string | string[];
  disabled?: boolean;
  readonly?: boolean;
  screens?: PermScreenSpec[];
  unmarked?: string;
  field?: { props?: { screens?: PermScreenSpec[]; unmarked?: string }; [key: string]: unknown };
}

const props = withDefaults(defineProps<Props>(), {
  value: '',
  modelValue: undefined,
  disabled: false,
  readonly: false,
  screens: () => [],
  unmarked: '',
  field: () => ({})
});

const emit = defineEmits<{
  'update:value': [value: string];
  'update:modelValue': [value: string];
  change: [value: string];
}>();

const keyword = ref('');

const screenList = computed<PermScreenSpec[]>(() => {
  const fromProps = props.screens?.length ? props.screens : props.field?.props?.screens;
  return Array.isArray(fromProps) ? fromProps : [];
});

const unmarkedText = computed(() => String(props.unmarked || props.field?.props?.unmarked || '').trim());

const allBitColumns = computed(() => {
  const map = new Map<string, { name: string; label: string }>();
  const labelMap: Record<string, string> = {
    View: '查看',
    Create: '新增',
    Update: '修改',
    Delete: '删除',
    Export: '导出'
  };
  screenList.value.forEach(s => {
    (s.bits || []).forEach(b => {
      if (!map.has(b.name)) {
        map.set(b.name, { name: b.name, label: b.label || labelMap[b.name] || b.name });
      }
    });
  });
  return Array.from(map.values());
});

const filteredScreens = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return screenList.value;
  return screenList.value.filter(
    s => s.name.toLowerCase().includes(kw) || s.screen.toLowerCase().includes(kw)
  );
});

const selectedSet = computed(() => {
  const raw = props.modelValue !== undefined ? props.modelValue : props.value;
  if (Array.isArray(raw)) {
    return new Set(raw.map(v => String(v).trim()).filter(Boolean));
  }
  return new Set(
    String(raw || '')
      .split(',')
      .map(v => v.trim())
      .filter(Boolean)
  );
});

function emitSet(next: Set<string>) {
  const serialized = Array.from(next).join(',');
  emit('update:value', serialized);
  emit('update:modelValue', serialized);
  emit('change', serialized);
}

function toggleValue(val: string, checked: boolean) {
  if (props.disabled || props.readonly) return;
  const next = new Set(selectedSet.value);
  if (checked) next.add(val);
  else next.delete(val);
  emitSet(next);
}

function toggleRow(screen: PermScreenSpec) {
  if (props.disabled || props.readonly) return;
  const next = new Set(selectedSet.value);
  const vals = (screen.bits || []).map(b => b.value);
  const allOn = vals.length > 0 && vals.every(v => next.has(v));
  vals.forEach(v => {
    if (allOn) next.delete(v);
    else next.add(v);
  });
  emitSet(next);
}

function toggleColumn(bitName: string) {
  if (props.disabled || props.readonly) return;
  const next = new Set(selectedSet.value);
  const vals: string[] = [];
  filteredScreens.value.forEach(s => {
    const found = (s.bits || []).find(b => b.name === bitName);
    if (found) vals.push(found.value);
  });
  const allOn = vals.length > 0 && vals.every(v => next.has(v));
  vals.forEach(v => {
    if (allOn) next.delete(v);
    else next.add(v);
  });
  emitSet(next);
}

function selectAll(on: boolean) {
  if (props.disabled || props.readonly) return;
  const next = new Set(selectedSet.value);
  filteredScreens.value.forEach(s => {
    (s.bits || []).forEach(b => {
      if (on) next.add(b.value);
      else next.delete(b.value);
    });
  });
  emitSet(next);
}

function findBit(screen: PermScreenSpec, bitName: string) {
  return (screen.bits || []).find(b => b.name === bitName);
}

function formatScreenCode(raw: string) {
  return String(raw || '')
    .replace(/^Zan_Web_Admin_/, '')
    .replace(/Controller$/, '')
    .replace(/_/g, ' / ');
}
</script>

<template>
  <div class="w-full flex flex-col gap-8px">
    <div class="flex flex-wrap items-center justify-between gap-8px">
      <NInput v-model:value="keyword" size="small" clearable placeholder="搜索屏幕名称或标识" style="width: 220px" />
      <NSpace :size="6" align="center">
        <NTag size="small" :bordered="false" type="info">已选 {{ selectedSet.size }} 项</NTag>
        <NButton size="tiny" :disabled="disabled || readonly" @click="selectAll(true)">全选</NButton>
        <NButton size="tiny" :disabled="disabled || readonly" @click="selectAll(false)">清空</NButton>
      </NSpace>
    </div>

    <div class="max-h-360px overflow-auto border border-[var(--n-border-color)] rounded-6px">
      <table class="w-full text-13px border-collapse">
        <thead>
          <tr class="bg-[var(--n-table-header-color)] sticky top-0 z-1">
            <th class="text-left px-10px py-6px border-b border-[var(--n-border-color)]">功能屏幕</th>
            <th
              v-for="col in allBitColumns"
              :key="col.name"
              class="text-center px-8px py-6px border-b border-[var(--n-border-color)] cursor-pointer select-none"
              :title="`点击切换整列「${col.label}」`"
              @click="toggleColumn(col.name)"
            >
              {{ col.label }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in filteredScreens"
            :key="s.screen"
            class="border-b border-[var(--n-border-color)] hover:bg-[var(--n-table-color-hover)]"
          >
            <td class="px-10px py-6px cursor-pointer select-none" :title="s.screen" @click="toggleRow(s)">
              <div class="font-500">{{ s.name || s.screen }}</div>
              <div class="text-11px text-#888">{{ formatScreenCode(s.screen) }}</div>
            </td>
            <td v-for="col in allBitColumns" :key="col.name" class="text-center px-8px py-6px">
              <NCheckbox
                v-if="findBit(s, col.name)"
                :checked="selectedSet.has(findBit(s, col.name)!.value)"
                :disabled="disabled || readonly"
                @update:checked="checked => toggleValue(findBit(s, col.name)!.value, checked)"
              />
              <span v-else class="text-#bbb">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <NAlert v-if="unmarkedText" type="warning" :show-icon="true">
      以下受保护动作未声明权限位，暂不可在此授权：{{ unmarkedText }}
    </NAlert>
  </div>
</template>

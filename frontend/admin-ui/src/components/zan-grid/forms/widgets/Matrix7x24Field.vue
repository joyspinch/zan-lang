<script setup lang="ts">
import { computed, ref } from 'vue';
import { NButton, NInputNumber, NSelect, NSpace, NTag } from 'naive-ui';
import type { ZanFormField } from 'zan-admin-form/naive';

interface MatrixPreset {
  label: string;
  matrix?: number[][];
  fill?: { days: number[]; startHour: number; endHour: number; value: number }[];
}

interface Props {
  field: ZanFormField;
  modelValue?: any;
  disabled?: boolean;
  readonly?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: () => [],
  disabled: false,
  readonly: false
});

const emit = defineEmits<{
  'update:modelValue': [value: number[][]];
}>();

const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

const cfg = computed<Record<string, any>>(() => (props.field?.props || {}) as Record<string, any>);
const binaryOnly = computed(() => Boolean(cfg.value.binaryOnly));
const maxValue = computed(() => {
  if (binaryOnly.value) return 100;
  const mv = Number(cfg.value.maxValue ?? 500);
  return Number.isFinite(mv) && mv > 0 ? mv : 500;
});
const steps = computed<number[]>(() => {
  if (binaryOnly.value) return [0, 100];
  return Array.isArray(cfg.value.steps) && cfg.value.steps.length > 0 ? cfg.value.steps.map(Number) : [0, 50, 100, 120, 150];
});
const defaultCell = computed(() => Number(cfg.value.defaultValue ?? 100));

function normalizeVal(val: number): number {
  const n = Number(val);
  if (binaryOnly.value) return n < 100 ? 0 : 100;
  if (!Number.isFinite(n)) return defaultCell.value;
  return Math.max(0, Math.min(maxValue.value, Math.round(n)));
}

function makeEmptyMatrix(fill = defaultCell.value): number[][] {
  const v = normalizeVal(fill);
  return Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => v));
}

const matrix = computed<number[][]>(() => {
  const raw = props.modelValue;
  if (Array.isArray(raw) && raw.length === 7 && Array.isArray(raw[0])) {
    return raw.map(row => Array.from({ length: 24 }, (_, h) => normalizeVal(Number(row[h] ?? defaultCell.value))));
  }
  return makeEmptyMatrix();
});

const dayMode = ref<'all' | 'weekday' | 'weekend'>('all');
const startHour = ref(0);
const endHour = ref(23);
const fillValue = ref(100);

const defaultPresets: MatrixPreset[] = [
  { label: '全天 100%', fill: [{ days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 23, value: 100 }] },
  {
    label: '日间高峰',
    fill: [
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 7, value: 50 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 8, endHour: 22, value: 120 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 23, endHour: 23, value: 80 }
    ]
  },
  {
    label: '晚间冲刺',
    fill: [
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 8, value: 0 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 9, endHour: 18, value: 100 },
      { days: [0, 1, 2, 3, 4, 5, 6], startHour: 19, endHour: 23, value: 150 }
    ]
  },
  { label: '全部清零', fill: [{ days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 23, value: 0 }] }
];

const presets = computed<MatrixPreset[]>(() =>
  Array.isArray(cfg.value.presets) && cfg.value.presets.length > 0 ? cfg.value.presets : defaultPresets
);

function updateMatrix(next: number[][]) {
  if (props.disabled || props.readonly) return;
  emit('update:modelValue', next);
}

function cycleCell(dayIdx: number, hourIdx: number) {
  if (props.disabled || props.readonly) return;
  const next = matrix.value.map(r => [...r]);
  const current = next[dayIdx][hourIdx];
  const idx = steps.value.indexOf(current);
  next[dayIdx][hourIdx] = steps.value[(idx + 1) % steps.value.length];
  updateMatrix(next);
}

function applyBatchFill() {
  const days =
    dayMode.value === 'weekday' ? [0, 1, 2, 3, 4] : dayMode.value === 'weekend' ? [5, 6] : [0, 1, 2, 3, 4, 5, 6];
  const s = Math.max(0, Math.min(23, Number(startHour.value || 0)));
  const e = Math.max(s, Math.min(23, Number(endHour.value ?? 23)));
  const next = matrix.value.map(r => [...r]);
  const v = normalizeVal(Number(fillValue.value ?? 100));
  days.forEach(d => {
    for (let h = s; h <= e; h += 1) {
      next[d][h] = v;
    }
  });
  updateMatrix(next);
}

function applyPreset(preset: MatrixPreset) {
  if (preset.matrix && preset.matrix.length === 7) {
    updateMatrix(preset.matrix.map(r => r.map(normalizeVal)));
    return;
  }
  const next = makeEmptyMatrix();
  (preset.fill || []).forEach(rule => {
    const v = normalizeVal(rule.value);
    rule.days.forEach(d => {
      if (d < 0 || d > 6) return;
      for (let h = Math.max(0, rule.startHour); h <= Math.min(23, rule.endHour); h += 1) {
        next[d][h] = v;
      }
    });
  });
  updateMatrix(next);
}

function cellStyle(val: number) {
  if (val <= 0) return { background: 'rgba(148, 163, 184, 0.18)', color: '#64748b' };
  if (val < 100) return { background: 'rgba(59, 130, 246, 0.22)', color: '#1d4ed8' };
  if (val === 100) return { background: 'rgba(16, 185, 129, 0.22)', color: '#047857' };
  if (val <= 120) return { background: 'rgba(245, 158, 11, 0.26)', color: '#b45309' };
  return { background: 'rgba(239, 68, 68, 0.28)', color: '#b91c1c' };
}
</script>

<template>
  <div class="w-full flex flex-col gap-2">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <NSpace :size="6" wrap>
        <NButton
          v-for="p in presets"
          :key="p.label"
          size="tiny"
          secondary
          :disabled="disabled || readonly"
          @click="applyPreset(p)"
        >
          {{ p.label }}
        </NButton>
      </NSpace>
      <NTag size="tiny" :bordered="false">点击单元格循环：{{ steps.join(' → ') }}</NTag>
    </div>

    <div class="flex flex-wrap items-center gap-2 text-xs">
      <NSelect
        v-model:value="dayMode"
        size="tiny"
        style="width: 96px"
        :disabled="disabled || readonly"
        :options="[
          { label: '全周', value: 'all' },
          { label: '工作日', value: 'weekday' },
          { label: '周末', value: 'weekend' }
        ]"
      />
      <NInputNumber v-model:value="startHour" size="tiny" :min="0" :max="23" style="width: 78px" :disabled="disabled || readonly" />
      <span>至</span>
      <NInputNumber v-model:value="endHour" size="tiny" :min="0" :max="23" style="width: 78px" :disabled="disabled || readonly" />
      <span>时，设为</span>
      <NInputNumber
        v-model:value="fillValue"
        size="tiny"
        :min="0"
        :max="maxValue"
        :step="binaryOnly ? 100 : 10"
        style="width: 86px"
        :disabled="disabled || readonly"
      />
      <NButton size="tiny" type="primary" :disabled="disabled || readonly" @click="applyBatchFill">批量填充</NButton>
    </div>

    <div class="overflow-x-auto border border-gray-200 dark:border-gray-700 rounded">
      <table class="w-full border-collapse text-center text-11px select-none">
        <thead>
          <tr class="bg-gray-50 dark:bg-gray-800">
            <th class="px-1.5 py-1 border-b border-r border-gray-200 dark:border-gray-700 w-10">日\时</th>
            <th v-for="h in HOURS" :key="h" class="px-0.5 py-1 border-b border-gray-200 dark:border-gray-700 font-normal">
              {{ h }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(dayLabel, dIdx) in DAY_LABELS" :key="dayLabel">
            <td class="px-1.5 py-1 border-r border-b border-gray-200 dark:border-gray-700 font-medium whitespace-nowrap">
              {{ dayLabel }}
            </td>
            <td
              v-for="h in HOURS"
              :key="h"
              class="px-0.5 py-1 border-b border-r border-gray-100 dark:border-gray-800 cursor-pointer transition-opacity hover:opacity-80"
              :style="cellStyle(matrix[dIdx][h])"
              @click="cycleCell(dIdx, h)"
            >
              {{ matrix[dIdx][h] }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

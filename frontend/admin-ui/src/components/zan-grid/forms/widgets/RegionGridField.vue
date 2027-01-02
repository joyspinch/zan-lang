<script setup lang="ts">
import { computed } from 'vue';
import { NButton, NCheckbox, NCheckboxGroup, NSpace, NTag } from 'naive-ui';
import type { ZanFormField } from '@/components/zan-grid/forms/engine';

interface RegionOption {
  label: string;
  value: string;
}

interface RegionPreset {
  label: string;
  values: string[];
}

type UnknownRecord = Record<string, unknown>;

interface Props {
  field: ZanFormField;
  modelValue?: unknown;
  disabled?: boolean;
  readonly?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: () => [],
  disabled: false,
  readonly: false
});

const emit = defineEmits<{
  'update:modelValue': [value: string[]];
}>();

const DEFAULT_REGIONS: RegionOption[] = [
  { label: '北京', value: '11' },
  { label: '天津', value: '12' },
  { label: '河北', value: '13' },
  { label: '山西', value: '14' },
  { label: '内蒙古', value: '15' },
  { label: '辽宁', value: '21' },
  { label: '吉林', value: '22' },
  { label: '黑龙江', value: '23' },
  { label: '上海', value: '31' },
  { label: '江苏', value: '32' },
  { label: '浙江', value: '33' },
  { label: '安徽', value: '34' },
  { label: '福建', value: '35' },
  { label: '江西', value: '36' },
  { label: '山东', value: '37' },
  { label: '河南', value: '41' },
  { label: '湖北', value: '42' },
  { label: '湖南', value: '43' },
  { label: '广东', value: '44' },
  { label: '广西', value: '45' },
  { label: '海南', value: '46' },
  { label: '重庆', value: '50' },
  { label: '四川', value: '51' },
  { label: '贵州', value: '52' },
  { label: '云南', value: '53' },
  { label: '西藏', value: '54' },
  { label: '陕西', value: '61' },
  { label: '甘肃', value: '62' },
  { label: '青海', value: '63' },
  { label: '宁夏', value: '64' },
  { label: '新疆', value: '65' }
];

const REMOTE_CODES = new Set(['15', '54', '62', '63', '64', '65']);

const cfg = computed<UnknownRecord>(() => (props.field?.props || {}) as UnknownRecord);

const options = computed<RegionOption[]>(() => {
  const fromField = Array.isArray(props.field?.options) && props.field.options.length > 0 ? props.field.options : cfg.value.options;
  if (Array.isArray(fromField) && fromField.length > 0) {
    return fromField.map((rawOpt: unknown) => {
      const o = rawOpt && typeof rawOpt === 'object' ? (rawOpt as UnknownRecord) : {};
      return {
        label: String(o.label ?? o.name ?? o.value ?? ''),
        value: String(o.value ?? o.code ?? o.id ?? '')
      };
    });
  }
  return DEFAULT_REGIONS;
});

const selectedValues = computed<string[]>(() => {
  if (Array.isArray(props.modelValue)) return props.modelValue.map(v => String(v));
  if (typeof props.modelValue === 'string' && props.modelValue.trim()) {
    return props.modelValue.split(',').map(s => s.trim()).filter(Boolean);
  }
  return [];
});

const remoteCodeSet = computed(() => {
  if (Array.isArray(cfg.value.remoteCodes)) {
    return new Set(cfg.value.remoteCodes.map(v => String(v)));
  }
  return REMOTE_CODES;
});

const presets = computed<RegionPreset[]>(() => {
  if (Array.isArray(cfg.value.presets) && cfg.value.presets.length > 0) {
    return cfg.value.presets as RegionPreset[];
  }
  const all = options.value.map(o => o.value);
  return [
    { label: '全选', values: all },
    { label: '江浙沪广京', values: ['32', '33', '31', '44', '11'].filter(v => all.includes(v)) },
    { label: '剔除偏远', values: all.filter(v => !remoteCodeSet.value.has(v)) },
    { label: '清空', values: [] }
  ];
});

function setValues(vals: Array<string | number>) {
  if (props.disabled || props.readonly) return;
  emit('update:modelValue', vals.map(v => String(v)));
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
          @click="setValues(p.values)"
        >
          {{ p.label }}
        </NButton>
      </NSpace>
      <NTag size="tiny" type="info" :bordered="false">已选 {{ selectedValues.length }} / {{ options.length }}</NTag>
    </div>

    <div class="p-2.5 border border-gray-200 dark:border-gray-700 rounded max-h-56 overflow-y-auto">
      <NCheckboxGroup :value="selectedValues" :disabled="disabled || readonly" @update:value="setValues">
        <div class="grid grid-cols-4 gap-y-1.5 gap-x-2">
          <NCheckbox v-for="opt in options" :key="opt.value" :value="opt.value" :label="opt.label" />
        </div>
      </NCheckboxGroup>
    </div>
  </div>
</template>

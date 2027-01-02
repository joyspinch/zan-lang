<script setup lang="ts">
import type { PopoverPlacement } from 'naive-ui';
import { themeLayoutModeRecord } from '@/constants/app';
import { $t } from '@/locales';

defineOptions({
  name: 'LayoutModeCard'
});

interface Props {
  mode: UnionKey.ThemeLayoutMode;
  disabled?: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  (e: 'update:mode', mode: UnionKey.ThemeLayoutMode): void;
}>();

const layoutConfig: Record<
  UnionKey.ThemeLayoutMode,
  {
    placement: PopoverPlacement;
    directionClass: string;
  }
> = {
  vertical: {
    placement: 'bottom',
    directionClass: 'flex'
  },
  horizontal: {
    placement: 'bottom',
    directionClass: 'flex-col'
  }
};

function handleChangeMode(mode: UnionKey.ThemeLayoutMode) {
  if (props.disabled) return;
  emit('update:mode', mode);
}
</script>

<template>
  <div class="grid grid-cols-2 gap-16px">
    <div
      v-for="(item, key) in layoutConfig"
      :key="key"
      class="flex-col-center cursor-pointer"
      @click="handleChangeMode(key)"
    >
      <IconTooltip :placement="item.placement">
        <template #trigger>
          <div
            class="h-64px w-108px gap-6px rd-6px p-6px shadow ring-2 ring-transparent transition-all hover:ring-primary"
            :class="{ '!ring-primary': mode === key }"
          >
            <div class="h-full w-full gap-1" :class="[item.directionClass]">
              <slot :name="key"></slot>
            </div>
          </div>
        </template>
        {{ $t(`theme.layout.layoutMode.${key}_detail`) }}
      </IconTooltip>
      <p class="mt-8px text-12px">{{ $t(themeLayoutModeRecord[key]) }}</p>
    </div>
  </div>
</template>

<style scoped></style>

<script setup lang="ts">
import type { LocationQueryRaw } from 'vue-router';
import { NButton, NCard, NProgress, NTag } from 'naive-ui';

interface BiPanelItem {
  label?: string;
  value?: string | number;
  suffix?: string;
  subtitle?: string;
  badge?: string;
  badgeType?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
  progress?: number | string;
  route?: string;
  query?: LocationQueryRaw;
  [key: string]: unknown;
}

interface BiPanelSpec {
  title?: string;
  subtitle?: string;
  route?: string;
  routeLabel?: string;
  columns?: number | string;
  items?: BiPanelItem[];
  [key: string]: unknown;
}

defineProps<{
  panels: BiPanelSpec[];
}>();

const emit = defineEmits<{
  (e: 'navigate', route?: string, query?: LocationQueryRaw): void;
}>();
</script>

<template>
  <div
    v-if="panels.length > 0"
    class="grid gap-12px"
    :class="panels.length === 1 ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'"
  >
    <NCard
      v-for="(panel, pIdx) in panels"
      :key="`panel_${pIdx}`"
      size="small"
      :title="panel.title"
    >
      <template v-if="panel.route" #header-extra>
        <NButton size="tiny" text type="primary" @click="emit('navigate', panel.route)">
          {{ panel.routeLabel || '进入管理' }} →
        </NButton>
      </template>
      <div v-if="panel.subtitle" class="text-12px opacity-65 mb-8px">{{ panel.subtitle }}</div>
      <div
        class="grid gap-8px"
        :style="{ gridTemplateColumns: `repeat(${Number(panel.columns) || 2}, minmax(0, 1fr))` }"
      >
        <component
          :is="item.route ? 'button' : 'div'"
          v-for="(item, iIdx) in panel.items || []"
          :key="`pitem_${iIdx}`"
          :type="item.route ? 'button' : undefined"
          class="text-left min-w-0 rounded-6px border border-[var(--zan-line)] px-10px py-8px transition-colors"
          :class="{ 'cursor-pointer hover:border-primary': Boolean(item.route) }"
          @click="item.route && emit('navigate', item.route, item.query)"
        >
          <div class="flex items-center justify-between gap-6px">
            <span class="text-12px font-500 truncate">{{ item.label }}</span>
            <NTag v-if="item.badge" size="tiny" :type="item.badgeType || 'info'" :bordered="false">
              {{ item.badge }}
            </NTag>
          </div>
          <div class="text-15px font-600 tabular-nums mt-4px">
            {{ item.value }}<span v-if="item.suffix" class="text-11px opacity-70 ml-2px">{{ item.suffix }}</span>
          </div>
          <div v-if="item.subtitle" class="text-11px opacity-65 mt-2px truncate">{{ item.subtitle }}</div>
          <NProgress
            v-if="item.progress !== undefined"
            class="mt-6px"
            type="line"
            :percentage="Number(item.progress) || 0"
            :show-indicator="false"
            :height="5"
          />
        </component>
      </div>
    </NCard>
  </div>
</template>

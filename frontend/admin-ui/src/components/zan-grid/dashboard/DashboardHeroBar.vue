<script setup lang="ts">
import { NButton, NInput, NSpace, NTag } from 'naive-ui';

interface Props {
  mode: 'overview' | 'monitor' | 'history';
  title: string;
  subtitle: string;
  greetingText: string;
  currentUserName: string;
  showServerMetrics: boolean;
  sseConnected: boolean;
  scopeLabel?: string;
  scopeMode?: string;
  meta: Record<string, unknown>;
  monitorDay: string;
  loading: boolean;
  monitorUrl: string;
  docsUrl: string;
  canVisitMonitor: boolean;
  canVisitDocs: boolean;
}

defineProps<Props>();

const emit = defineEmits<{
  'update:monitorDay': [value: string];
  refresh: [];
  openTraces: [];
  navigate: [path: string];
  downloadHistory: [kind: 'csv' | 'json'];
}>();
</script>

<template>
  <div class="zan-page-heading dash-hero">
    <div class="dash-hero-left">
      <div class="dash-hero-icon">
        <SvgIcon
          :icon="
            mode === 'monitor'
              ? 'mdi:monitor-dashboard'
              : mode === 'history'
                ? 'mdi:chart-timeline-variant'
                : 'mdi:view-dashboard-outline'
          "
          class="text-22px"
        />
      </div>
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="dash-hero-title">
            {{ mode === 'overview' ? `${greetingText}，${currentUserName}` : title }}
          </h2>
          <span
            v-if="mode === 'monitor' || (mode === 'overview' && showServerMetrics)"
            class="live-pill"
            :class="{ active: sseConnected }"
          >
            <span class="live-dot" />
            {{ sseConnected ? 'SSE 实时推送中' : '静态快照' }}
          </span>
          <NTag
            v-if="mode === 'overview' && scopeLabel"
            size="small"
            :type="scopeMode === 'all' ? 'success' : scopeMode === 'dept' ? 'info' : 'warning'"
            :bordered="false"
            round
          >
            数据视角：{{ scopeLabel }}
          </NTag>
          <NTag v-if="mode === 'monitor' && meta.workers" size="small" :bordered="false" round>
            Worker {{ meta.worker }} · 共 {{ meta.workers }} · PID {{ meta.pid }}
          </NTag>
        </div>
        <p class="dash-hero-sub">
          {{ subtitle || (mode === 'overview' ? title : '系统运行态势与请求分析') }}
        </p>
      </div>
    </div>

    <NSpace align="center" :size="8">
      <template v-if="mode === 'monitor'">
        <NInput
          :value="monitorDay"
          size="small"
          placeholder="YYYY-MM-DD"
          style="width: 136px"
          @update:value="val => emit('update:monitorDay', val)"
        />
        <NButton size="small" type="primary" secondary :loading="loading" @click="emit('refresh')">
          <template #icon><SvgIcon icon="mdi:refresh" /></template>
          查询 / 刷新
        </NButton>
        <NButton size="small" type="info" secondary @click="emit('openTraces')">
          <template #icon><SvgIcon icon="mdi:timeline-text-outline" /></template>
          请求追踪
        </NButton>
      </template>
      <template v-else-if="mode === 'overview'">
        <NButton v-if="canVisitMonitor" size="small" secondary @click="emit('navigate', monitorUrl)">
          <template #icon><SvgIcon icon="mdi:pulse" /></template>
          实时监控
        </NButton>
        <NButton v-if="canVisitDocs" size="small" secondary @click="emit('navigate', docsUrl)">
          <template #icon><SvgIcon icon="mdi:api" /></template>
          接口文档
        </NButton>
        <NButton size="small" type="primary" :loading="loading" @click="emit('refresh')">
          <template #icon><SvgIcon icon="mdi:refresh" /></template>
          刷新数据
        </NButton>
      </template>
      <template v-else>
        <NButton size="small" secondary @click="emit('downloadHistory', 'csv')">导出 CSV</NButton>
        <NButton size="small" secondary @click="emit('downloadHistory', 'json')">导出 JSON</NButton>
      </template>
    </NSpace>
  </div>
</template>

<style scoped>
.dash-hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.dash-hero-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.dash-hero-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: var(--zan-radius);
  color: var(--zan-accent);
  background: var(--zan-active);
}
.live-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: rgba(148, 163, 184, 0.16);
  color: #64748b;
}
.live-pill.active {
  background: rgba(16, 185, 129, 0.14);
  color: #059669;
}
.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: currentColor;
}
.live-pill.active .live-dot {
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.25);
  animation: pulse-dot 2s infinite;
}
@keyframes pulse-dot {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.65;
    transform: scale(0.88);
  }
}
</style>

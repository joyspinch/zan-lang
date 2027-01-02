<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import { NAlert, NButton, NSpin, NTag } from 'naive-ui';
import BiPanelsGrid from '../bi-dashboard/BiPanelsGrid.vue';
import BiTablesSection from '../bi-dashboard/BiTablesSection.vue';
import { useBiDashboard, type BiDashboardProps } from '../bi-dashboard/useBiDashboard';
import { getButtonType } from '../table-core/column-helpers';
import {
  filterControlValue,
  getFilterPlaceholder,
  getFormComponent
} from '../composables/useZanFilterBar';
import DashboardMetrics from '../dashboard/DashboardMetrics.vue';

const HeaderChartStrip = defineAsyncComponent(() => import('../panels/HeaderChartStrip.vue'));

const props = defineProps<BiDashboardProps>();

const {
  authorizedPaths,
  loading,
  loadError,
  filterParams,
  title,
  subtitle,
  dataUrl,
  filterItems,
  getComponentProps,
  topActions,
  alerts,
  summaryCards,
  charts,
  panels,
  tables,
  updatedAtText,
  fetchData,
  loadReport,
  submitFilter,
  handleFilterChange,
  navigateToRoute,
  openBiAction
} = useBiDashboard(props);
</script>

<template>
  <div class="bi-dashboard-page h-full overflow-auto">
    <div class="zan-page-heading flex flex-wrap items-center justify-between gap-10px mb-4">
      <div>
        <div class="flex flex-wrap items-center gap-8px">
          <h2>{{ title }}</h2>
          <NTag v-if="updatedAtText" size="tiny" :bordered="false" type="info">更新于 {{ updatedAtText }}</NTag>
        </div>
        <p v-if="subtitle">{{ subtitle }}</p>
      </div>

      <div class="flex flex-wrap items-center gap-8px">
        <template v-for="(item, idx) in filterItems" :key="item.Field || item.field || idx">
          <component
            :is="getFormComponent(item.Type || item.type || 'input')"
            :value="filterControlValue(item, filterParams)"
            v-bind="getComponentProps(item)"
            size="small"
            :placeholder="getFilterPlaceholder(item)"
            style="width: 148px; max-width: 100%"
            @update:value="handleFilterChange(item, $event)"
            @keydown.enter="submitFilter"
          />
        </template>

        <NButton
          v-for="(act, idx) in topActions"
          :key="`act_${idx}`"
          size="small"
          :type="getButtonType(act.Type || act.type)"
          @click="openBiAction(act)"
        >
          {{ act.Name || act.label }}
        </NButton>

        <NButton v-if="dataUrl" type="primary" size="small" :loading="loading" @click="fetchData">
          <template #icon>
            <icon-lucide-search v-if="filterItems.length" />
            <icon-lucide-refresh-cw v-else />
          </template>
          {{ filterItems.length ? '查询' : '刷新' }}
        </NButton>
      </div>
    </div>

    <NAlert
      v-for="(al, idx) in alerts"
      :key="`alert_${idx}`"
      class="mb-3"
      :type="al.type || 'info'"
      :title="al.title"
      :show-icon="true"
    >
      <div class="flex flex-wrap items-center justify-between gap-8px">
        <span>{{ al.description || al.message }}</span>
        <NButton v-if="al.route" size="tiny" text type="primary" @click="navigateToRoute(al.route)">
          {{ al.actionText || '立即前往' }} →
        </NButton>
      </div>
    </NAlert>

    <NAlert v-if="loadError" type="warning" class="mb-3" role="alert">
      {{ loadError }}
      <NButton size="small" text type="warning" class="ml-3" :loading="loading" @click="loadReport()">重新加载</NButton>
    </NAlert>

    <NSpin :show="loading">
      <div class="flex flex-col gap-12px">
        <DashboardMetrics :cards="summaryCards" :allowed-paths="authorizedPaths" />
        <HeaderChartStrip v-if="charts.length" :charts="charts" />
        <BiPanelsGrid :panels="panels" @navigate="navigateToRoute" />
        <BiTablesSection :tables="tables" @navigate="navigateToRoute" @row-action="openBiAction" />
      </div>
    </NSpin>
  </div>
</template>

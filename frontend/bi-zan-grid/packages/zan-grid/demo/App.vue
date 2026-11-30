<template>
  <div class="demo-shell">
    <h1>Zan Grid 示例</h1>
    <p>高性能渲染 + 类型化筛选 + 自定义渲染器 + 自定义编辑器</p>
    <p class="demo-scope-note">
      当前开发主线是客户端企业版；100k / 1m 为历史实验 server 入口，仅用于兼容压测和回归，不代表本阶段生产能力。
    </p>

    <div class="demo-toolbar">
      <div class="mode-switch">
        <button type="button" data-testid="mode-3k" :class="{ 'is-active': rowMode === 3000 }" @click="applyRowMode(3000)">3k</button>
        <button type="button" data-testid="mode-30k" :class="{ 'is-active': rowMode === 30000 }" @click="applyRowMode(30000)">30k</button>
        <button type="button" data-testid="mode-100k" :class="{ 'is-active': rowMode === 100000 }" title="实验 server 入口" @click="applyRowMode(100000)">100k 实验</button>
        <button type="button" data-testid="mode-1m" :class="{ 'is-active': rowMode === 1000000 }" title="实验 server 入口" @click="applyRowMode(1000000)">1m 实验</button>
      </div>
      <div class="stress-switch">
        <button type="button" data-testid="stress-profile-mixed" :class="{ 'is-active': stressProfile === 'mixed' }" @click="setStressProfile('mixed')">混合</button>
        <button type="button" data-testid="stress-profile-scroll" :class="{ 'is-active': stressProfile === 'scroll' }" @click="setStressProfile('scroll')">滚动优先</button>
        <button type="button" data-testid="stress-profile-filter-sort" :class="{ 'is-active': stressProfile === 'filterSort' }" @click="setStressProfile('filterSort')">筛选排序</button>
      </div>
      <div class="stress-switch">
        <button type="button" data-testid="pivot-toggle" :class="{ 'is-active': demoPivotFields.length > 0 }" @click="togglePivotMode">
          {{ demoPivotFields.length > 0 ? '关闭透视' : '开启透视' }}
        </button>
        <button
          type="button"
          data-testid="pivot-field-toggle"
          :disabled="demoPivotFields.length === 0"
          @click="togglePivotField"
        >
          {{ demoPivotFields[0] === 'status' ? '透视字段: 状态' : '透视字段: 国家' }}
        </button>
      </div>
      <input v-model="quickFilterText" data-testid="demo-quick-filter" type="text" placeholder="快速筛选（姓名/国家/状态）...">
      <button type="button" data-testid="find-active" @click="findActive">Find: active</button>
      <button type="button" data-testid="demo-save-state" @click="saveGridState">保存状态</button>
      <button type="button" data-testid="demo-restore-state" :disabled="!savedGridState" @click="restoreGridState">恢复状态</button>
      <button type="button" data-testid="demo-clear-state" :disabled="!savedGridState" @click="clearSavedGridState">清空状态</button>
      <button type="button" @click="randomUpdate">随机更新</button>
      <button v-if="rowModelType === 'server'" type="button" data-testid="server-demo-update" title="历史实验 server 入口" @click="updateFirstServerRow">实验改首行</button>
      <button v-if="rowModelType === 'server'" type="button" data-testid="server-demo-add" title="历史实验 server 入口" @click="prependServerRow">实验顶部新增</button>
      <button v-if="rowModelType === 'server'" type="button" data-testid="server-demo-remove" title="历史实验 server 入口" @click="removeFirstServerRow">实验删首行</button>
      <button v-if="rowModelType === 'server'" type="button" data-testid="server-demo-refresh" title="历史实验 server 入口" @click="refreshServerGrid">刷新实验数据</button>
      <button v-if="rowModelType === 'server'" type="button" data-testid="server-demo-reset" title="历史实验 server 入口" @click="resetServerDemoState">重置实验变更</button>
      <button type="button" data-testid="metrics-reset" @click="resetServerQueryMetrics">重置实验指标</button>
      <button type="button" data-testid="metrics-export" @click="exportServerQueryMetrics">导出实验指标</button>
      <button type="button" data-testid="trace-toggle" :class="{ 'is-active': queryTraceEnabled }" @click="toggleQueryTrace">
        {{ queryTraceEnabled ? '追踪开' : '追踪关' }}
      </button>
      <button type="button" @click="triggerBaselineImport">导入基线</button>
      <button type="button" data-testid="baseline-clear" :disabled="!baselineMetrics" @click="clearBaselineMetrics">清除基线</button>
      <select
        v-model="activeBaselineId"
        data-testid="metrics-baseline-select"
        :disabled="baselineMetricsList.length === 0"
      >
        <option value="" disabled>选择基线</option>
        <option v-for="item in baselineMetricsList" :key="item.id" :value="item.id">
          {{ item.label }}
        </option>
      </select>
      <button type="button" data-testid="stress-toggle" :class="{ 'is-active': stressRunning }" @click="toggleStressScenario">
        {{ stressRunning ? '停止压测' : '压测 15 秒' }}
      </button>
      <input
        ref="baselineInputRef"
        data-testid="metrics-baseline-input"
        class="visually-hidden"
        type="file"
        accept="application/json,.json"
        @change="importBaselineMetrics"
      >
    </div>

    <section class="demo-pivot-panel" data-testid="pivot-config-panel">
      <div class="demo-pivot-panel__header">
        <div>
          <strong>透视配置</strong>
          <p>在客户端模式下切换透视开关，并选择一个列字段作为列轴。</p>
        </div>
        <label class="demo-pivot-toggle" :class="{ 'is-disabled': !canUseDemoPivot }">
          <input
            :checked="demoPivotFields.length > 0"
            :disabled="!canUseDemoPivot"
            data-testid="pivot-config-enable"
            type="checkbox"
            @change="setPivotEnabled(($event.target as HTMLInputElement).checked)"
          >
          <span>{{ demoPivotFields.length > 0 ? '透视已开启' : '透视已关闭' }}</span>
        </label>
      </div>

      <div class="demo-pivot-panel__body">
        <div class="demo-pivot-field-group" role="radiogroup" aria-label="透视字段">
          <button
            v-for="option in demoPivotFieldOptions"
            :key="option.field"
            type="button"
            class="demo-pivot-field-chip"
            :class="{
              'is-active': activeDemoPivotField === option.field,
              'is-disabled': !canUseDemoPivot
            }"
            :disabled="!canUseDemoPivot"
            :data-testid="`pivot-config-field-${option.field}`"
            @click="selectPivotField(option.field)"
          >
            <span>{{ option.label }}</span>
            <small>{{ option.description }}</small>
          </button>
        </div>

        <div class="demo-pivot-panel__meta">
          <span data-testid="pivot-config-summary">
            {{ demoPivotSummaryText }}
          </span>
          <span v-if="!canUseDemoPivot" class="demo-pivot-panel__hint">
            当前仅客户端主表支持透视；切到实验 server 入口会自动关闭。
          </span>
        </div>
      </div>
    </section>

    <div class="demo-stats">
      <span data-testid="demo-row-count">行数: {{ rowModelType === 'server' ? serverTotalRows : rows.length }}</span>
      <span v-if="buildingRows">进度: {{ buildProgressText }}</span>
      <span>列数: {{ columns.length }}</span>
      <span>{{ `已选 ${selectedCount}` }}</span>
      <span data-testid="saved-state-status">{{ savedGridState ? '已保存状态' : '未保存状态' }}</span>
      <span v-if="lastBuildMs > 0">构建耗时: {{ lastBuildMs }}ms</span>
      <span v-if="rowModelType === 'server'">
        实验查询均值 {{ serverQueryAvgMs }}ms | P95 {{ serverQueryP95Ms }}ms | P99 {{ serverQueryP99Ms }}ms | 最近{{ serverQueryMetrics.lastMs.toFixed(1) }}ms
      </span>
      <span v-if="rowModelType === 'server'" data-testid="server-mutation-summary">
        实验模拟变更 {{ serverMutationSummary }}
      </span>
      <span v-if="rowModelType === 'server'">
        工作线程请求 {{ serverQueryMetrics.workerRequests }} | 缓存 {{ serverQueryMetrics.workerCacheHits }} | 去重 {{ serverQueryMetrics.dedupedRequests }} | 取消 {{ serverQueryMetrics.canceledRequests }} | 回退 {{ serverQueryMetrics.workerFallbacks }} | 并发 {{ serverQueryInFlight }}
      </span>
      <span v-if="rowModelType === 'server' && serverQueryMetrics.stageCount > 0" data-testid="query-stage-metrics">
        阶段均值: 过滤 {{ serverQueryStageFilterAvgMs }}ms | 排序 {{ serverQueryStageSortAvgMs }}ms | 汇总{{ serverQueryStageSummaryAvgMs }}ms | 切片 {{ serverQueryStageSliceAvgMs }}ms
      </span>
      <span v-if="rowModelType === 'server' && baselineMetrics">
        基线 {{ baselineMetrics.label }} | 均值差
        <strong :class="baselineAvgDeltaClass">{{ baselineAvgDeltaText }}</strong>
        ({{ baselineAvgDeltaPctText }})
        | P95 差值<strong :class="baselineP95DeltaClass">{{ baselineP95DeltaText }}</strong>
        ({{ baselineP95DeltaPctText }})
        | P99 差值<strong :class="baselineP99DeltaClass">{{ baselineP99DeltaText }}</strong>
        ({{ baselineP99DeltaPctText }})
      </span>
      <span v-if="rowModelType === 'server' && baselineImportError" class="baseline-error">基线: {{ baselineImportError }}</span>
      <span v-if="stressRunning">压测({{ stressProfileLabel }}): {{ stressProgressText }}</span>
      <span v-if="buildingRows">重建中...</span>
    </div>

    <div v-if="queryTraceEnabled && rowModelType === 'server'" class="demo-trace" data-testid="query-trace-panel">
      <div class="demo-trace-header">
        <strong>查询追踪（最近{{ queryTraceLogs.length }} 条）</strong>
      </div>
      <div class="demo-trace-list">
        <div v-for="item in queryTraceLogs" :key="item.id" class="demo-trace-item" data-testid="query-trace-item">
          #{{ item.id }} {{ formatTraceSource(item.source) }} {{ item.startRow }}-{{ item.endRow }}
          | 总数 {{ item.totalRows }}
          | {{ item.durationMs.toFixed(1) }}ms
          | 缓存 {{ item.fromCache ? '是' : '否' }}
          | 快筛 {{ item.quickFilterText || '-' }}
          | 排序 {{ item.sortCount }}
          | 筛选{{ item.filterCount }}
          <template v-if="item.workerStages">
            | 阶段 过滤 {{ item.workerStages.filterMs.toFixed(1) }}
            / 排序 {{ item.workerStages.sortMs.toFixed(1) }}
            / 汇总{{ item.workerStages.summaryMs.toFixed(1) }}
            / 切片 {{ item.workerStages.sliceMs.toFixed(1) }}
          </template>
        </div>
      </div>
    </div>

    <Grid
      ref="gridRef"
      :columns="columns"
      :rows="rows"
      :row-model-type="rowModelType"
      :row-group-fields="demoRowGroupFields"
      :pivot-fields="demoPivotFields"
      :show-row-numbers="true"
      :show-header-filters="showMainGridHeaderFilters"
      :status-bar="true"
      :row-drag="{ enabled: true, showHandle: true }"
      :server-datasource="serverDatasource"
      :server-row-count="rowModelType === 'server' ? serverTotalRows : rows.length"
      :server-block-size="1000"
      :quick-filter-text="quickFilterText"
      :custom-context-menu-items="getRangeChartContextMenuItems"
      :on-custom-context-menu-item-click="handleRangeChartContextMenuClick"
      row-selection="multiple"
      height="560px"
      @selection-change="onSelectionChange"
      @range-selection-change="onRangeSelectionChange"
    />

    <div class="demo-feature-grid">
      <section v-if="showHeaderFilterCompactFixture" class="demo-feature-card" data-testid="header-filter-compact-demo">
        <div class="demo-feature-header">
          <div>
            <h2>窄列表头筛选回归</h2>
            <p>仅用于验证表头筛选行在窄列下的控件尺寸、换行与遮挡，不参与业务演示。</p>
          </div>
        </div>
        <Grid
          :columns="headerFilterCompactColumns"
          :rows="headerFilterCompactRows"
          :show-row-numbers="false"
          :show-header-filters="true"
          :toolbar="false"
          :side-bar="false"
          :status-bar="false"
          :row-drag="false"
          height="220px"
        />
      </section>

      <section v-if="showConditionalFormatRegressionFixture" class="demo-feature-card" data-testid="conditional-format-demo">
        <div class="demo-feature-header">
          <div>
            <h2>条件格式回归数据</h2>
            <p>条件格式入口在主表表头右键菜单；本区块只用于渲染回归验证，默认不展示。</p>
          </div>
        </div>
        <div class="demo-feature-toolbar demo-feature-toolbar--stacked">
          <span class="demo-feature-tag">主表右键“分数 / Total”等数值列表头，可启用数据条、色阶、图标集或清除格式</span>
          <span class="demo-feature-tag">数据条（占总量）按当前列总和绘制</span>
          <span class="demo-feature-tag">数据条（对最大值）按当前列最大值绘制</span>
          <span class="demo-feature-tag">规则数组按类型取最后一个规则，背景、数据条、图标可同时叠加</span>
          <span class="demo-feature-tag">纯正列保持原行为，纯负列从右向左，正负混合列使用中轴</span>
          <span class="demo-feature-tag">色阶用于毛利率</span>
          <span class="demo-feature-tag">图标集用于服务评分</span>
        </div>
        <Grid
          :columns="conditionalFormatDemoColumns"
          :rows="conditionalFormatDemoRows"
          :show-row-numbers="true"
          :toolbar="false"
          :side-bar="false"
          :status-bar="false"
          :row-drag="false"
          height="280px"
        />
      </section>

      <section class="demo-feature-card" data-testid="tree-data-demo">
        <div class="demo-feature-header">
          <div>
            <h2>Tree Data 客户端示例</h2>
            <p>显式树节点入口，支持筛选保留祖先链、状态保存恢复与 API 展开控制。</p>
          </div>
          <div class="demo-feature-actions">
            <button type="button" data-testid="tree-demo-toggle-panel" @click="treeDemoOpen = !treeDemoOpen">
              {{ treeDemoOpen ? '收起示例' : '打开示例' }}
            </button>
            <button type="button" data-testid="tree-demo-expand-all" @click="expandAllTreeDemoRows">全部展开</button>
            <button type="button" data-testid="tree-demo-collapse-all" @click="collapseAllTreeDemoRows">全部收起</button>
            <button type="button" data-testid="tree-demo-restore-state" :disabled="!savedTreeDemoState" @click="restoreTreeDemoState">恢复状态</button>
          </div>
        </div>
        <div v-if="treeDemoOpen" class="demo-feature-toolbar">
          <input
            v-model="treeDemoQuickFilterText"
            data-testid="tree-demo-quick-filter"
            type="text"
            placeholder="筛选节点名称或负责人..."
          >
          <span data-testid="tree-demo-summary">可见 {{ treeDemoVisibleRows.length }} 行 / 根节点 {{ treeDemoRows.length }} 个</span>
        </div>
        <Grid
          v-if="treeDemoOpen"
          ref="treeDemoGridRef"
          :columns="treeDemoColumns"
          :rows="treeDemoRows"
          :quick-filter-text="treeDemoQuickFilterText"
          :tree-data="true"
          tree-children-field="children"
          :show-row-numbers="true"
          :toolbar="false"
          :side-bar="false"
          :status-bar="false"
          :row-drag="false"
          row-selection="multiple"
          height="320px"
          @selection-change="handleTreeDemoSelectionChange"
        />
      </section>

      <section class="demo-feature-card" data-testid="master-detail-demo">
        <div class="demo-feature-header">
          <div>
            <h2>Master Detail 客户端示例</h2>
            <p>显式明细入口，展示订单摘要与明细区域，支持状态保存恢复。</p>
          </div>
          <div class="demo-feature-actions">
            <button type="button" data-testid="detail-demo-toggle-panel" @click="detailDemoOpen = !detailDemoOpen">
              {{ detailDemoOpen ? '收起示例' : '打开示例' }}
            </button>
            <button type="button" data-testid="detail-demo-expand-first" @click="expandFirstDetailDemoRow">展开首行</button>
            <button type="button" data-testid="detail-demo-collapse-all" @click="collapseAllDetailDemoRows">全部收起</button>
            <button type="button" data-testid="detail-demo-restore-state" :disabled="!savedDetailDemoState" @click="restoreDetailDemoState">恢复状态</button>
          </div>
        </div>
        <div v-if="detailDemoOpen" class="demo-feature-toolbar">
          <span data-testid="detail-demo-summary">订单 {{ detailDemoRows.length }} 条，默认仅客户端使用，开启后关闭虚拟滚动。</span>
        </div>
        <Grid
          v-if="detailDemoOpen"
          ref="detailDemoGridRef"
          :columns="detailDemoColumns"
          :rows="detailDemoRows"
          :master-detail="true"
          :detail-columns="detailDemoDetailColumns"
          :detail-row-height="136"
          :show-row-numbers="true"
          :toolbar="false"
          :side-bar="false"
          :status-bar="false"
          :row-drag="false"
          row-selection="single"
          height="320px"
        />
      </section>
    </div>

    <ZanLayer
      v-model="rangeChartOpen"
      type="page"
      title="范围图表"
      :anim="5"
      :move="true"
      :resize="false"
      :maxmin="false"
      :shade="false"
      :shade-close="false"
      close-btn="1"
      offset="auto"
      :area="rangeChartLayerArea"
      :shade-style="{ backdropFilter: 'blur(2px)' }"
      shade-opacity="0.16"
      layer-classes="zan-grid-demo-range-chart-layer"
      content-class="zan-grid-demo-range-chart-content"
      @opened="handleRangeChartLayerOpened"
    >
      <div
        class="demo-range-chart-panel"
        data-testid="range-chart-layer"
      >
        <p class="demo-range-chart-panel-status" data-testid="range-chart-status">{{ rangeChartStatusText }}</p>
        <div class="demo-range-chart-panel-toolbar">
          <button
            type="button"
            data-testid="range-chart-type-bar"
            :class="{ 'is-active': rangeChartType === 'bar' }"
            @click="setRangeChartType('bar')"
          >
            柱状
          </button>
          <button
            type="button"
            data-testid="range-chart-type-line"
            :class="{ 'is-active': rangeChartType === 'line' }"
            @click="setRangeChartType('line')"
          >
            折线
          </button>
          <button
            type="button"
            data-testid="range-chart-type-area"
            :class="{ 'is-active': rangeChartType === 'area' }"
            @click="setRangeChartType('area')"
          >
            面积
          </button>
          <button
            type="button"
            data-testid="range-chart-type-combo"
            :class="{ 'is-active': rangeChartType === 'combo' }"
            @click="setRangeChartType('combo')"
          >
            组合
          </button>
        </div>
        <div
          v-if="displayedRangeChartCandidate"
          ref="rangeChartContainerRef"
          class="demo-chart-canvas"
          data-testid="range-chart-container"
        />
      </div>
    </ZanLayer>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import Grid from '../src/components/Grid.vue'
import ZanLayer from '../../zan-layer/src/component/ZanLayer.vue'
import { buildGridPivotChartCandidate, createGridRangeChart } from 'zan-grid-charts'
import type { GridRangeChartHandle } from 'zan-grid-charts'
import type {
  AggFunc,
  ColumnDef,
  FilterModelItem,
  GridApi,
  GridContextMenuContext,
  GridCustomContextMenuItem,
  GridPivotChartData,
  GridState,
  GridSelectedRangeData,
  ServerSideDatasource,
  SortModelItem
} from '../src/types'
import { matchesFilterItemValue } from '../src/utils/filter'
import StatusRenderer from './components/StatusRenderer.vue'
import StatusEditor from './components/StatusEditor.vue'

const countries = ['CN', 'US', 'DE', 'JP', 'UK', 'FR', 'IN']
const statuses = ['启用', '暂停', '禁用']
const rowMode = ref<3000 | 30000 | 100000 | 1000000>(3000)
const EXTRA_COLUMNS_FOR_1M = 8
const activeFixture = typeof window === 'undefined'
  ? ''
  : new URLSearchParams(window.location.search).get('fixture') || ''
const showConditionalFormatRegressionFixture = activeFixture === 'conditional-format'
const showMainGridHeaderFilters = activeFixture !== 'hide-header-filters'
const showHeaderFilterCompactFixture = activeFixture === 'header-filter-compact'

const allExtraColumns: ColumnDef[] = Array.from({ length: 32 }).map((_, index) => {
  return {
    field: `metric_${index + 1}`,
    header: `M${index + 1}`,
    width: 108,
    sortable: true,
    filterable: true,
    editable: true,
    type: 'number',
    valueParser: (value) => {
      const numeric = Number(value)
      return Number.isFinite(numeric) ? numeric : 0
    }
  }
})

const buildTrendValues = (index: number) => {
  return Array.from({ length: 8 }).map((_, offset) => {
    const wave = Math.sin((index + offset) / 3) * 12
    return Math.round(((index + 1) * (offset + 2)) % 80 + wave)
  })
}

const baseColumns: ColumnDef[] = [
  { field: 'id', header: 'ID', width: 80, sortable: true, filterable: true, type: 'number', pinned: 'left' },
  { field: 'name', header: '姓名', width: 180, sortable: true, filterable: true, editable: true, pinned: 'left' },
  { field: 'country', header: '国家', width: 130, sortable: true, filterable: true, editable: true },
  { field: 'createdAt', header: '创建时间', width: 140, sortable: true, filterable: true, type: 'date' },
  {
    field: 'status',
    header: '状态',
    width: 130,
    sortable: true,
    filterable: true,
    editable: true,
    cellRenderer: StatusRenderer,
    cellEditor: StatusEditor,
    cellEditorProps: {
      options: statuses
    }
  },
  {
    field: 'score',
    header: '分数',
    width: 120,
    sortable: true,
    filterable: true,
    editable: true,
    type: 'number',
    valueParser: (value) => {
      const numeric = Number(value)
      return Number.isFinite(numeric) ? numeric : 0
    }
  },
  { field: 'total', header: 'Total', width: 120, sortable: true, filterable: false },
  {
    field: 'trend',
    header: '趋势',
    width: 150,
    sortable: false,
    filterable: false,
    sparkline: {
      type: 'area',
      width: 92,
      height: 24,
      showLastValue: true
    }
  }
]

const getExtraColumnsForSize = (size: number): ColumnDef[] => {
  if (size >= 1000000) {
    return allExtraColumns.slice(0, EXTRA_COLUMNS_FOR_1M)
  }
  return allExtraColumns
}

const columns = computed<ColumnDef[]>(() => {
  const valueAggColumns = new Map<string, AggFunc>([
    ['score', 'sum'],
    ['total', 'avg']
  ])
  const sourceColumns = [...baseColumns, ...getExtraColumnsForSize(rowMode.value)]
  if (demoPivotFields.value.length === 0) {
    return sourceColumns
  }
  return sourceColumns.map((column) => {
    const aggFunc = valueAggColumns.get(column.field)
    return aggFunc
      ? {
        ...column,
        aggFunc
      }
      : column
  })
})

const treeDemoColumns: ColumnDef[] = [
  { field: 'name', header: '节点名称', width: 220, pinned: 'left', sortable: true, filterable: true },
  { field: 'owner', header: '负责人', width: 120, sortable: true, filterable: true },
  { field: 'status', header: '状态', width: 100, sortable: true, filterable: true },
  { field: 'budget', header: '预算', width: 100, sortable: true, filterable: true, type: 'number' }
]

const treeDemoRows = ref([
  {
    id: 'dept-tech',
    name: '技术中心',
    owner: '王磊',
    status: '推进中',
    budget: 320,
    children: [
      {
        id: 'dept-tech-grid',
        name: 'Grid 产品线',
        owner: '刘晨',
        status: '推进中',
        budget: 180,
        children: [
          { id: 'task-tree', name: 'Tree Data 正式化', owner: '陈遥', status: '已排期', budget: 60 },
          { id: 'task-detail', name: 'Master Detail 正式化', owner: '陈遥', status: '开发中', budget: 70 }
        ]
      },
      {
        id: 'dept-tech-chart',
        name: '图表能力',
        owner: '宋佳',
        status: '稳定',
        budget: 140
      }
    ]
  },
  {
    id: 'dept-op',
    name: '运营中心',
    owner: '林安',
    status: '稳定',
    budget: 210,
    children: [
      { id: 'task-release', name: '版本发布节奏', owner: '周婷', status: '稳定', budget: 40 },
      { id: 'task-training', name: '客户培训资料', owner: '赵鸣', status: '待确认', budget: 25 }
    ]
  }
])

const detailDemoColumns: ColumnDef[] = [
  { field: 'orderNo', header: '订单号', width: 140, pinned: 'left', sortable: true, filterable: true },
  { field: 'customer', header: '客户', width: 160, sortable: true, filterable: true },
  { field: 'status', header: '状态', width: 110, sortable: true, filterable: true },
  { field: 'amount', header: '金额', width: 100, sortable: true, filterable: true, type: 'number' }
]

const detailDemoDetailColumns = [
  { field: 'contact', header: '联系人', width: 120 },
  { field: 'phone', header: '电话', width: 140 },
  { field: 'address', header: '收货地址', width: 260 },
  { field: 'remark', header: '备注', width: 220 }
]

const detailDemoRows = ref([
  {
    id: 'ord-1001',
    orderNo: 'SO-1001',
    customer: '北区渠道',
    status: '待发货',
    amount: 12800,
    detail: {
      contact: '李航',
      phone: '13800001111',
      address: '上海市浦东新区张江路 88 号',
      remark: '需在本周内完成首批发货'
    }
  },
  {
    id: 'ord-1002',
    orderNo: 'SO-1002',
    customer: '华南直营',
    status: '已签收',
    amount: 8600,
    detail: {
      contact: '吴越',
      phone: '13900002222',
      address: '广州市天河区体育东路 36 号',
      remark: '客户要求附带安装培训说明'
    }
  },
  {
    id: 'ord-1003',
    orderNo: 'SO-1003',
    customer: '测试实验室',
    status: '待确认',
    amount: 4200,
    detail: {
      contact: '高宁',
      phone: '13700003333',
      address: '杭州市余杭区创新大道 15 号',
      remark: '等待采购回签后继续排产'
    }
  }
])

const conditionalFormatDemoColumns: ColumnDef[] = [
  {
    field: 'region',
    header: '区域',
    width: 140,
    pinned: 'left'
  },
  {
    field: 'salesOfTotal',
    header: '成交额（占总量）',
    width: 150,
    type: 'number',
    sortable: true,
    conditionalFormat: {
      type: 'dataBar',
      mode: 'percentOfTotal',
      color: '#60a5fa'
    }
  },
  {
    field: 'salesOfMax',
    header: '成交额（对最大值）',
    width: 160,
    type: 'number',
    sortable: true,
    conditionalFormat: {
      type: 'dataBar',
      mode: 'percentOfMax',
      color: '#2563eb'
    }
  },
  {
    field: 'deltaPositiveOnly',
    header: '净变化（纯正）',
    width: 130,
    type: 'number',
    sortable: true,
    conditionalFormat: {
      type: 'dataBar',
      mode: 'percentOfMax',
      color: '#0f766e'
    }
  },
  {
    field: 'deltaNegativeOnly',
    header: '净变化（纯负）',
    width: 130,
    type: 'number',
    sortable: true,
    conditionalFormat: {
      type: 'dataBar',
      mode: 'percentOfMax',
      color: '#93c5fd',
      negativeColor: '#dc2626'
    }
  },
  {
    field: 'deltaMixed',
    header: '净变化（正负混合）',
    width: 150,
    type: 'number',
    sortable: true,
    conditionalFormat: {
      type: 'dataBar',
      mode: 'percentOfMax',
      color: '#2563eb',
      negativeColor: '#dc2626'
    }
  },
  {
    field: 'ruleArrayValue',
    header: '规则数组',
    width: 140,
    type: 'number',
    sortable: true,
    conditionalFormat: [
      {
        type: 'dataBar',
        mode: 'percentOfMax',
        color: '#7c3aed',
        negativeColor: '#dc2626'
      },
      {
        type: 'colorScale',
        minColor: '#fee2e2',
        midColor: '#e9d5ff',
        maxColor: '#dcfce7'
      },
      {
        type: 'iconSet',
        variant: 'signalBars',
        lowThreshold: 0.34,
        highThreshold: 0.67
      }
    ]
  },
  {
    field: 'profitMargin',
    header: '毛利率',
    width: 120,
    type: 'number',
    sortable: true,
    conditionalFormat: {
      type: 'colorScale',
      minColor: '#fee2e2',
      midColor: '#fef3c7',
      maxColor: '#dcfce7'
    }
  },
  {
    field: 'serviceScore',
    header: '服务评分',
    width: 120,
    type: 'number',
    sortable: true,
    conditionalFormat: {
      type: 'iconSet',
      variant: 'arrows',
      lowThreshold: 0.34,
      highThreshold: 0.67
    }
  }
]

const conditionalFormatDemoRows = ref([
  {
    id: 'region-east',
    region: '华东大区',
    salesOfTotal: 120,
    salesOfMax: 120,
    deltaPositiveOnly: 40,
    deltaNegativeOnly: -20,
    deltaMixed: -60,
    ruleArrayValue: -30,
    profitMargin: 18,
    serviceScore: 45
  },
  {
    id: 'region-south',
    region: '华南大区',
    salesOfTotal: 200,
    salesOfMax: 200,
    deltaPositiveOnly: 100,
    deltaNegativeOnly: -100,
    deltaMixed: 90,
    ruleArrayValue: 90,
    profitMargin: 42,
    serviceScore: 88
  },
  {
    id: 'region-north',
    region: '华北大区',
    salesOfTotal: 80,
    salesOfMax: 80,
    deltaPositiveOnly: 70,
    deltaNegativeOnly: -55,
    deltaMixed: 0,
    ruleArrayValue: 45,
    profitMargin: 8,
    serviceScore: 20
  }
])

const headerFilterCompactColumns: ColumnDef[] = [
  { field: 'id', header: 'ID', width: 76, sortable: true, filterable: true, type: 'number' },
  { field: 'createdAt', header: '创建时间', width: 118, sortable: true, filterable: true, type: 'date' },
  { field: 'score', header: '分数', width: 112, sortable: true, filterable: true, type: 'number' },
  { field: 'country', header: '国家', width: 96, sortable: true, filterable: true }
]

const headerFilterCompactRows = ref([
  { id: 1, createdAt: '2026-01-01', score: 12, country: 'CN' },
  { id: 2, createdAt: '2026-01-02', score: 28, country: 'US' },
  { id: 3, createdAt: '2026-01-03', score: 53, country: 'JP' }
])

const createRow = (index: number, metricColumns: ColumnDef[]) => {
  const score = (index % 100) + 1
  const date = new Date(2026, 0, (index % 28) + 1)
  const row: Record<string, any> = {
    id: index + 1,
    name: `用户 ${index + 1}`,
    country: countries[index % countries.length],
    createdAt: date.toISOString().slice(0, 10),
    status: statuses[index % statuses.length],
    score,
    total: score + 10,
    trend: buildTrendValues(index)
  }

  metricColumns.forEach((column, extraIndex) => {
    row[column.field] = ((index + 1) * (extraIndex + 3)) % 997
  })

  return row
}

const createServerDemoInsertedRow = (rowId: number, metricColumns: ColumnDef[]) => {
  const seedIndex = Math.max(0, rowId - 1)
  const baseRow = createRow(seedIndex, metricColumns)
  const score = 500 + (rowId % 100)
  return {
    ...baseRow,
    id: rowId,
    name: `服务端新增 ${rowId}`,
    country: 'CA',
    status: '启用',
    score,
    total: score + 10
  }
}

const buildRows = (count: number, metricColumns: ColumnDef[]) => {
  const nextRows: any[] = []
  for (let index = 0; index < count; index += 1) {
    nextRows.push(createRow(index, metricColumns))
  }
  return nextRows
}

const chunkBuildRows = async (
  count: number,
  metricColumns: ColumnDef[],
  onProgress: (built: number, total: number) => void
): Promise<any[]> => {
  const nextRows: any[] = new Array(count)
  const chunkSize = count >= 1000000 ? 5000 : count >= 100000 ? 10000 : 4000

  for (let start = 0; start < count; start += chunkSize) {
    const end = Math.min(count, start + chunkSize)
    for (let index = start; index < end; index += 1) {
      nextRows[index] = createRow(index, metricColumns)
    }
    onProgress(end, count)
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }

  return nextRows
}

const rows = ref(buildRows(rowMode.value, getExtraColumnsForSize(rowMode.value)))

const quickFilterText = ref('')
const selectedCount = ref(0)
const buildingRows = ref(false)
const lastBuildMs = ref(0)
const buildProgressCurrent = ref<number>(0)
const buildProgressTotal = ref<number>(rowMode.value)
const defaultClientGroupFields = ref<string[]>(['country'])
const demoPivotFields = ref<string[]>([])
const lastClientPivotField = ref<'status' | 'country'>('status')
const demoRowGroupFields = computed(() => {
  return rowModelType.value === 'client' ? defaultClientGroupFields.value : []
})
const canUseDemoPivot = computed(() => rowModelType.value === 'client')
const demoPivotFieldOptions = [
  { field: 'status', label: '状态', description: '按启用、暂停、禁用拆列' },
  { field: 'country', label: '国家', description: '按国家拆列观察区域分布' }
] as const
const activeDemoPivotField = computed<'status' | 'country'>(() => {
  const currentField = demoPivotFields.value[0]
  if (currentField === 'country') {
    return 'country'
  }
  if (currentField === 'status') {
    return 'status'
  }
  return lastClientPivotField.value
})
const demoPivotSummaryText = computed(() => {
  if (!canUseDemoPivot.value) {
    return '实验 server 入口下透视配置只读，切回客户端后可继续配置。'
  }
  if (demoPivotFields.value.length === 0) {
    return `当前未开启透视，默认字段为 ${activeDemoPivotField.value === 'status' ? '状态' : '国家'}。`
  }
  return `当前按 ${activeDemoPivotField.value === 'status' ? '状态' : '国家'} 透视，Grid 已进入真实透视模式。`
})
const serverBaseRowCount = ref(1000000)
const serverTotalRows = ref(1000000)

const createDemoServerMutationState = (baseSize: number): DemoServerMutationState => ({
  baseSize,
  nextAddedRowId: baseSize + 1,
  prependedRows: [],
  appendedRows: [],
  overrides: new Map(),
  removedBaseRowIds: new Set()
})

const serverMutationState = ref<DemoServerMutationState>(createDemoServerMutationState(serverBaseRowCount.value))

const syncServerTotalRowsFromState = (state: DemoServerMutationState) => {
  serverTotalRows.value = Math.max(
    0,
    state.baseSize - state.removedBaseRowIds.size + state.prependedRows.length + state.appendedRows.length
  )
}

const resetMutableServerDataset = (baseSize: number) => {
  serverBaseRowCount.value = baseSize
  const nextState = createDemoServerMutationState(baseSize)
  serverMutationState.value = nextState
  syncServerTotalRowsFromState(nextState)
}

const hasServerDatasetMutations = (state: DemoServerMutationState) => {
  return state.prependedRows.length > 0
    || state.appendedRows.length > 0
    || state.overrides.size > 0
    || state.removedBaseRowIds.size > 0
}

const serverMutationSummary = computed(() => {
  const state = serverMutationState.value
  return `新增 ${state.prependedRows.length + state.appendedRows.length} / 删除 ${state.removedBaseRowIds.size} / 更新 ${state.overrides.size}`
})

interface RangeChartCandidate {
  columns: Array<{ field: string; header?: string }>
  rows: Array<Record<string, any>>
  categoryField: string
  valueFields: string[]
}

type ChartSource = 'range' | 'pivot'

const gridRef = ref<GridApi | null>(null)
const treeDemoGridRef = ref<GridApi | null>(null)
const detailDemoGridRef = ref<GridApi | null>(null)
const savedGridState = ref<GridState | null>(null)
const savedTreeDemoState = ref<GridState | null>(null)
const savedDetailDemoState = ref<GridState | null>(null)
const rangeChartContainerRef = ref<HTMLElement | null>(null)
const rangeChartCandidate = ref<RangeChartCandidate | null>(null)
const displayedRangeChartCandidate = ref<RangeChartCandidate | null>(null)
const rangeChartSelectionState = ref<'empty' | 'invalid' | 'ready'>('empty')
const rangeChartType = ref<'bar' | 'line' | 'area' | 'combo'>('bar')
const rangeChartOpen = ref(false)
const chartSource = ref<ChartSource>('range')
const rangeChartLayerArea: [string, string] = ['min(520px, calc(100vw - 32px))', '280px']
const pointerPressed = ref(false)
const treeDemoQuickFilterText = ref('')
const treeDemoVisibleRows = ref<any[]>([])
const treeDemoOpen = ref(false)
const detailDemoOpen = ref(false)
const treeDemoManualExpandedIds = ref<Array<string | number>>([])
const detailDemoManualExpandedIds = ref<Array<string | number>>([])
let rangeChartHandle: GridRangeChartHandle | null = null
let buildVersion = 0
const rangeChartToolbarState = ref({
  resetZoomCount: 0,
  downloadCount: 0,
  lastDownloadFilename: '',
  lastDownloadType: '' as '' | 'image/png' | 'image/svg+xml'
})

const setRangeChartLayerPointerPassthrough = (enabled: boolean) => {
  if (typeof document === 'undefined') {
    return
  }

  const layer = document.querySelector('.zan-grid-demo-range-chart-layer')
  if (!(layer instanceof HTMLElement)) {
    return
  }

  if (enabled) {
    layer.classList.add('zan-grid-demo-range-chart-layer--drag-through')
    return
  }

  layer.classList.remove('zan-grid-demo-range-chart-layer--drag-through')
}

if (typeof window !== 'undefined') {
  ;(window as any).__zanGridApiRef = gridRef
}

const rowModelType = computed<'client' | 'server'>(() => {
  return rowMode.value >= 100000 ? 'server' : 'client'
})

function saveTreeDemoState() {
  const state = treeDemoGridRef.value?.getState?.()
  if (!state) {
    savedTreeDemoState.value = null
    return
  }

  const nextState = cloneGridState(state)
  const nextExpandedIds = treeDemoQuickFilterText.value
    ? (treeDemoManualExpandedIds.value.length > 0
        ? [...treeDemoManualExpandedIds.value]
        : [...(state.expandedTreeRowIds || [])])
    : [...(state.expandedTreeRowIds || [])]

  treeDemoManualExpandedIds.value = [...nextExpandedIds]
  nextState.expandedTreeRowIds = nextExpandedIds

  savedTreeDemoState.value = nextState
}

function saveDetailDemoState() {
  const state = detailDemoGridRef.value?.getState?.()
  if (!state) {
    savedDetailDemoState.value = null
    return
  }

  const nextState = cloneGridState(state)
  const nextExpandedIds = [...(state.expandedDetailRowIds || [])]

  detailDemoManualExpandedIds.value = [...nextExpandedIds]
  nextState.expandedDetailRowIds = nextExpandedIds
  savedDetailDemoState.value = nextState
}

const saveTreeDemoStateAfterFlush = async () => {
  await nextTick()
  saveTreeDemoState()
}

const saveDetailDemoStateAfterFlush = async () => {
  await nextTick()
  saveDetailDemoState()
}

interface ServerQueryWorkerRequest {
  token: number
  queryKey: string
  size: number
  startRow: number
  endRow: number
  sortModel: SortModelItem[]
  filterModel: FilterModelItem[]
  quickFilterText: string
  fields: string[]
  includeSummary?: boolean
  summaryFields?: Array<{ field: string; aggFunc: AggFunc }>
}

interface ServerQueryRequestInput extends Omit<ServerQueryWorkerRequest, 'token'> {
  dedupeKey?: string
}

type ServerQueryWorkerMessage =
  | ({ kind: 'query' } & ServerQueryWorkerRequest)
  | { kind: 'cancel'; uptoToken: number }

interface ServerQueryWorkerResponse {
  token: number
  pageIndices: number[]
  totalRows: number
  summary?: Record<string, string | number | null>
  summaryScope?: 'full' | 'loaded'
  fromCache?: boolean
  timings?: {
    filterMs: number
    sortMs: number
    summaryMs: number
    sliceMs: number
    totalMs: number
  }
  error?: string
}

interface ServerQueryResult {
  indices: number[]
  totalRows: number
  summary?: Record<string, string | number | null>
  summaryScope?: 'full' | 'loaded'
  fromCache: boolean
  timings?: {
    filterMs: number
    sortMs: number
    summaryMs: number
    sliceMs: number
    totalMs: number
  }
}

interface QueryTraceLogItem {
  id: number
  source: 'worker' | 'fallback' | 'simple'
  startRow: number
  endRow: number
  totalRows: number
  durationMs: number
  fromCache: boolean
  quickFilterText: string
  sortCount: number
  filterCount: number
  workerStages?: {
    filterMs: number
    sortMs: number
    summaryMs: number
    sliceMs: number
    totalMs: number
  }
}

interface DemoServerMutationState {
  baseSize: number
  nextAddedRowId: number
  prependedRows: any[]
  appendedRows: any[]
  overrides: Map<number, Record<string, any>>
  removedBaseRowIds: Set<number>
}

let serverQueryWorker: Worker | null = null
let serverQueryWorkerToken = 0
let lastServerQuerySignature = ''
const pendingServerQueryRequests = new Map<
  number,
  {
    resolve: (value: ServerQueryResult) => void
    reject: (reason?: unknown) => void
  }
>()
const inFlightServerQueryByKey = new Map<string, Promise<ServerQueryResult>>()

const serverQueryMetrics = ref({
  workerRequests: 0,
  workerCacheHits: 0,
  dedupedRequests: 0,
  canceledRequests: 0,
  workerFallbacks: 0,
  totalMs: 0,
  queryCount: 0,
  lastMs: 0,
  stageFilterMs: 0,
  stageSortMs: 0,
  stageSummaryMs: 0,
  stageSliceMs: 0,
  stageCount: 0
})
const serverMutationMetrics = ref({
  getRowsCalls: 0,
  updateCalls: 0,
  removeCalls: 0,
  addCalls: 0
})
const serverQueryLatencyWindow = ref<number[]>([])
const LATENCY_WINDOW_LIMIT = 80
const queryTraceEnabled = ref(false)
const queryTraceLogs = ref<QueryTraceLogItem[]>([])
let queryTraceId = 0
interface BaselineMetricsSnapshot {
  id: string
  avgMs: number
  p95Ms: number
  p99Ms: number
  label: string
}

const baselineInputRef = ref<HTMLInputElement | null>(null)
const baselineImportError = ref('')
const baselineMetricsList = ref<BaselineMetricsSnapshot[]>([])
const activeBaselineId = ref('')
const baselineMetrics = computed(() => {
  if (!activeBaselineId.value) {
    return null
  }
  return baselineMetricsList.value.find(item => item.id === activeBaselineId.value) || null
})

const stressRunning = ref(false)
const stressStartedAt = ref(0)
const stressTick = ref(0)
const stressProfile = ref<'mixed' | 'scroll' | 'filterSort'>('mixed')
let stressTimer: ReturnType<typeof setTimeout> | null = null
const STRESS_DURATION_MS = 15_000
const STRESS_STEP_MS = 280

const nowMs = () => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

const recordServerQueryDuration = (elapsedMs: number) => {
  const safeMs = Math.max(0, Number(elapsedMs || 0))
  const nextWindow = [...serverQueryLatencyWindow.value, safeMs]
  if (nextWindow.length > LATENCY_WINDOW_LIMIT) {
    nextWindow.splice(0, nextWindow.length - LATENCY_WINDOW_LIMIT)
  }
  serverQueryLatencyWindow.value = nextWindow

  serverQueryMetrics.value = {
    ...serverQueryMetrics.value,
    totalMs: serverQueryMetrics.value.totalMs + safeMs,
    queryCount: serverQueryMetrics.value.queryCount + 1,
    lastMs: safeMs
  }
}

const serverQueryAvgMs = computed(() => {
  if (serverQueryMetrics.value.queryCount <= 0) {
    return '0.0'
  }
  return (serverQueryMetrics.value.totalMs / serverQueryMetrics.value.queryCount).toFixed(1)
})

const calcLatencyPercentile = (latencies: number[], percentile: number): string => {
  if (latencies.length === 0) {
    return '0.0'
  }

  const sorted = [...latencies].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(percentile * sorted.length) - 1))
  const value = sorted[index]
  return Number(value || 0).toFixed(1)
}

const serverQueryP95Ms = computed(() => calcLatencyPercentile(serverQueryLatencyWindow.value, 0.95))
const serverQueryP99Ms = computed(() => calcLatencyPercentile(serverQueryLatencyWindow.value, 0.99))

const serverQueryInFlight = computed(() => pendingServerQueryRequests.size)

const stressProgressText = computed(() => {
  if (!stressRunning.value) {
    return ''
  }
  const elapsed = Math.max(0, Date.now() - stressStartedAt.value)
  const safeElapsed = Math.min(STRESS_DURATION_MS, elapsed)
  return `${(safeElapsed / 1000).toFixed(1)}s / ${(STRESS_DURATION_MS / 1000).toFixed(0)}s (step ${stressTick.value})`
})

const getStressProfileDisplayLabel = (profile: string): string => {
  if (profile === 'scroll') {
    return '滚动优先'
  }
  if (profile === 'filterSort') {
    return '筛选+排序'
  }
  return '混合'
}

const handleWindowMouseDown = (event: MouseEvent) => {
  pointerPressed.value = true

  const target = event.target as HTMLElement | null
  if (!rangeChartOpen.value || !target) {
    return
  }

  if (target.closest('.zan-layer')) {
    setRangeChartLayerPointerPassthrough(false)
    return
  }

  setRangeChartLayerPointerPassthrough(true)
}

const handleWindowMouseUp = () => {
  pointerPressed.value = false
  setRangeChartLayerPointerPassthrough(false)
  void nextTick().then(() => syncRangeChartState())
}

const handleWindowKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && rangeChartOpen.value) {
    closeRangeChart()
  }
}

onMounted(() => {
  window.addEventListener('mousedown', handleWindowMouseDown, true)
  window.addEventListener('mouseup', handleWindowMouseUp, true)
  window.addEventListener('keydown', handleWindowKeydown)
})

const stressProfileLabel = computed(() => {
  return getStressProfileDisplayLabel(stressProfile.value)
})

const formatTraceSource = (source: QueryTraceLogItem['source']): string => {
  if (source === 'worker') {
    return '工作线程'
  }
  if (source === 'fallback') {
    return '回退'
  }
  return 'simple'
}

const resetServerQueryMetrics = () => {
  serverQueryMetrics.value = {
    workerRequests: 0,
    workerCacheHits: 0,
    dedupedRequests: 0,
    canceledRequests: 0,
    workerFallbacks: 0,
    totalMs: 0,
    queryCount: 0,
    lastMs: 0,
    stageFilterMs: 0,
    stageSortMs: 0,
    stageSummaryMs: 0,
    stageSliceMs: 0,
    stageCount: 0
  }
  serverQueryLatencyWindow.value = []
  queryTraceLogs.value = []
}

const resetServerMutationMetrics = () => {
  serverMutationMetrics.value = {
    getRowsCalls: 0,
    updateCalls: 0,
    removeCalls: 0,
    addCalls: 0
  }
}

if (typeof window !== 'undefined') {
  ;(window as any).__zanGridDemoState = {
    getServerQueryMetrics: () => ({ ...serverQueryMetrics.value }),
    getServerMutationMetrics: () => ({ ...serverMutationMetrics.value }),
    resetServerMetrics: () => {
      resetServerQueryMetrics()
      resetServerMutationMetrics()
    },
    async setClientDemoRowGroupFields(fields: string[]) {
      defaultClientGroupFields.value = [...fields]
      await nextTick()
    },
    async setClientDemoPivotFields(fields: string[]) {
      demoPivotFields.value = [...fields]
      await nextTick()
    },
    async rerenderClientDemoRowGroupFields() {
      defaultClientGroupFields.value = [...defaultClientGroupFields.value]
      await nextTick()
    },
    async setInternalClientRowGroupFields(fields: string[]) {
      gridRef.value?.setRowGroupFields(fields)
      await nextTick()
    },
    getClientDemoGridState() {
      return gridRef.value?.getState?.() || null
    },
    getTreeDemoGridState() {
      return treeDemoGridRef.value?.getState?.() || null
    },
    getDetailDemoGridState() {
      return detailDemoGridRef.value?.getState?.() || null
    },
    getRangeChartToolbarState() {
      return { ...rangeChartToolbarState.value }
    },
    expandTreeDemoRow(rowId: string) {
      treeDemoGridRef.value?.expandTreeRow?.(rowId)
      if (!treeDemoManualExpandedIds.value.includes(rowId)) {
        treeDemoManualExpandedIds.value = [...treeDemoManualExpandedIds.value, rowId]
      }
    },
    collapseTreeDemoRow(rowId: string) {
      treeDemoGridRef.value?.collapseTreeRow?.(rowId)
      treeDemoManualExpandedIds.value = treeDemoManualExpandedIds.value.filter(id => id !== rowId)
    },
    saveTreeDemoState,
    expandDetailDemoRow(rowId: string) {
      detailDemoGridRef.value?.expandDetailRow?.(rowId)
      if (!detailDemoManualExpandedIds.value.includes(rowId)) {
        detailDemoManualExpandedIds.value = [...detailDemoManualExpandedIds.value, rowId]
      }
    },
    collapseDetailDemoRow(rowId: string) {
      detailDemoGridRef.value?.collapseDetailRow?.(rowId)
      detailDemoManualExpandedIds.value = detailDemoManualExpandedIds.value.filter(id => id !== rowId)
    },
    saveDetailDemoState
  }
}

watch(treeDemoQuickFilterText, async () => {
  await nextTick()
  treeDemoVisibleRows.value = treeDemoGridRef.value?.getRows?.() || []
})

const recordServerQueryStageMetrics = (timings?: ServerQueryResult['timings']) => {
  if (!timings) {
    return
  }

  serverQueryMetrics.value = {
    ...serverQueryMetrics.value,
    stageFilterMs: serverQueryMetrics.value.stageFilterMs + Math.max(0, Number(timings.filterMs || 0)),
    stageSortMs: serverQueryMetrics.value.stageSortMs + Math.max(0, Number(timings.sortMs || 0)),
    stageSummaryMs: serverQueryMetrics.value.stageSummaryMs + Math.max(0, Number(timings.summaryMs || 0)),
    stageSliceMs: serverQueryMetrics.value.stageSliceMs + Math.max(0, Number(timings.sliceMs || 0)),
    stageCount: serverQueryMetrics.value.stageCount + 1
  }
}

const avgStageMetric = (key: 'stageFilterMs' | 'stageSortMs' | 'stageSummaryMs' | 'stageSliceMs') => {
  if (serverQueryMetrics.value.stageCount <= 0) {
    return '0.0'
  }
  return (serverQueryMetrics.value[key] / serverQueryMetrics.value.stageCount).toFixed(1)
}

const serverQueryStageFilterAvgMs = computed(() => avgStageMetric('stageFilterMs'))
const serverQueryStageSortAvgMs = computed(() => avgStageMetric('stageSortMs'))
const serverQueryStageSummaryAvgMs = computed(() => avgStageMetric('stageSummaryMs'))
const serverQueryStageSliceAvgMs = computed(() => avgStageMetric('stageSliceMs'))

const setStressProfile = (profile: 'mixed' | 'scroll' | 'filterSort') => {
  stressProfile.value = profile
}

const toggleQueryTrace = () => {
  queryTraceEnabled.value = !queryTraceEnabled.value
}

const pushQueryTraceLog = (item: Omit<QueryTraceLogItem, 'id'>) => {
  if (!queryTraceEnabled.value) {
    return
  }

  queryTraceId += 1
  queryTraceLogs.value = [
    {
      id: queryTraceId,
      ...item
    },
    ...queryTraceLogs.value
  ].slice(0, 30)
}

const parseMetricNumber = (value: unknown): number => {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : 0
}

const formatDeltaMs = (value: number): string => {
  const safe = Number.isFinite(value) ? value : 0
  const prefix = safe > 0 ? '+' : ''
  return `${prefix}${safe.toFixed(1)}ms`
}

const formatDeltaPercent = (delta: number, baselineValue: number): string => {
  const safeBaseline = Number(baselineValue)
  if (!Number.isFinite(safeBaseline) || safeBaseline <= 0) {
    return 'n/a'
  }
  const percent = (delta / safeBaseline) * 100
  const prefix = percent > 0 ? '+' : ''
  return `${prefix}${percent.toFixed(1)}%`
}

const getDeltaClass = (delta: number): string => {
  if (delta < 0) {
    return 'baseline-delta is-better'
  }
  if (delta > 0) {
    return 'baseline-delta is-worse'
  }
  return 'baseline-delta is-neutral'
}

const baselineAvgDelta = computed(() => {
  if (!baselineMetrics.value) {
    return 0
  }
  return Number.parseFloat(serverQueryAvgMs.value) - baselineMetrics.value.avgMs
})

const baselineP95Delta = computed(() => {
  if (!baselineMetrics.value) {
    return 0
  }
  return Number.parseFloat(serverQueryP95Ms.value) - baselineMetrics.value.p95Ms
})

const baselineP99Delta = computed(() => {
  if (!baselineMetrics.value) {
    return 0
  }
  return Number.parseFloat(serverQueryP99Ms.value) - baselineMetrics.value.p99Ms
})

const baselineAvgDeltaText = computed(() => formatDeltaMs(baselineAvgDelta.value))
const baselineP95DeltaText = computed(() => formatDeltaMs(baselineP95Delta.value))
const baselineP99DeltaText = computed(() => formatDeltaMs(baselineP99Delta.value))

const baselineAvgDeltaPctText = computed(() => {
  if (!baselineMetrics.value) {
    return 'n/a'
  }
  return formatDeltaPercent(baselineAvgDelta.value, baselineMetrics.value.avgMs)
})

const baselineP95DeltaPctText = computed(() => {
  if (!baselineMetrics.value) {
    return 'n/a'
  }
  return formatDeltaPercent(baselineP95Delta.value, baselineMetrics.value.p95Ms)
})

const baselineP99DeltaPctText = computed(() => {
  if (!baselineMetrics.value) {
    return 'n/a'
  }
  return formatDeltaPercent(baselineP99Delta.value, baselineMetrics.value.p99Ms)
})

const baselineAvgDeltaClass = computed(() => getDeltaClass(baselineAvgDelta.value))
const baselineP95DeltaClass = computed(() => getDeltaClass(baselineP95Delta.value))
const baselineP99DeltaClass = computed(() => getDeltaClass(baselineP99Delta.value))

const triggerBaselineImport = () => {
  baselineInputRef.value?.click()
}

const clearBaselineMetrics = () => {
  if (!activeBaselineId.value) {
    baselineImportError.value = ''
    return
  }

  baselineMetricsList.value = baselineMetricsList.value.filter(item => item.id !== activeBaselineId.value)
  activeBaselineId.value = baselineMetricsList.value[0]?.id || ''
  baselineImportError.value = ''
}

const importBaselineMetrics = async (event: Event) => {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (!file) {
    return
  }

  try {
    const text = await file.text()
    const payload = JSON.parse(text) as {
      generatedAt?: string
      rowMode?: number
      stressProfile?: string
      queryMetrics?: {
        avgMs?: number
        p95Ms?: number
        p99Ms?: number
      }
    }

    const queryMetrics = payload.queryMetrics || {}
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const snapshot: BaselineMetricsSnapshot = {
      id,
      avgMs: parseMetricNumber(queryMetrics.avgMs),
      p95Ms: parseMetricNumber(queryMetrics.p95Ms),
      p99Ms: parseMetricNumber(queryMetrics.p99Ms),
      label: `${payload.rowMode || '未知'} / ${getStressProfileDisplayLabel(String(payload.stressProfile || 'mixed'))}`
    }

    baselineMetricsList.value = [snapshot, ...baselineMetricsList.value].slice(0, 8)
    activeBaselineId.value = snapshot.id
    baselineImportError.value = ''
  } catch {
    baselineImportError.value = '指标 JSON 无效'
  } finally {
    if (input) {
      input.value = ''
    }
  }
}

const exportServerQueryMetrics = () => {
  const payload = {
    generatedAt: new Date().toISOString(),
    rowMode: rowMode.value,
    rowModelType: rowModelType.value,
    stressProfile: stressProfile.value,
    stressRunning: stressRunning.value,
    queryMetrics: {
      ...serverQueryMetrics.value,
      avgMs: Number.parseFloat(serverQueryAvgMs.value),
      p95Ms: Number.parseFloat(serverQueryP95Ms.value),
      p99Ms: Number.parseFloat(serverQueryP99Ms.value),
      latencySamples: [...serverQueryLatencyWindow.value]
    },
    queryTrace: [...queryTraceLogs.value]
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `zan-grid-metrics-${Date.now()}.json`
  link.click()
  URL.revokeObjectURL(url)
}

const ensureServerQueryWorker = (): Worker | null => {
  if (typeof Worker === 'undefined') {
    return null
  }

  if (serverQueryWorker) {
    return serverQueryWorker
  }

  try {
    serverQueryWorker = new Worker(new URL('./workers/serverQueryWorker.ts', import.meta.url), { type: 'module' })
  } catch {
    serverQueryWorker = null
    return null
  }

  serverQueryWorker.onmessage = (event: MessageEvent<ServerQueryWorkerResponse>) => {
    const payload = event.data
    if (!payload || typeof payload.token !== 'number') {
      return
    }

    const pending = pendingServerQueryRequests.get(payload.token)
    if (!pending) {
      return
    }

    pendingServerQueryRequests.delete(payload.token)

    if (payload.error) {
      pending.reject(new Error(payload.error))
      return
    }

    const pageIndices = Array.isArray(payload.pageIndices)
      ? payload.pageIndices.filter(index => Number.isInteger(index) && index >= 0)
      : []

    pending.resolve({
      indices: pageIndices,
      totalRows: Math.max(0, Number(payload.totalRows || 0)),
      summary: payload.summary && typeof payload.summary === 'object'
        ? payload.summary
        : undefined,
      summaryScope: payload.summaryScope === 'full' ? 'full' : 'loaded',
      fromCache: payload.fromCache === true,
      timings: payload.timings && typeof payload.timings === 'object'
        ? {
          filterMs: Math.max(0, Number(payload.timings.filterMs || 0)),
          sortMs: Math.max(0, Number(payload.timings.sortMs || 0)),
          summaryMs: Math.max(0, Number(payload.timings.summaryMs || 0)),
          sliceMs: Math.max(0, Number(payload.timings.sliceMs || 0)),
          totalMs: Math.max(0, Number(payload.timings.totalMs || 0))
        }
        : undefined
    })
  }

  serverQueryWorker.onerror = () => {
    pendingServerQueryRequests.forEach(({ reject }) => {
      reject(new Error('实验 server 查询 Worker 执行失败'))
    })
    pendingServerQueryRequests.clear()
    inFlightServerQueryByKey.clear()
    lastServerQuerySignature = ''

    if (serverQueryWorker) {
      serverQueryWorker.terminate()
      serverQueryWorker = null
    }
  }

  return serverQueryWorker
}

const requestServerQuery = (
  payload: ServerQueryRequestInput
): Promise<ServerQueryResult> | null => {
  const worker = ensureServerQueryWorker()
  if (!worker) {
    return null
  }

  const dedupeKey = payload.dedupeKey || payload.queryKey

  if (inFlightServerQueryByKey.has(dedupeKey)) {
    serverQueryMetrics.value = {
      ...serverQueryMetrics.value,
      dedupedRequests: serverQueryMetrics.value.dedupedRequests + 1
    }
    return inFlightServerQueryByKey.get(dedupeKey) || null
  }

  const querySignature = payload.queryKey

  if (lastServerQuerySignature && lastServerQuerySignature !== querySignature) {
    serverQueryMetrics.value = {
      ...serverQueryMetrics.value,
      canceledRequests: serverQueryMetrics.value.canceledRequests + pendingServerQueryRequests.size
    }

    pendingServerQueryRequests.forEach(({ reject }) => {
      reject(new Error('Stale query canceled'))
    })
    pendingServerQueryRequests.clear()
    inFlightServerQueryByKey.clear()

    try {
      worker.postMessage({ kind: 'cancel', uptoToken: serverQueryWorkerToken } as ServerQueryWorkerMessage)
    } catch {
    }
  }

  lastServerQuerySignature = querySignature

  serverQueryWorkerToken += 1
  const token = serverQueryWorkerToken

  serverQueryMetrics.value = {
    ...serverQueryMetrics.value,
    workerRequests: serverQueryMetrics.value.workerRequests + 1
  }

  const startedAt = nowMs()
  const promise = new Promise<ServerQueryResult>((resolve, reject) => {
    pendingServerQueryRequests.set(token, { resolve, reject })
    worker.postMessage({
      kind: 'query',
      queryKey: payload.queryKey,
      size: payload.size,
      startRow: payload.startRow,
      endRow: payload.endRow,
      sortModel: payload.sortModel,
      filterModel: payload.filterModel,
      quickFilterText: payload.quickFilterText,
      fields: payload.fields,
      includeSummary: payload.includeSummary,
      summaryFields: payload.summaryFields,
      token
    } as ServerQueryWorkerMessage)
  })

  inFlightServerQueryByKey.set(dedupeKey, promise)

  return promise
    .then((result) => {
      inFlightServerQueryByKey.delete(dedupeKey)
      recordServerQueryDuration(nowMs() - startedAt)
      recordServerQueryStageMetrics(result.timings)
      if (result.fromCache) {
        serverQueryMetrics.value = {
          ...serverQueryMetrics.value,
          workerCacheHits: serverQueryMetrics.value.workerCacheHits + 1
        }
      }
      return result
    })
    .catch((error) => {
      inFlightServerQueryByKey.delete(dedupeKey)
      throw error
    })
}

onUnmounted(() => {
  stopStressScenario()
  destroyRangeChart()
  window.removeEventListener('mousedown', handleWindowMouseDown, true)
  window.removeEventListener('mouseup', handleWindowMouseUp, true)
  window.removeEventListener('keydown', handleWindowKeydown)

  pendingServerQueryRequests.forEach(({ reject }) => {
    reject(new Error('Demo unmounted'))
  })
  pendingServerQueryRequests.clear()
  inFlightServerQueryByKey.clear()
  lastServerQuerySignature = ''

  if (serverQueryWorker) {
    serverQueryWorker.terminate()
    serverQueryWorker = null
  }

  if (typeof window !== 'undefined') {
    ;(window as any).__zanGridApiRef = null
    ;(window as any).__zanGridDemoState = null
  }
})

watch(rangeChartType, async () => {
  if (!rangeChartOpen.value || !rangeChartCandidate.value) {
    return
  }
  await nextTick()
  renderRangeChart()
})

watch(treeDemoOpen, async (open) => {
  if (!open) {
    return
  }
  await nextTick()
  treeDemoVisibleRows.value = treeDemoGridRef.value?.getRows?.() || []
  if (treeDemoManualExpandedIds.value.length === 0) {
    treeDemoManualExpandedIds.value = [...(treeDemoGridRef.value?.getState?.()?.expandedTreeRowIds || [])]
  }
})

watch(detailDemoOpen, async (open) => {
  if (!open) {
    return
  }
  await nextTick()
  if (detailDemoManualExpandedIds.value.length === 0) {
    detailDemoManualExpandedIds.value = [...(detailDemoGridRef.value?.getState?.()?.expandedDetailRowIds || [])]
  }
})

const createServerDatasource = (size: number): ServerSideDatasource => {
  const metricColumns = getExtraColumnsForSize(size)
  const textCollator = new Intl.Collator(undefined, {
    sensitivity: 'base',
    numeric: true
  })
  const FILTER_SCAN_CHUNK = 20_000
  let cachedQueryKey = ''
  let cachedIndices: number[] | null = null

  const getMetricFieldIndex = (field: string): number => {
    if (!field.startsWith('metric_')) {
      return -1
    }
    const parsed = Number(field.slice('metric_'.length))
    if (!Number.isFinite(parsed) || parsed < 1) {
      return -1
    }
    return parsed - 1
  }

  const getFieldValue = (index: number, field: string): any => {
    const rowId = index + 1
    if (field === 'id') {
      return rowId
    }
    if (field === 'name') {
      return `用户 ${rowId}`
    }
    if (field === 'country') {
      return countries[index % countries.length]
    }
    if (field === 'createdAt') {
      const day = (index % 28) + 1
      return `2026-01-${String(day).padStart(2, '0')}`
    }
    if (field === 'status') {
      return statuses[index % statuses.length]
    }
    if (field === 'score') {
      return (index % 100) + 1
    }
    if (field === 'total') {
      return ((index % 100) + 1) + 10
    }

    const metricIndex = getMetricFieldIndex(field)
    if (metricIndex >= 0) {
      return ((rowId) * (metricIndex + 3)) % 997
    }

    return ''
  }

  const cloneRowData = (row: any) => {
    return row && typeof row === 'object'
      ? { ...row }
      : row
  }

  const buildBaseRowById = (rowId: number) => {
    return createRow(Math.max(0, rowId - 1), metricColumns)
  }

  const getState = () => serverMutationState.value

  const resolveMutatedRowById = (rowId: number) => {
    const state = getState()

    const prependedMatch = state.prependedRows.find(row => Number(row?.id) === rowId)
    if (prependedMatch) {
      return cloneRowData(prependedMatch)
    }

    const appendedMatch = state.appendedRows.find(row => Number(row?.id) === rowId)
    if (appendedMatch) {
      return cloneRowData(appendedMatch)
    }

    if (rowId < 1 || rowId > state.baseSize || state.removedBaseRowIds.has(rowId)) {
      return null
    }

    return {
      ...buildBaseRowById(rowId),
      ...(state.overrides.get(rowId) || {})
    }
  }

  const getFieldValueFromRow = (row: any, field: string) => {
    return row?.[field]
  }

  const rowMatchesFiltersByRow = (row: any, filterModel: FilterModelItem[]) => {
    if (!Array.isArray(filterModel) || filterModel.length === 0) {
      return true
    }

    for (const filterItem of filterModel) {
      if (!matchesFilterItemValue(getFieldValueFromRow(row, filterItem.field), filterItem)) {
        return false
      }
    }

    return true
  }

  const rowMatchesQuickFilterByRow = (row: any, quickFilterText: string, fields: string[]) => {
    const query = String(quickFilterText || '').toLowerCase().trim()
    if (!query) {
      return true
    }

    return fields.some((field) => String(getFieldValueFromRow(row, field) ?? '').toLowerCase().includes(query))
  }

  const rowMatchesFilters = (index: number, filterModel: FilterModelItem[]) => {
    if (!Array.isArray(filterModel) || filterModel.length === 0) {
      return true
    }

    for (const filterItem of filterModel) {
      const value = getFieldValue(index, filterItem.field)
      if (!matchesFilterItemValue(value, filterItem)) {
        return false
      }
    }

    return true
  }

  const rowMatchesQuickFilter = (index: number, quickFilterText: string, fields: string[]) => {
    const query = String(quickFilterText || '').toLowerCase().trim()
    if (!query) {
      return true
    }

    return fields.some((field) => String(getFieldValue(index, field) ?? '').toLowerCase().includes(query))
  }

  const getSetFilterOptions = (
    field: string,
    filterModel: FilterModelItem[],
    quickFilterText: string
  ): Array<{ value: string; count: number }> => {
    if (!field) {
      return []
    }

    const effectiveFilterModel = Array.isArray(filterModel)
      ? filterModel.filter(item => !(item.field === field && item.type === 'set'))
      : []
    const effectiveQuickFilter = String(quickFilterText || '').trim()
    const fields = columns.value.map(column => column.field)
    const counts = new Map<string, number>()

    for (let index = 0; index < size; index += 1) {
      if (!rowMatchesFilters(index, effectiveFilterModel)) {
        continue
      }
      if (!rowMatchesQuickFilter(index, effectiveQuickFilter, fields)) {
        continue
      }

      const value = String(getFieldValue(index, field) ?? '')
      counts.set(value, (counts.get(value) || 0) + 1)
    }

    return [...counts.entries()]
      .sort((left, right) => left[0].localeCompare(right[0], undefined, { numeric: true, sensitivity: 'base' }))
      .map(([value, count]) => ({ value, count }))
  }

  const getMutatedSetFilterOptions = (
    field: string,
    filterModel: FilterModelItem[],
    quickFilterText: string
  ): Array<{ value: string; count: number }> => {
    if (!field) {
      return []
    }

    const effectiveFilterModel = Array.isArray(filterModel)
      ? filterModel.filter(item => !(item.field === field && item.type === 'set'))
      : []
    const effectiveQuickFilter = String(quickFilterText || '').trim()
    const fields = columns.value.map(column => column.field)
    const counts = new Map<string, number>()
    const state = getState()

    state.prependedRows.forEach((row) => {
      if (!rowMatchesFiltersByRow(row, effectiveFilterModel) || !rowMatchesQuickFilterByRow(row, effectiveQuickFilter, fields)) {
        return
      }

      const value = String(getFieldValueFromRow(row, field) ?? '')
      counts.set(value, (counts.get(value) || 0) + 1)
    })

    for (let rowId = 1; rowId <= state.baseSize; rowId += 1) {
      if (state.removedBaseRowIds.has(rowId)) {
        continue
      }

      const row = resolveMutatedRowById(rowId)
      if (!row || !rowMatchesFiltersByRow(row, effectiveFilterModel) || !rowMatchesQuickFilterByRow(row, effectiveQuickFilter, fields)) {
        continue
      }

      const value = String(getFieldValueFromRow(row, field) ?? '')
      counts.set(value, (counts.get(value) || 0) + 1)
    }

    state.appendedRows.forEach((row) => {
      if (!rowMatchesFiltersByRow(row, effectiveFilterModel) || !rowMatchesQuickFilterByRow(row, effectiveQuickFilter, fields)) {
        return
      }

      const value = String(getFieldValueFromRow(row, field) ?? '')
      counts.set(value, (counts.get(value) || 0) + 1)
    })

    return [...counts.entries()]
      .sort((left, right) => left[0].localeCompare(right[0], undefined, { numeric: true, sensitivity: 'base' }))
      .map(([value, count]) => ({ value, count }))
  }

  const compareValues = (left: any, right: any) => {
    if (left === right) {
      return 0
    }

    const leftNumber = Number(left)
    const rightNumber = Number(right)
    if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
      return leftNumber - rightNumber
    }

    return textCollator.compare(String(left), String(right))
  }

  const compareBySortModel = (leftIndex: number, rightIndex: number, sortModel: SortModelItem[]) => {
    for (const sortItem of sortModel) {
      const direction = sortItem.sort === 'desc' ? -1 : 1
      const leftValue = getFieldValue(leftIndex, sortItem.field)
      const rightValue = getFieldValue(rightIndex, sortItem.field)
      const result = compareValues(leftValue, rightValue) * direction
      if (result !== 0) {
        return result
      }
    }

    return leftIndex - rightIndex
  }

  const compareRowsBySortModel = (leftRow: any, rightRow: any, sortModel: SortModelItem[]) => {
    for (const sortItem of sortModel) {
      const direction = sortItem.sort === 'desc' ? -1 : 1
      const leftValue = getFieldValueFromRow(leftRow, sortItem.field)
      const rightValue = getFieldValueFromRow(rightRow, sortItem.field)
      const result = compareValues(leftValue, rightValue) * direction
      if (result !== 0) {
        return result
      }
    }

    return Number(leftRow?.id || 0) - Number(rightRow?.id || 0)
  }

  const buildRowsByIndices = (indices: number[]) => {
    return indices.map(index => createRow(index, metricColumns))
  }

  const buildRowsByRange = (start: number, end: number, resolveIndex?: (position: number) => number) => {
    const rowsSlice: any[] = []
    const safeEnd = Math.min(size, Math.max(start, end))
    for (let position = start; position < safeEnd; position += 1) {
      const sourceIndex = resolveIndex ? resolveIndex(position) : position
      if (sourceIndex < 0 || sourceIndex >= size) {
        continue
      }
      rowsSlice.push(createRow(sourceIndex, metricColumns))
    }
    return rowsSlice
  }

  const resolveMetricFieldIndex = (field: string): number => {
    if (!field.startsWith('metric_')) {
      return -1
    }
    const parsed = Number(field.slice('metric_'.length))
    if (!Number.isFinite(parsed) || parsed < 1) {
      return -1
    }
    return parsed - 1
  }

  const createCycleSortResolver = (
    cycleSize: number,
    residueValue: (residue: number) => string | number,
    direction: 'asc' | 'desc'
  ): ((position: number) => number) | null => {
    if (cycleSize <= 0 || size <= 0) {
      return null
    }

    const residues = Array.from({ length: cycleSize }, (_, residue) => residue)
      .filter(residue => residue < size)

    residues.sort((left, right) => {
      const compared = compareValues(residueValue(left), residueValue(right))
      if (compared !== 0) {
        return compared
      }
      return left - right
    })

    if (direction === 'desc') {
      residues.reverse()
    }

    const cumulativeCounts: number[] = [0]
    residues.forEach((residue, index) => {
      const count = Math.floor((size - 1 - residue) / cycleSize) + 1
      cumulativeCounts[index + 1] = cumulativeCounts[index] + count
    })

    const findResidueGroup = (position: number) => {
      let low = 0
      let high = residues.length
      while (low < high) {
        const mid = Math.floor((low + high) / 2)
        if (cumulativeCounts[mid + 1] <= position) {
          low = mid + 1
        } else {
          high = mid
        }
      }
      return low
    }

    return (position: number) => {
      if (!Number.isFinite(position) || position < 0 || position >= size) {
        return -1
      }

      const groupIndex = findResidueGroup(position)
      if (groupIndex < 0 || groupIndex >= residues.length) {
        return -1
      }

      const residue = residues[groupIndex]
      const offset = position - cumulativeCounts[groupIndex]
      return residue + offset * cycleSize
    }
  }

  const resolveSimpleSortResolver = (sortModel: SortModelItem[]): ((position: number) => number) | null => {
    if (sortModel.length !== 1) {
      return null
    }

    const [sortItem] = sortModel
    const field = sortItem.field
    const direction = sortItem.sort === 'desc' ? 'desc' : 'asc'

    if (field === 'id' || field === 'name') {
      return (position: number) => {
        if (position < 0 || position >= size) {
          return -1
        }
        return direction === 'desc' ? size - 1 - position : position
      }
    }

    if (field === 'country') {
      return createCycleSortResolver(countries.length, residue => countries[residue], direction)
    }

    if (field === 'status') {
      return createCycleSortResolver(statuses.length, residue => statuses[residue], direction)
    }

    if (field === 'createdAt') {
      return createCycleSortResolver(28, residue => `2026-01-${String(residue + 1).padStart(2, '0')}`, direction)
    }

    if (field === 'score') {
      return createCycleSortResolver(100, residue => residue + 1, direction)
    }

    if (field === 'total') {
      return createCycleSortResolver(100, residue => residue + 11, direction)
    }

    const metricFieldIndex = resolveMetricFieldIndex(field)
    if (metricFieldIndex >= 0) {
      const multiplier = metricFieldIndex + 3
      return createCycleSortResolver(997, residue => ((residue + 1) * multiplier) % 997, direction)
    }

    return null
  }

  const resolveDoubleSortResolver = (sortModel: SortModelItem[]): ((position: number) => number) | null => {
    if (sortModel.length !== 2) {
      return null
    }

    const [first, second] = sortModel
    const buildGroupedIdResolver = (
      cycleValues: string[],
      cycleSize: number,
      firstDirection: 'asc' | 'desc',
      secondDirection: 'asc' | 'desc'
    ): ((position: number) => number) => {
      const residues = Array.from({ length: cycleSize }, (_, residue) => residue)
        .filter(residue => residue < size)

      residues.sort((left, right) => {
        const compared = textCollator.compare(cycleValues[left], cycleValues[right])
        if (compared !== 0) {
          return compared
        }
        return left - right
      })

      if (firstDirection === 'desc') {
        residues.reverse()
      }

      const groupCounts = residues.map((residue) => Math.floor((size - 1 - residue) / cycleSize) + 1)
      const prefix: number[] = [0]
      groupCounts.forEach((count, index) => {
        prefix[index + 1] = prefix[index] + count
      })

      const findGroup = (position: number) => {
        let low = 0
        let high = residues.length
        while (low < high) {
          const mid = Math.floor((low + high) / 2)
          if (prefix[mid + 1] <= position) {
            low = mid + 1
          } else {
            high = mid
          }
        }
        return low
      }

      return (position: number) => {
        if (!Number.isFinite(position) || position < 0 || position >= size) {
          return -1
        }

        const groupIndex = findGroup(position)
        if (groupIndex < 0 || groupIndex >= residues.length) {
          return -1
        }

        const residue = residues[groupIndex]
        const offset = position - prefix[groupIndex]
        const groupCount = groupCounts[groupIndex]
        if (offset < 0 || offset >= groupCount) {
          return -1
        }

        if (secondDirection === 'asc') {
          return residue + offset * cycleSize
        }

        const sourceOffset = groupCount - 1 - offset
        return residue + sourceOffset * cycleSize
      }
    }

    const firstDirection = first.sort === 'desc' ? 'desc' : 'asc'
    const secondDirection = second.sort === 'desc' ? 'desc' : 'asc'
    if (second.field !== 'id') {
      return null
    }

    if (first.field === 'country') {
      return buildGroupedIdResolver(countries, countries.length, firstDirection, secondDirection)
    }

    if (first.field === 'status') {
      return buildGroupedIdResolver(statuses, statuses.length, firstDirection, secondDirection)
    }

    return null
  }

  const resolveFastSortResolver = (sortModel: SortModelItem[]): ((position: number) => number) | null => {
    const simple = resolveSimpleSortResolver(sortModel)
    if (simple) {
      return simple
    }

    return resolveDoubleSortResolver(sortModel)
  }

  const computeSummaryValue = (
    field: string,
    aggFunc: AggFunc,
    totalRows: number,
    hasFilterOrQuick: boolean,
    cachedIndicesRef: number[] | null
  ): string | number | null => {
    if (aggFunc === 'count') {
      return totalRows
    }

    if (!Number.isFinite(totalRows) || totalRows <= 0) {
      return null
    }

    const numericField = field === 'id' || field === 'score' || field === 'total' || field.startsWith('metric_')
    if (!numericField) {
      return null
    }

    if (field === 'id') {
      if (aggFunc === 'sum') {
        return Number(((totalRows * (totalRows + 1)) / 2).toFixed(2))
      }
      if (aggFunc === 'avg') {
        return Number(((totalRows + 1) / 2).toFixed(2))
      }
      if (aggFunc === 'min') {
        return 1
      }
      if (aggFunc === 'max') {
        return totalRows
      }
      return null
    }

    if (hasFilterOrQuick) {
      if (!cachedIndicesRef || cachedIndicesRef.length === 0) {
        return null
      }

      let valueCount = 0
      let valueSum = 0
      let valueMin = Number.POSITIVE_INFINITY
      let valueMax = Number.NEGATIVE_INFINITY

      cachedIndicesRef.forEach((index) => {
        const value = Number(getFieldValue(index, field))
        if (!Number.isFinite(value)) {
          return
        }
        valueCount += 1
        valueSum += value
        if (value < valueMin) {
          valueMin = value
        }
        if (value > valueMax) {
          valueMax = value
        }
      })

      if (valueCount === 0) {
        return null
      }

      if (aggFunc === 'sum') {
        return Number(valueSum.toFixed(2))
      }
      if (aggFunc === 'avg') {
        return Number((valueSum / valueCount).toFixed(2))
      }
      if (aggFunc === 'min') {
        return valueMin
      }
      if (aggFunc === 'max') {
        return valueMax
      }
      return null
    }

    if (field === 'score') {
      const cycle = 100
      const baseSum = (cycle * (cycle + 1)) / 2
      const fullCycles = Math.floor(totalRows / cycle)
      const remainder = totalRows % cycle
      const remainderSum = (remainder * (remainder + 1)) / 2
      const sum = fullCycles * baseSum + remainderSum
      if (aggFunc === 'sum') {
        return Number(sum.toFixed(2))
      }
      if (aggFunc === 'avg') {
        return Number((sum / totalRows).toFixed(2))
      }
      if (aggFunc === 'min') {
        return 1
      }
      if (aggFunc === 'max') {
        return totalRows < cycle ? totalRows : cycle
      }
      return null
    }

    if (field === 'total') {
      const cycle = 100
      const baseSum = (cycle * (cycle + 1)) / 2 + (10 * cycle)
      const fullCycles = Math.floor(totalRows / cycle)
      const remainder = totalRows % cycle
      const remainderSum = (remainder * (remainder + 1)) / 2 + (10 * remainder)
      const sum = fullCycles * baseSum + remainderSum
      if (aggFunc === 'sum') {
        return Number(sum.toFixed(2))
      }
      if (aggFunc === 'avg') {
        return Number((sum / totalRows).toFixed(2))
      }
      if (aggFunc === 'min') {
        return 11
      }
      if (aggFunc === 'max') {
        return totalRows < cycle ? totalRows + 10 : 110
      }
      return null
    }

    const metricIndex = resolveMetricFieldIndex(field)
    if (metricIndex >= 0) {
      const cycle = 997
      const multiplier = metricIndex + 3
      const fullCycles = Math.floor(totalRows / cycle)
      const remainder = totalRows % cycle
      const cycleSum = (996 * 997) / 2
      let remainderSum = 0
      let remainderMin = Number.POSITIVE_INFINITY
      let remainderMax = Number.NEGATIVE_INFINITY

      for (let offset = 0; offset < remainder; offset += 1) {
        const value = ((offset + 1) * multiplier) % cycle
        remainderSum += value
        if (value < remainderMin) {
          remainderMin = value
        }
        if (value > remainderMax) {
          remainderMax = value
        }
      }

      const sum = (fullCycles * cycleSum) + remainderSum
      if (!Number.isFinite(sum)) {
        return null
      }

      if (aggFunc === 'sum') {
        return Number(sum.toFixed(2))
      }
      if (aggFunc === 'avg') {
        return Number((sum / totalRows).toFixed(2))
      }
      if (aggFunc === 'min') {
        return fullCycles > 0 ? 0 : remainderMin
      }
      if (aggFunc === 'max') {
        return fullCycles > 0 ? 996 : remainderMax
      }
      return null
    }

    return null
  }

  const computeSummaryValueFromRows = (
    field: string,
    aggFunc: AggFunc,
    rowsRef: any[]
  ): string | number | null => {
    if (aggFunc === 'count') {
      return rowsRef.length
    }

    const numericValues = rowsRef
      .map(row => Number(getFieldValueFromRow(row, field)))
      .filter(value => Number.isFinite(value))

    if (numericValues.length === 0) {
      return null
    }

    if (aggFunc === 'sum') {
      return Number(numericValues.reduce((sum, value) => sum + value, 0).toFixed(2))
    }

    if (aggFunc === 'avg') {
      const total = numericValues.reduce((sum, value) => sum + value, 0)
      return Number((total / numericValues.length).toFixed(2))
    }

    if (aggFunc === 'min') {
      return Math.min(...numericValues)
    }

    if (aggFunc === 'max') {
      return Math.max(...numericValues)
    }

    return null
  }

  return {
    getSetFilterValues: ({ field, filterModel, quickFilterText }) => {
      return hasServerDatasetMutations(getState())
        ? getMutatedSetFilterOptions(field, filterModel, quickFilterText)
        : getSetFilterOptions(field, filterModel, quickFilterText)
    },
    getRows: async ({ startRow, endRow, sortModel, filterModel, quickFilterText, includeSummary, summaryFields }) => {
      const queryStartedAt = nowMs()
      serverMutationMetrics.value = {
        ...serverMutationMetrics.value,
        getRowsCalls: serverMutationMetrics.value.getRowsCalls + 1
      }
      const safeStart = Math.max(0, Math.floor(startRow || 0))
      const safeEnd = Math.max(safeStart, Math.floor(endRow || safeStart))
      const effectiveSortModel = Array.isArray(sortModel) ? sortModel : []
      const effectiveFilterModel = Array.isArray(filterModel) ? filterModel : []
      const requestedSummaryFields = Array.isArray(summaryFields)
        ? summaryFields.filter(item => item && typeof item.field === 'string' && typeof item.aggFunc === 'string')
        : []
      const shouldIncludeSummary = includeSummary === true && requestedSummaryFields.length > 0
      const fields = columns.value.map(column => column.field)
      const quickFilterQuery = String(quickFilterText || '').trim()
      const hasFilterOrQuick = effectiveFilterModel.length > 0 || quickFilterQuery.length > 0
      const hasQuery = effectiveSortModel.length > 0 || hasFilterOrQuick
      const buildSummaryPayload = (
        totalRows: number,
        indicesRef: number[] | null,
        scope: 'full' | 'loaded'
      ) => {
        if (!shouldIncludeSummary) {
          return {
            summary: undefined,
            summaryScope: undefined
          }
        }

        const summary = requestedSummaryFields.reduce<Record<string, string | number | null>>((acc, item) => {
          acc[item.field] = computeSummaryValue(item.field, item.aggFunc as AggFunc, totalRows, hasFilterOrQuick, indicesRef)
          return acc
        }, {})

        return {
          summary,
          summaryScope: scope
        }
      }

      const mutationState = getState()
      if (hasServerDatasetMutations(mutationState)) {
        const buildMutatedSummaryPayload = (rowsRef: any[], scope: 'full' | 'loaded') => {
          if (!shouldIncludeSummary) {
            return {
              summary: undefined,
              summaryScope: undefined
            }
          }

          const summary = requestedSummaryFields.reduce<Record<string, string | number | null>>((acc, item) => {
            acc[item.field] = computeSummaryValueFromRows(item.field, item.aggFunc as AggFunc, rowsRef)
            return acc
          }, {})

          return {
            summary,
            summaryScope: scope
          }
        }

        const iterateAllRows = async (visitor: (row: any) => void) => {
          mutationState.prependedRows.forEach((row) => {
            visitor(cloneRowData(row))
          })

          for (let rowId = 1; rowId <= mutationState.baseSize; rowId += 1) {
            if (mutationState.removedBaseRowIds.has(rowId)) {
              continue
            }

            const row = resolveMutatedRowById(rowId)
            if (row) {
              visitor(row)
            }

            if (rowId % FILTER_SCAN_CHUNK === 0) {
              await new Promise<void>((resolve) => {
                setTimeout(resolve, 0)
              })
            }
          }

          mutationState.appendedRows.forEach((row) => {
            visitor(cloneRowData(row))
          })
        }

        const totalMutatedRows = Math.max(
          0,
          mutationState.baseSize - mutationState.removedBaseRowIds.size + mutationState.prependedRows.length + mutationState.appendedRows.length
        )

        if (!hasQuery) {
          const visibleRows: any[] = []
          const summaryRows = shouldIncludeSummary ? [] as any[] : []
          let logicalIndex = 0

          await iterateAllRows((row) => {
            if (shouldIncludeSummary) {
              summaryRows.push(row)
            }
            if (logicalIndex >= safeStart && logicalIndex < safeEnd) {
              visibleRows.push(row)
            }
            logicalIndex += 1
          })

          const summaryPayload = buildMutatedSummaryPayload(summaryRows, 'full')
          const result = {
            rows: visibleRows,
            totalRows: totalMutatedRows,
            summary: summaryPayload.summary,
            summaryScope: summaryPayload.summaryScope
          }
          pushQueryTraceLog({
            source: 'fallback',
            startRow: safeStart,
            endRow: safeEnd,
            totalRows: result.totalRows,
            durationMs: nowMs() - queryStartedAt,
            fromCache: false,
            quickFilterText: quickFilterQuery,
            sortCount: effectiveSortModel.length,
            filterCount: effectiveFilterModel.length
          })
          return result
        }

        const matchedRows: any[] = []
        await iterateAllRows((row) => {
          if (!rowMatchesFiltersByRow(row, effectiveFilterModel)) {
            return
          }
          if (!rowMatchesQuickFilterByRow(row, quickFilterQuery, fields)) {
            return
          }
          matchedRows.push(row)
        })

        if (effectiveSortModel.length > 0) {
          matchedRows.sort((left, right) => compareRowsBySortModel(left, right, effectiveSortModel))
        }

        const rowsSlice = matchedRows.slice(safeStart, safeEnd).map(row => cloneRowData(row))
        const summaryPayload = buildMutatedSummaryPayload(matchedRows, shouldIncludeSummary ? 'full' : 'loaded')
        const result = {
          rows: rowsSlice,
          totalRows: matchedRows.length,
          summary: summaryPayload.summary,
          summaryScope: summaryPayload.summaryScope
        }
        pushQueryTraceLog({
          source: 'fallback',
          startRow: safeStart,
          endRow: safeEnd,
          totalRows: result.totalRows,
          durationMs: nowMs() - queryStartedAt,
          fromCache: false,
          quickFilterText: quickFilterQuery,
          sortCount: effectiveSortModel.length,
          filterCount: effectiveFilterModel.length
        })
        return result
      }

      if (!hasQuery) {
        const summaryPayload = buildSummaryPayload(size, null, 'full')
        const result = {
          rows: buildRowsByRange(safeStart, safeEnd),
          totalRows: size,
          summary: summaryPayload.summary,
          summaryScope: summaryPayload.summaryScope
        }
        pushQueryTraceLog({
          source: 'simple',
          startRow: safeStart,
          endRow: safeEnd,
          totalRows: result.totalRows,
          durationMs: nowMs() - queryStartedAt,
          fromCache: false,
          quickFilterText: quickFilterQuery,
          sortCount: effectiveSortModel.length,
          filterCount: effectiveFilterModel.length
        })
        return result
      }

      if (!hasFilterOrQuick && effectiveSortModel.length > 0) {
        const fastSortResolver = resolveFastSortResolver(effectiveSortModel)
        if (fastSortResolver) {
          const summaryPayload = buildSummaryPayload(size, null, 'full')
          const result = {
            rows: buildRowsByRange(safeStart, safeEnd, (position) => {
              const index = fastSortResolver(position)
              return index >= 0 ? index : position
            }),
            totalRows: size,
            summary: summaryPayload.summary,
            summaryScope: summaryPayload.summaryScope
          }
          pushQueryTraceLog({
            source: 'simple',
            startRow: safeStart,
            endRow: safeEnd,
            totalRows: result.totalRows,
            durationMs: nowMs() - queryStartedAt,
            fromCache: false,
            quickFilterText: quickFilterQuery,
            sortCount: effectiveSortModel.length,
            filterCount: effectiveFilterModel.length
          })
          return result
        }
      }

      const allowWorkerQuery = true
      const queryKey = JSON.stringify({
        size,
        sortModel: effectiveSortModel,
        filterModel: effectiveFilterModel,
        quickFilterText: quickFilterQuery,
        fields
      })

      if (cachedQueryKey !== queryKey) {
        cachedQueryKey = queryKey
        cachedIndices = null
      }

      if (allowWorkerQuery) {
        const workerQueryKey = `${queryKey}::${safeStart}:${safeEnd}`
        const workerRequest = requestServerQuery({
          queryKey,
          size,
          startRow: safeStart,
          endRow: safeEnd,
          sortModel: effectiveSortModel,
          filterModel: effectiveFilterModel,
          quickFilterText: quickFilterQuery,
          fields,
          includeSummary: shouldIncludeSummary,
          summaryFields: requestedSummaryFields,
          dedupeKey: workerQueryKey
        })

        if (workerRequest) {
          try {
            const workerResult = await workerRequest
            const summaryPayload = workerResult.summary
              ? {
                summary: workerResult.summary,
                summaryScope: workerResult.summaryScope || 'loaded'
              }
              : buildSummaryPayload(workerResult.totalRows, hasFilterOrQuick ? null : null, hasFilterOrQuick ? 'loaded' : 'full')
            const result = {
              rows: buildRowsByIndices(workerResult.indices),
              totalRows: workerResult.totalRows,
              summary: summaryPayload.summary,
              summaryScope: summaryPayload.summaryScope
            }
            pushQueryTraceLog({
              source: 'worker',
              startRow: safeStart,
              endRow: safeEnd,
              totalRows: result.totalRows,
              durationMs: nowMs() - queryStartedAt,
              fromCache: workerResult.fromCache,
              quickFilterText: quickFilterQuery,
              sortCount: effectiveSortModel.length,
              filterCount: effectiveFilterModel.length,
              workerStages: workerResult.timings
            })
            return result
          } catch {
            serverQueryMetrics.value = {
              ...serverQueryMetrics.value,
              workerFallbacks: serverQueryMetrics.value.workerFallbacks + 1
            }
          }
        }
      }

      if (!cachedIndices) {
        const matched: number[] = hasFilterOrQuick ? [] : Array.from({ length: size }, (_, index) => index)

        if (hasFilterOrQuick) {
          for (let start = 0; start < size; start += FILTER_SCAN_CHUNK) {
            const end = Math.min(size, start + FILTER_SCAN_CHUNK)

            for (let index = start; index < end; index += 1) {
              if (!rowMatchesFilters(index, effectiveFilterModel)) {
                continue
              }
              if (!rowMatchesQuickFilter(index, quickFilterQuery, fields)) {
                continue
              }
              matched.push(index)
            }

            await new Promise<void>((resolve) => {
              setTimeout(resolve, 0)
            })
          }
        }

        if (effectiveSortModel.length > 0) {
          matched.sort((left, right) => compareBySortModel(left, right, effectiveSortModel))
        }

        cachedIndices = matched
      }

      const indicesSlice = cachedIndices.slice(safeStart, safeEnd)
      const summaryPayload = buildSummaryPayload(cachedIndices.length, cachedIndices, shouldIncludeSummary ? 'full' : 'loaded')
      const result = {
        rows: buildRowsByIndices(indicesSlice),
        totalRows: cachedIndices.length,
        summary: summaryPayload.summary,
        summaryScope: summaryPayload.summaryScope
      }
      pushQueryTraceLog({
        source: 'fallback',
        startRow: safeStart,
        endRow: safeEnd,
        totalRows: result.totalRows,
        durationMs: nowMs() - queryStartedAt,
        fromCache: false,
        quickFilterText: quickFilterQuery,
        sortCount: effectiveSortModel.length,
        filterCount: effectiveFilterModel.length
      })
      return result
    },
    updateRow: async ({ rowId, data }) => {
      serverMutationMetrics.value = {
        ...serverMutationMetrics.value,
        updateCalls: serverMutationMetrics.value.updateCalls + 1
      }
      const numericRowId = Number(rowId)
      if (!Number.isFinite(numericRowId) || !data || typeof data !== 'object') {
        return
      }

      const state = serverMutationState.value
      const patch = { ...data }
      delete patch.id
      if (Object.keys(patch).length === 0) {
        return
      }

      const prependedIndex = state.prependedRows.findIndex(row => Number(row?.id) === numericRowId)
      if (prependedIndex >= 0) {
        const nextRows = [...state.prependedRows]
        nextRows[prependedIndex] = {
          ...nextRows[prependedIndex],
          ...patch
        }
        serverMutationState.value = {
          ...state,
          prependedRows: nextRows
        }
        return
      }

      const appendedIndex = state.appendedRows.findIndex(row => Number(row?.id) === numericRowId)
      if (appendedIndex >= 0) {
        const nextRows = [...state.appendedRows]
        nextRows[appendedIndex] = {
          ...nextRows[appendedIndex],
          ...patch
        }
        serverMutationState.value = {
          ...state,
          appendedRows: nextRows
        }
        return
      }

      if (numericRowId < 1 || numericRowId > state.baseSize || state.removedBaseRowIds.has(numericRowId)) {
        return
      }

      const nextOverrides = new Map(state.overrides)
      nextOverrides.set(numericRowId, {
        ...(nextOverrides.get(numericRowId) || {}),
        ...patch
      })
      serverMutationState.value = {
        ...state,
        overrides: nextOverrides
      }
    },
    removeRow: async ({ rowId }) => {
      serverMutationMetrics.value = {
        ...serverMutationMetrics.value,
        removeCalls: serverMutationMetrics.value.removeCalls + 1
      }
      const numericRowId = Number(rowId)
      if (!Number.isFinite(numericRowId)) {
        return
      }

      const state = serverMutationState.value
      const nextPrependedRows = state.prependedRows.filter(row => Number(row?.id) !== numericRowId)
      if (nextPrependedRows.length !== state.prependedRows.length) {
        const nextState = {
          ...state,
          prependedRows: nextPrependedRows
        }
        serverMutationState.value = nextState
        syncServerTotalRowsFromState(nextState)
        return
      }

      const nextAppendedRows = state.appendedRows.filter(row => Number(row?.id) !== numericRowId)
      if (nextAppendedRows.length !== state.appendedRows.length) {
        const nextState = {
          ...state,
          appendedRows: nextAppendedRows
        }
        serverMutationState.value = nextState
        syncServerTotalRowsFromState(nextState)
        return
      }

      if (numericRowId < 1 || numericRowId > state.baseSize || state.removedBaseRowIds.has(numericRowId)) {
        return
      }

      const nextOverrides = new Map(state.overrides)
      nextOverrides.delete(numericRowId)
      const nextRemoved = new Set(state.removedBaseRowIds)
      nextRemoved.add(numericRowId)
      const nextState = {
        ...state,
        overrides: nextOverrides,
        removedBaseRowIds: nextRemoved
      }
      serverMutationState.value = nextState
      syncServerTotalRowsFromState(nextState)
    },
    addRow: async ({ data, index }) => {
      serverMutationMetrics.value = {
        ...serverMutationMetrics.value,
        addCalls: serverMutationMetrics.value.addCalls + 1
      }
      const state = serverMutationState.value
      const requestedId = Number(data?.id)
      const nextRowId = Number.isFinite(requestedId) && !resolveMutatedRowById(requestedId)
        ? requestedId
        : state.nextAddedRowId
      const nextRow = {
        ...createServerDemoInsertedRow(nextRowId, metricColumns),
        ...(data && typeof data === 'object' ? data : {}),
        id: nextRowId
      }

      const shouldPrepend = typeof index === 'number' ? index <= 0 : false
      const nextState = shouldPrepend
        ? {
          ...state,
          nextAddedRowId: Math.max(state.nextAddedRowId, nextRowId + 1),
          prependedRows: [nextRow, ...state.prependedRows]
        }
        : {
          ...state,
          nextAddedRowId: Math.max(state.nextAddedRowId, nextRowId + 1),
          appendedRows: [...state.appendedRows, nextRow]
        }

      serverMutationState.value = nextState
      syncServerTotalRowsFromState(nextState)
    }
  }
}

const serverDatasource = computed<ServerSideDatasource | undefined>(() => {
  if (rowModelType.value !== 'server') {
    return undefined
  }
  return createServerDatasource(serverBaseRowCount.value)
})

const buildProgressText = computed(() => {
  if (!buildingRows.value || buildProgressTotal.value <= 0) {
    return ''
  }
  const percent = Math.floor((buildProgressCurrent.value / buildProgressTotal.value) * 100)
  return `${buildProgressCurrent.value}/${buildProgressTotal.value} (${percent}%)`
})

const rangeChartStatusText = computed(() => {
  const retainedCandidate = displayedRangeChartCandidate.value
  const activeCandidate = retainedCandidate || rangeChartCandidate.value
  if (activeCandidate) {
    const categoryColumn = activeCandidate.columns.find(column => column.field === activeCandidate.categoryField)
    const categoryLabel = categoryColumn?.header || activeCandidate.categoryField
    if (chartSource.value === 'pivot') {
      return `透视图表：类目列 ${categoryLabel}；数值列 ${activeCandidate.valueFields.length} 个。仅客户端透视数据可用。`
    }
    const isRetainedChart = !!retainedCandidate && retainedCandidate !== rangeChartCandidate.value
    if (rangeChartSelectionState.value === 'invalid' && isRetainedChart) {
      return `当前选区暂不满足“至少 1 个类目列 + 1 个数值列”；已保留上一次图表（类目列：${categoryLabel}）。请重新框选后右键重建。`
    }
    if (rangeChartSelectionState.value === 'empty' && rangeChartOpen.value && isRetainedChart) {
      return `当前未选中范围；已保留上一次图表（类目列：${categoryLabel}）。请重新框选后右键重建。`
    }
    return `类目列：${categoryLabel}；数值列 ${activeCandidate.valueFields.length} 个。请重新框选后右键重建图表。`
  }
  if (rangeChartSelectionState.value === 'invalid') {
    return '当前选区不满足“至少 1 个类目列 + 1 个数值列”，无法生成图表。'
  }
  return '框选包含至少 1 个类目列和 1 个数值列的单元格区域后，可生成范围图表。'
})

const getRangeChartContextMenuItems = (context: GridContextMenuContext): GridCustomContextMenuItem[] => {
  const candidate = buildRangeChartCandidate(context.selectedRangeData)
  const items: GridCustomContextMenuItem[] = []
  if (candidate) {
    items.push({
      key: 'open-range-chart',
      label: rangeChartOpen.value ? '重建范围图表' : '打开范围图表'
    })
  }

  if (buildPivotChartCandidateFromGrid()) {
    items.push({
      key: 'open-pivot-chart',
      label: rangeChartOpen.value ? '重建透视图表' : '打开透视图表'
    })
  }

  return items
}

const destroyRangeChart = () => {
  rangeChartHandle?.destroy()
  rangeChartHandle = null
  if (rangeChartContainerRef.value) {
    rangeChartContainerRef.value.innerHTML = ''
  }
}

const resetRangeChartToolbarTracking = () => {
  rangeChartToolbarState.value = {
    resetZoomCount: 0,
    downloadCount: 0,
    lastDownloadFilename: '',
    lastDownloadType: ''
  }
}

const waitForNextFrame = () => {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve())
      return
    }
    setTimeout(() => resolve(), 16)
  })
}

const buildRangeChartCandidate = (selectedRangeData: GridSelectedRangeData | null): RangeChartCandidate | null => {
  if (!selectedRangeData || selectedRangeData.columns.length === 0 || selectedRangeData.rows.length === 0) {
    return null
  }

  const categoryColumn = selectedRangeData.columns.find(column => column.type !== 'number')
  if (!categoryColumn) {
    return null
  }

  const valueColumns = selectedRangeData.columns.filter((column) => {
    return column.field !== categoryColumn.field && column.type === 'number'
  })
  if (valueColumns.length === 0) {
    return null
  }

  return {
    columns: selectedRangeData.columns.map(column => ({
      field: column.field,
      header: column.header
    })),
    rows: selectedRangeData.rows.map((row) => {
      const nextRow: Record<string, any> = {}
      selectedRangeData.fieldOrder.forEach((field) => {
        nextRow[field] = row?.[field]
      })
      return nextRow
    }),
    categoryField: categoryColumn.field,
    valueFields: valueColumns.map(column => column.field)
  }
}

const buildPivotChartCandidate = (data: GridPivotChartData | null | undefined): RangeChartCandidate | null => {
  const candidate = buildGridPivotChartCandidate(data
    ? {
        columns: data.columns,
        rows: data.rows
      }
    : null)
  return candidate
}

const buildPivotChartCandidateFromGrid = (): RangeChartCandidate | null => {
  return buildPivotChartCandidate(gridRef.value?.getPivotChartData?.() ?? null)
}

const isSameRangeChartCandidate = (
  left: RangeChartCandidate | null | undefined,
  right: RangeChartCandidate | null | undefined
) => {
  if (left === right) {
    return true
  }
  if (!left || !right) {
    return false
  }
  if (left.categoryField !== right.categoryField) {
    return false
  }
  if (left.columns.length !== right.columns.length || left.valueFields.length !== right.valueFields.length || left.rows.length !== right.rows.length) {
    return false
  }

  for (let index = 0; index < left.columns.length; index += 1) {
    const leftColumn = left.columns[index]
    const rightColumn = right.columns[index]
    if (leftColumn.field !== rightColumn.field || leftColumn.header !== rightColumn.header) {
      return false
    }
  }

  for (let index = 0; index < left.valueFields.length; index += 1) {
    if (left.valueFields[index] !== right.valueFields[index]) {
      return false
    }
  }

  const fields = left.columns.map(column => column.field)
  for (let rowIndex = 0; rowIndex < left.rows.length; rowIndex += 1) {
    const leftRow = left.rows[rowIndex] || {}
    const rightRow = right.rows[rowIndex] || {}
    for (const field of fields) {
      if (leftRow[field] !== rightRow[field]) {
        return false
      }
    }
  }

  return true
}

const renderRangeChart = (candidateOverride?: RangeChartCandidate | null) => {
  const candidate = candidateOverride || displayedRangeChartCandidate.value || rangeChartCandidate.value
  const container = rangeChartContainerRef.value
  if (!rangeChartOpen.value || !candidate || !container) {
    return
  }

  destroyRangeChart()
  resetRangeChartToolbarTracking()
  displayedRangeChartCandidate.value = candidate
  rangeChartHandle = createGridRangeChart({
    columns: candidate.columns,
    categoryField: candidate.categoryField,
    valueFields: candidate.valueFields,
    data: candidate.rows,
    options: {
      container,
      type: rangeChartType.value,
      title: chartSource.value === 'pivot' ? '当前透视图表' : '当前选区图表',
      toolbar: {
        enabled: true,
        showResetZoom: true,
        showExportPng: true,
        showExportSvg: true,
        pngFilename: 'zan-grid-range-chart.png',
        svgFilename: 'zan-grid-range-chart.svg',
        onResetZoom: () => {
          rangeChartToolbarState.value = {
            ...rangeChartToolbarState.value,
            resetZoomCount: rangeChartToolbarState.value.resetZoomCount + 1
          }
        },
        onDownload: ({ filename, type }) => {
          rangeChartToolbarState.value = {
            ...rangeChartToolbarState.value,
            downloadCount: rangeChartToolbarState.value.downloadCount + 1,
            lastDownloadFilename: filename,
            lastDownloadType: type
          }
        }
      },
      emptyState: {
        text: '当前选区暂无可绘制数据'
      }
    }
  })
}

const closeRangeChart = () => {
  rangeChartOpen.value = false
  displayedRangeChartCandidate.value = null
  chartSource.value = 'range'
  destroyRangeChart()
}

const handleRangeChartLayerOpened = async () => {
  if (!rangeChartOpen.value || !displayedRangeChartCandidate.value) {
    return
  }
  await nextTick()
  await waitForNextFrame()
  renderRangeChart()
  await waitForNextFrame()
  renderRangeChart()
}

const syncRangeChartState = async () => {
  if (chartSource.value === 'pivot') {
    const pivotCandidate = buildPivotChartCandidateFromGrid()
    if (!pivotCandidate) {
      closeRangeChart()
      return
    }
    const candidateChanged = !isSameRangeChartCandidate(pivotCandidate, rangeChartCandidate.value)
    rangeChartCandidate.value = pivotCandidate
    rangeChartSelectionState.value = 'ready'
    if (rangeChartOpen.value && candidateChanged) {
      await nextTick()
      renderRangeChart(pivotCandidate)
    }
    return
  }

  const selectedRangeData = gridRef.value?.getSelectedRangeData?.() ?? null
  const nextCandidate = buildRangeChartCandidate(selectedRangeData)
  const candidateChanged = !isSameRangeChartCandidate(nextCandidate, rangeChartCandidate.value)

  if (!nextCandidate && selectedRangeData && pointerPressed.value && rangeChartOpen.value) {
    return
  }

  rangeChartCandidate.value = nextCandidate
  rangeChartSelectionState.value = selectedRangeData
    ? (nextCandidate ? 'ready' : 'invalid')
    : 'empty'

  if (!nextCandidate) {
    if (!rangeChartOpen.value) {
      displayedRangeChartCandidate.value = null
    }
    return
  }

  if (rangeChartOpen.value && candidateChanged) {
    await nextTick()
    renderRangeChart(nextCandidate)
  }
}

const openRangeChart = async (candidateOverride?: RangeChartCandidate | null) => {
  const candidate = candidateOverride || rangeChartCandidate.value
  if (!candidate) {
    return
  }
  chartSource.value = 'range'
  rangeChartCandidate.value = candidate
  displayedRangeChartCandidate.value = candidate
  rangeChartSelectionState.value = 'ready'
  rangeChartOpen.value = true
}

const openPivotChart = async (candidateOverride?: RangeChartCandidate | null) => {
  const candidate = candidateOverride || buildPivotChartCandidateFromGrid()
  if (!candidate) {
    return
  }
  chartSource.value = 'pivot'
  rangeChartCandidate.value = candidate
  displayedRangeChartCandidate.value = candidate
  rangeChartSelectionState.value = 'ready'
  rangeChartOpen.value = true
}

const setRangeChartType = (type: 'bar' | 'line' | 'area' | 'combo') => {
  if (rangeChartType.value === type) {
    return
  }
  rangeChartType.value = type
}

const handleRangeChartContextMenuClick = (key: string, context: GridContextMenuContext) => {
  if (key === 'open-pivot-chart') {
    const candidate = buildPivotChartCandidateFromGrid()
    if (!candidate) {
      return
    }
    void openPivotChart(candidate)
    return
  }

  if (key !== 'open-range-chart') {
    return
  }

  const candidate = buildRangeChartCandidate(context.selectedRangeData)
  if (!candidate) {
    return
  }
  void openRangeChart(candidate)
}

const onSelectionChange = (selectedRows: any[]) => {
  selectedCount.value = gridRef.value?.getSelectedRowCount?.() ?? selectedRows.length
  void syncRangeChartState()
}

const onRangeSelectionChange = () => {
  void syncRangeChartState()
}

const findActive = () => {
  gridRef.value?.find('启用', 1)
}

const cloneGridState = (state: GridState): GridState => {
  return JSON.parse(JSON.stringify(state)) as GridState
}

const saveGridState = () => {
  const state = gridRef.value?.getState?.()
  savedGridState.value = state ? cloneGridState(state) : null
}

const restoreGridState = async () => {
  if (!savedGridState.value) {
    return
  }
  defaultClientGroupFields.value = [...(savedGridState.value.rowGroupFields || [])]
  demoPivotFields.value = [...(savedGridState.value.pivotFields || [])]
  await nextTick()
  gridRef.value?.applyState?.(cloneGridState(savedGridState.value))
  quickFilterText.value = savedGridState.value.quickFilterText || ''
  await nextTick()
}

const clearSavedGridState = () => {
  savedGridState.value = null
}

const handleTreeDemoSelectionChange = (selectedRows: any[]) => {
  treeDemoVisibleRows.value = selectedRows
  if (!savedTreeDemoState.value) {
    savedTreeDemoState.value = cloneGridState(treeDemoGridRef.value?.getState?.() || {
      columns: [],
      sortModel: [],
      filterModel: [],
      quickFilterText: '',
      selection: { selectedRowIds: [] }
    } as GridState)
  }
}

const restoreTreeDemoState = async () => {
  if (!savedTreeDemoState.value) {
    return
  }
  treeDemoManualExpandedIds.value = [...(savedTreeDemoState.value.expandedTreeRowIds || [])]
  treeDemoGridRef.value?.applyState?.(cloneGridState(savedTreeDemoState.value))
  treeDemoQuickFilterText.value = savedTreeDemoState.value.quickFilterText || ''
  await nextTick()
}

const expandAllTreeDemoRows = () => {
  const nextExpandedIds: Array<string | number> = []
  const walk = (nodes: any[]) => {
    nodes.forEach((node) => {
      treeDemoGridRef.value?.expandTreeRow?.(node.id)
      nextExpandedIds.push(node.id)
      if (Array.isArray(node?.children) && node.children.length > 0) {
        walk(node.children)
      }
    })
  }
  walk(treeDemoRows.value)
  treeDemoManualExpandedIds.value = nextExpandedIds
}

const collapseAllTreeDemoRows = () => {
  const walk = (nodes: any[]) => {
    nodes.forEach((node) => {
      treeDemoGridRef.value?.collapseTreeRow?.(node.id)
      if (Array.isArray(node?.children) && node.children.length > 0) {
        walk(node.children)
      }
    })
  }
  walk(treeDemoRows.value)
  treeDemoManualExpandedIds.value = []
}

const restoreDetailDemoState = async () => {
  if (!savedDetailDemoState.value) {
    return
  }
  detailDemoManualExpandedIds.value = [...(savedDetailDemoState.value.expandedDetailRowIds || [])]
  detailDemoGridRef.value?.applyState?.(cloneGridState(savedDetailDemoState.value))
  await nextTick()
}

const expandFirstDetailDemoRow = () => {
  const firstId = detailDemoRows.value[0]?.id
  if (!firstId) {
    return
  }
  detailDemoGridRef.value?.expandDetailRow?.(firstId)
  detailDemoManualExpandedIds.value = [firstId]
}

const collapseAllDetailDemoRows = () => {
  detailDemoRows.value.forEach((row) => {
    detailDemoGridRef.value?.collapseDetailRow?.(row.id)
  })
  detailDemoManualExpandedIds.value = []
}

const randomUpdate = () => {
  if (rowModelType.value === 'server' || rows.value.length === 0) {
    return
  }

  const id = Math.floor(Math.random() * rows.value.length) + 1
  const nextStatus = statuses[Math.floor(Math.random() * statuses.length)]
  const nextScore = Math.floor(Math.random() * 1000)
  gridRef.value?.updateRow(id, {
    status: nextStatus,
    score: nextScore
  })
}

const togglePivotMode = () => {
  if (!canUseDemoPivot.value) {
    return
  }
  setPivotEnabled(demoPivotFields.value.length === 0)
}

const togglePivotField = () => {
  selectPivotField(activeDemoPivotField.value === 'status' ? 'country' : 'status')
}

const setPivotEnabled = (enabled: boolean) => {
  if (!canUseDemoPivot.value) {
    demoPivotFields.value = []
    return
  }
  demoPivotFields.value = enabled ? [activeDemoPivotField.value] : []
}

const selectPivotField = (field: 'status' | 'country') => {
  lastClientPivotField.value = field
  if (!canUseDemoPivot.value) {
    return
  }
  demoPivotFields.value = [field]
}

const updateFirstServerRow = () => {
  if (rowModelType.value !== 'server') {
    return
  }

  const firstRow = gridRef.value?.getRows?.()?.[0]
  const targetId = Number(firstRow?.id || 1)
  gridRef.value?.updateRow(targetId, {
    country: 'JP',
    status: '暂停',
    score: 888,
    total: 898
  })
}

const prependServerRow = () => {
  if (rowModelType.value !== 'server') {
    return
  }

  const nextRowId = serverMutationState.value.nextAddedRowId
  gridRef.value?.addRow(createServerDemoInsertedRow(nextRowId, getExtraColumnsForSize(rowMode.value)), 0)
}

const removeFirstServerRow = () => {
  if (rowModelType.value !== 'server') {
    return
  }

  const firstRow = gridRef.value?.getRows?.()?.[0]
  if (!firstRow) {
    return
  }

  gridRef.value?.removeRow(firstRow.id)
}

const refreshServerGrid = () => {
  if (rowModelType.value !== 'server') {
    return
  }

  gridRef.value?.refreshServerData?.({ resetViewport: false })
}

const resetServerDemoState = () => {
  if (rowModelType.value !== 'server') {
    return
  }

  resetMutableServerDataset(serverBaseRowCount.value)
  gridRef.value?.refreshServerData?.({ resetViewport: false })
}

const stressSortPatterns: SortModelItem[][] = [
  [{ field: 'id', sort: 'desc' }],
  [{ field: 'name', sort: 'asc' }],
  [{ field: 'score', sort: 'desc' }],
  []
]

const stressFilterPatterns: string[] = ['', '启用', '暂停', 'US', '用户 999']

const clearStressTimer = () => {
  if (stressTimer) {
    clearTimeout(stressTimer)
    stressTimer = null
  }
}

const stopStressScenario = () => {
  stressRunning.value = false
  clearStressTimer()
}

const scheduleStressStep = () => {
  clearStressTimer()
  stressTimer = setTimeout(() => {
    void runStressStep()
  }, STRESS_STEP_MS)
}

const runStressStep = async () => {
  if (!stressRunning.value) {
    return
  }

  const elapsed = Date.now() - stressStartedAt.value
  if (elapsed >= STRESS_DURATION_MS) {
    stopStressScenario()
    return
  }

  stressTick.value += 1
  const step = stressTick.value
  const profile = stressProfile.value
  const runSort = profile !== 'scroll'
  const runFilter = profile !== 'scroll'
  const runScroll = profile !== 'filterSort'

  if (rowModelType.value === 'server' && runSort) {
    const sortModel = stressSortPatterns[step % stressSortPatterns.length]
    gridRef.value?.setSortModel(sortModel)

    if (runFilter && step % 2 === 0) {
      const quick = stressFilterPatterns[step % stressFilterPatterns.length]
      quickFilterText.value = quick
      gridRef.value?.setQuickFilter(quick)
    }
  }

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })

  const body = document.querySelector('.zan-grid-body') as HTMLElement | null
  if (body && runScroll) {
    const horizontalMax = Math.max(0, body.scrollWidth - body.clientWidth)
    const verticalMax = Math.max(0, body.scrollHeight - body.clientHeight)
    const verticalTarget = step % 2 === 0 ? verticalMax : Math.max(0, Math.floor(verticalMax * 0.2))
    const horizontalTarget = step % 3 === 0 ? horizontalMax : Math.max(0, Math.floor(horizontalMax * 0.45))
    body.scrollTop = verticalTarget
    body.scrollLeft = horizontalTarget
    body.dispatchEvent(new Event('scroll'))
  }

  scheduleStressStep()
}

const toggleStressScenario = () => {
  if (stressRunning.value) {
    stopStressScenario()
    return
  }

  stressRunning.value = true
  stressStartedAt.value = Date.now()
  stressTick.value = 0

  if (rowModelType.value === 'server') {
    quickFilterText.value = ''
    gridRef.value?.setQuickFilter('')
    gridRef.value?.setSortModel([])
  }

  resetServerQueryMetrics()

  void runStressStep()
}

const applyRowMode = async (size: 3000 | 30000 | 100000 | 1000000) => {
  if (rowMode.value === size && rows.value.length === size) {
    return
  }

  const start = Date.now()
  buildVersion += 1
  const currentBuildVersion = buildVersion
  buildingRows.value = true
  rowMode.value = size
  buildProgressCurrent.value = 0
  buildProgressTotal.value = size
  quickFilterText.value = ''
  selectedCount.value = 0
  demoPivotFields.value = []
  closeRangeChart()

  if (size >= 100000) {
    rows.value = []
    resetMutableServerDataset(size)
    lastBuildMs.value = Date.now() - start
    buildingRows.value = false
    await nextTick()
    await syncRangeChartState()
    return
  }

  const modeExtraColumns = getExtraColumnsForSize(size)

  const nextRows = await chunkBuildRows(size, modeExtraColumns, (built, total) => {
    if (currentBuildVersion !== buildVersion) {
      return
    }
    buildProgressCurrent.value = built
    buildProgressTotal.value = total
  })

  if (currentBuildVersion !== buildVersion) {
    return
  }

  rows.value = nextRows
  lastBuildMs.value = Date.now() - start
  buildingRows.value = false
  await nextTick()
  await syncRangeChartState()
}

void gridRef
</script>

<style scoped>
.demo-shell {
  max-width: 1200px;
  margin: 0 auto;
}

.demo-scope-note {
  margin: -4px 0 14px;
  padding: 8px 10px;
  border: 1px solid #fde68a;
  border-radius: 8px;
  background: #fffbeb;
  color: #92400e;
  font-size: 12px;
  line-height: 1.5;
}

.demo-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 10px;
}

.mode-switch {
  display: inline-flex;
  gap: 6px;
}

.stress-switch {
  display: inline-flex;
  gap: 6px;
}

.mode-switch > button.is-active {
  color: #1d4ed8;
  border-color: #60a5fa;
  background: #eff6ff;
}

.stress-switch > button.is-active {
  color: #1d4ed8;
  border-color: #60a5fa;
  background: #eff6ff;
}

.demo-toolbar > button.is-active {
  color: #1d4ed8;
  border-color: #60a5fa;
  background: #eff6ff;
}

.demo-toolbar input,
.demo-toolbar select {
  width: 320px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 13px;
  background: #fff;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  border: 0;
}

.demo-pivot-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0 0 14px;
  padding: 16px 18px;
  border: 1px solid #d7e0ea;
  border-radius: 14px;
  background:
    linear-gradient(135deg, rgba(230, 244, 255, 0.92), rgba(255, 255, 255, 0.98)),
    #ffffff;
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.06);
}

.demo-pivot-panel__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.demo-pivot-panel__header strong {
  display: block;
  margin-bottom: 4px;
  color: #0f172a;
  font-size: 15px;
}

.demo-pivot-panel__header p {
  margin: 0;
  color: #475569;
  font-size: 12px;
  line-height: 1.5;
}

.demo-pivot-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid #bfdbfe;
  color: #1e3a8a;
  font-size: 12px;
  font-weight: 600;
}

.demo-pivot-toggle.is-disabled {
  opacity: 0.65;
}

.demo-pivot-panel__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.demo-pivot-field-group {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px;
}

.demo-pivot-field-chip {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.94);
  color: #0f172a;
  text-align: left;
  transition: border-color 120ms ease, background 120ms ease, box-shadow 120ms ease, transform 120ms ease;
}

.demo-pivot-field-chip small {
  color: #64748b;
  line-height: 1.45;
}

.demo-pivot-field-chip:hover:not(.is-disabled) {
  border-color: #60a5fa;
  box-shadow: 0 8px 18px rgba(37, 99, 235, 0.12);
  transform: translateY(-1px);
}

.demo-pivot-field-chip.is-active {
  border-color: #2563eb;
  background: linear-gradient(135deg, rgba(219, 234, 254, 0.96), rgba(239, 246, 255, 0.98));
  box-shadow: 0 10px 20px rgba(37, 99, 235, 0.14);
}

.demo-pivot-field-chip.is-disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.demo-pivot-panel__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  color: #334155;
  font-size: 12px;
}

.demo-pivot-panel__hint {
  color: #b45309;
}

.demo-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin: 0 0 10px;
  color: #4b5563;
  font-size: 12px;
}

.demo-feature-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 16px;
  margin-top: 18px;
}

.demo-feature-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid #dbe3ee;
  border-radius: 12px;
  background: linear-gradient(180deg, #fcfdff 0%, #f7fbff 100%);
}

.demo-feature-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.demo-feature-header h2 {
  margin: 0 0 4px;
  font-size: 16px;
  line-height: 1.3;
  color: #111827;
}

.demo-feature-header p {
  margin: 0;
  color: #4b5563;
  font-size: 12px;
  line-height: 1.5;
}

.demo-feature-actions,
.demo-feature-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.demo-feature-toolbar--stacked {
  align-items: flex-start;
}

.demo-feature-tag {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid #d7e0ea;
  border-radius: 999px;
  background: #ffffff;
  color: #475569;
  font-size: 12px;
  line-height: 1.4;
}

.demo-feature-toolbar input {
  width: min(320px, 100%);
  border: 1px solid #d1d5db;
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 13px;
  background: #fff;
}

@media (max-width: 720px) {
  .demo-pivot-panel {
    padding: 14px;
  }

  .demo-pivot-panel__header {
    flex-direction: column;
  }

  .demo-pivot-toggle {
    width: 100%;
    justify-content: space-between;
  }
}

.demo-range-chart-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  box-sizing: border-box;
  padding: 10px 12px 12px;
  background: #ffffff;
}

.demo-range-chart-panel-status {
  margin: 0;
  margin-bottom: 8px;
  color: #4b5563;
  font-size: 12px;
}

.demo-range-chart-panel-toolbar {
  display: inline-flex;
  gap: 6px;
}

.demo-range-chart-panel-toolbar > button {
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  background: #ffffff;
  color: #374151;
  font-size: 12px;
  line-height: 1;
}

.demo-range-chart-panel-toolbar > button:hover {
  border-color: #93c5fd;
  background: #eff6ff;
  color: #1d4ed8;
}

.demo-range-chart-panel-toolbar > button.is-active {
  color: #1d4ed8;
  border-color: #60a5fa;
  background: #eff6ff;
}

.demo-chart-canvas {
  flex: 1 1 auto;
  min-height: 0;
  margin-top: 12px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
  overflow: hidden;
}

:global(.zan-grid-demo-range-chart-layer .zan-layer-content.zan-grid-demo-range-chart-content) {
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  padding: 0 !important;
  overflow: hidden !important;
}

:global(.zan-grid-demo-range-chart-layer.zan-grid-demo-range-chart-layer--drag-through) {
  pointer-events: none !important;
}

:global(.zan-grid-demo-range-chart-layer .slot-fragment) {
  height: 100%;
}

.demo-trace {
  margin: 0 0 10px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fafafa;
}

.demo-trace-header {
  padding: 6px 10px;
  border-bottom: 1px solid #e5e7eb;
  font-size: 12px;
  color: #111827;
}

.demo-trace-list {
  max-height: 140px;
  overflow: auto;
  padding: 6px 10px;
}

.demo-trace-item {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace;
  font-size: 11px;
  line-height: 1.5;
  color: #374151;
}

.baseline-delta {
  font-weight: 600;
}

.baseline-delta.is-better {
  color: #15803d;
}

.baseline-delta.is-worse {
  color: #b91c1c;
}

.baseline-delta.is-neutral {
  color: #6b7280;
}

.baseline-error {
  color: #b91c1c;
}

h1 {
  margin: 0 0 6px;
}

p {
  margin: 0 0 16px;
  color: #4b5563;
}
</style>

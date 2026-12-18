# Zan Grid 客户端企业版开发计划

## 1. 背景描述

当前版本只做客户端实用企业版，不扩展 Server Row Model。

`rowModelType="server"`、`serverDatasource` 等历史入口先冻结保留，避免破坏已有调用；本阶段不新增服务端分组、服务端透视、服务端聚合、服务端全量导出，也不把 server 场景纳入验收标准。

开发目标：

- 对标 AG Grid Enterprise 的高频客户端能力，而不是完整复制 AG Grid 全量生态。
- 优先补齐 UI 骨架、Advanced/Multi Filter、编辑事务、行拖拽、导出、图表和稳定性。
- 保持现有 API 尽量兼容，新能力通过可选字段扩展。
- 避免继续把所有逻辑堆进 `Grid.vue`；新增能力必须同步拆分到 composable 或 utils。

## 2. 系统架构与开发流程

```mermaid
flowchart TD
  A["Phase 0: 基线冻结"] --> B["Phase 1: UI 骨架"]
  B --> C["Phase 2: 客户端核心能力"]
  C --> D["Phase 3: 交互稳定性"]
  D --> E["Phase 4: 分析输出"]
  E --> F["Phase 5: 清理验收"]

  A1["能力矩阵 / server 冻结 / README 边界"] --> A
  B1["toolbar / sideBar / statusBar / menus 可配置"] --> B
  C1["Advanced Filter / batch edit / undo redo"] --> C
  D1["managed row drag / range clipboard fill 回归"] --> D
  E1["Excel 增强 / linked chart / sparklines"] --> E
  F1["拆分 Grid.vue / 全量回归 / 文档清理"] --> F
```

执行纪律：

- 必须按 Phase 顺序开发；当前 Phase 未满足完成判定，不进入下一 Phase。
- 每个 Phase 先做结构和类型，再做行为，再补测试和文档。
- 每个 Phase 完成后检查 `git diff`，只提交本 Phase 相关改动。
- 不做 server 新能力；发现 server 相关需求时单独建后续计划，不混入本阶段。

## 3. 数据结构定义

### 3.0 当前能力矩阵

| 能力域 | 当前状态 | 本阶段处理 |
| --- | --- | --- |
| 客户端行模型 | 已支持基础排序、筛选、分组、透视、虚拟滚动 | 继续增强，作为唯一生产主线 |
| 列系统 | 已支持显示/隐藏、拖拽排序、固定列、列宽调整、状态恢复 | Phase 1/3 回归并补配置入口 |
| 筛选 | 已支持快速筛选、文本/数字/日期/集合筛选 | Phase 2 补 Advanced/Multi Filter |
| 编辑 | 已支持单元格编辑、粘贴、填充 | Phase 2 恢复 undo/redo 与 batch edit |
| 行拖拽 | 已支持受限客户端重排 | Phase 3 改为 managed 即时重排并收紧启用条件 |
| 导出 | 已支持 CSV / 基础 Excel | Phase 4 增强 Excel 结构和类型 |
| 图表 | 已有 range chart 适配基础 | Phase 4 补 linked range chart / pivot chart / sparklines |
| Server Row Model | 历史实验入口存在 | 本阶段冻结，不新增、不纳入验收 |
| `Grid.vue` 结构 | 单文件承载大量逻辑 | Phase 5 拆分，新增能力不得继续堆入主体文件 |

### 3.0.1 Phase 0 模块边界清单

后续拆分目标：

- `useGridToolbar`：toolbar、sideBar、statusBar 配置解析和显示状态。
- `useGridAdvancedFilter`：Advanced/Multi Filter 类型、执行器、状态同步。
- `useGridEditHistory`：普通编辑、undo/redo、batch edit 事务。
- `useGridRowDrag`：managed row drag 状态、启用条件、即时重排行为。
- `useGridMenus`：column menu、header action menu、context menu 默认项和自定义项合并。
- `useGridExport`：CSV/Excel 入参解析、列组、冻结表头、类型输出。

边界要求：

- 业务行为进入 composable 或 utils；`Grid.vue` 保留模板编排、props/emit 绑定和最小 glue code。
- server 历史逻辑不继续扩展；若未来要删除或重启 server 能力，另起计划。

### 3.1 UI 配置

```ts
export interface GridToolbarConfig {
  enabled?: boolean
  panels?: Array<'columns' | 'filters' | 'groups' | 'aggregates'>
  exports?: Array<'csv' | 'excel'>
  compact?: boolean
}

export interface GridSideBarConfig {
  enabled?: boolean
  panels?: Array<'columns' | 'filters' | 'groups' | 'aggregates'>
  defaultPanel?: 'columns' | 'filters' | 'groups' | 'aggregates'
}

export interface GridStatusBarConfig {
  enabled?: boolean
  panels?: Array<'rowCount' | 'selectedRows' | 'page' | 'numericSummary'>
}

export interface GridRowDragOptions {
  enabled?: boolean
  managed?: boolean
}
```

### 3.2 Advanced / Multi Filter

```ts
export type GridAdvancedFilterRelation = 'and' | 'or'
export type GridAdvancedFilterOperator =
  | 'contains'
  | 'equals'
  | 'startsWith'
  | 'endsWith'
  | 'gt'
  | 'lt'
  | 'between'
  | 'in'
  | 'blank'
  | 'notBlank'

export interface GridAdvancedFilterCondition {
  field: string
  operator: GridAdvancedFilterOperator
  value?: any
  valueTo?: any
}

export interface GridAdvancedFilterGroup {
  relation: GridAdvancedFilterRelation
  conditions: Array<GridAdvancedFilterCondition | GridAdvancedFilterGroup>
}

export type GridAdvancedFilterModel = GridAdvancedFilterGroup | null
```

兼容规则：

- 旧 `FilterModelItem[]` 保留。
- Advanced Filter 与旧列筛选同时存在时按 `and` 叠加。
- `setFilterModel()` 不自动清空 `advancedFilterModel`。
- `setAdvancedFilterModel(null)` 清空高级筛选。

### 3.3 编辑事务

```ts
export interface GridEditChange {
  rowId: string | number
  field: string
  oldValue: any
  newValue: any
}

export interface GridBatchEditResult {
  committed: boolean
  changeCount: number
  changes: GridEditChange[]
}
```

## 4. API 接口规范

### 4.1 新增 Grid Props

```ts
toolbar?: boolean | GridToolbarConfig
sideBar?: boolean | GridSideBarConfig
statusBar?: boolean | GridStatusBarConfig
rowDrag?: boolean | GridRowDragOptions
advancedFilterModel?: GridAdvancedFilterModel
batchEdit?: boolean
```

默认值：

- `toolbar: true`
- `sideBar: true`
- `statusBar: true`
- `rowDrag: { enabled: true, managed: true }`
- `advancedFilterModel: null`
- `batchEdit: false`

### 4.2 新增 GridApi

```ts
setAdvancedFilterModel(model: GridAdvancedFilterModel): void
getAdvancedFilterModel(): GridAdvancedFilterModel
undoLastEdit(): boolean
redoLastEdit(): boolean
startBatchEdit(): void
commitBatchEdit(): GridBatchEditResult
rollbackBatchEdit(): GridBatchEditResult
refreshCells(): void
```

行为约束：

- 编辑 API 只作用于真实客户端 `rows`。
- `undoLastEdit()` / `redoLastEdit()` 返回是否实际应用成功。
- 批量编辑期间，单元格改动进入事务缓冲；提交后统一写入 `localRows` 并触发 `updateRows`。
- 回滚必须恢复旧值，不能只关闭编辑状态。
- `refreshCells()` 仅刷新渲染/公式/条件格式派生结果，不新增 server 请求。

### 4.3 GridState 扩展

```ts
advancedFilterModel?: GridAdvancedFilterModel
sideBar?: {
  visible: boolean
  activePanel: 'columns' | 'filters' | 'groups' | 'aggregates' | null
}
batchEditActive?: boolean
```

## 5. 开发任务顺序与完成判定

### Phase 0：基线冻结

任务：

- `P0-1` 更新能力矩阵，明确客户端已支持、待增强、冻结 server 能力。
- `P0-2` README 降级 server 描述为实验/遗留边界。
- `P0-3` 清点 `Grid.vue` 当前职责，列出必须拆分的模块。

完成判定：

- 文档明确写出本阶段不做 server。
- README 不再暗示 server 是本阶段生产能力。
- 后续 Phase 能按任务表执行，不需要重新判断范围。

### Phase 1：UI 骨架

任务：

- `P1-1` 实现 `toolbar` 配置，默认紧凑工具栏。
- `P1-2` 实现 `sideBar` 配置，支持默认面板、关闭面板。
- `P1-3` 实现 `statusBar` 配置，状态面板可关闭。
- `P1-4` 收敛 column menu / context menu 默认项，减少顶部无序按钮。

完成判定：

- 默认 UI 接近 AG Grid 企业版的紧凑工具风格。
- 使用方可以关闭工具栏、侧栏、状态栏。
- 原有默认功能入口仍可访问，不出现空按钮或无事件按钮。

### Phase 2：客户端核心能力

任务：

- `P2-1` 实现 `GridAdvancedFilterModel` 类型和执行器。
- `P2-2` 实现 Advanced Filter UI 入口和基础条件编辑。
- `P2-3` 实现 Multi Filter：列筛选 + Advanced Filter 叠加。
- `P2-4` 恢复 undo/redo 编辑历史。
- `P2-5` 恢复 batch edit 提交/回滚。
- `P2-6` 扩展 `GridState` 保存高级筛选、侧栏状态、批量编辑状态。

完成判定：

- 高级筛选支持跨列 `and/or`。
- 旧 `setFilterModel()` 行为保持兼容。
- 编辑提交、撤销、重做、批量提交、批量回滚都有真实数据变化。
- 单测覆盖筛选模型、编辑历史、批量编辑。

### Phase 3：交互稳定性

任务：

- `P3-1` 行拖拽改为拖动中即时重排。
- `P3-2` 行拖拽启用条件收紧：仅客户端、无排序、无过滤、无分页、无分组、无树、无主从。
- `P3-3` 回归范围选择、填充、复制、粘贴组合场景。
- `P3-4` 回归固定列、虚拟列、最后一列自动填充宽度。

完成判定：

- 不允许拖拽的场景不显示拖拽手柄。
- 允许拖拽时拖动过程排序视觉即时变化，松手后 `updateRows` 输出真实顺序。
- 范围选择、填充、复制、粘贴不破坏编辑历史。

### Phase 4：分析输出

任务：

- `P4-1` Excel 导出增加列组、数值类型、基础样式、冻结表头。
- `P4-2` 接入 linked range chart。
- `P4-3` 接入 pivot chart。
- `P4-4` 增加 sparklines 列 renderer。

完成判定：

- Excel 导出能保留列宽、基础数值类型和表头结构。
- Range chart 与选区数据联动。
- Pivot chart 只在客户端 pivot 数据可用时启用。
- Sparklines 不影响普通 cellRenderer 路径。

### Phase 5：清理验收

任务：

- `P5-1` 拆分 `Grid.vue`：过滤、编辑、菜单、行拖拽、状态栏逻辑进入独立模块。
- `P5-2` 清理 README、demo、测试中与本阶段冲突的 server 叙述。
- `P5-3` 跑完整客户端回归。

完成判定：

- `Grid.vue` 不再继续承载新增企业逻辑主体。
- README 与真实能力一致。
- `npm run test`、Playwright UI 回归、`npm run acceptance:smoke` 通过。
- 是否执行完整 build 需单独确认。

## 6. 任务追踪表

| ID | Phase | 任务 | 状态 | 完成证据 |
| --- | --- | --- | --- | --- |
| P0-1 | 0 | 更新能力矩阵 | 完成 | 本文档 `3.0 当前能力矩阵` |
| P0-2 | 0 | 冻结 server 描述 | 完成 | README 顶部声明、实验 server 边界；demo 顶部提示与 100k/1m 实验标识 |
| P0-3 | 0 | 拆分模块清单 | 完成 | 本文档 `3.0.1 Phase 0 模块边界清单` |
| P1-1 | 1 | toolbar 配置 | 完成 | `GridToolbarConfig` 类型、`toolbar` prop、默认紧凑工具栏；`gridToolbar.spec.ts` |
| P1-2 | 1 | sideBar 配置 | 完成 | `GridSideBarConfig` 类型、`sideBar` prop、默认面板/关闭面板；`GridState.sideBar` |
| P1-3 | 1 | statusBar 配置 | 完成 | `GridStatusBarConfig` 类型、`statusBar` prop、状态面板可关闭 |
| P1-4 | 1 | 菜单入口收敛 | 完成 | 顶部移除无必要选择按钮；列/分组入口按 sideBar 配置收敛 |
| P2-1 | 2 | Advanced Filter 执行器 | 完成 | `advancedFilter.ts` + `advancedFilter.spec.ts` |
| P2-2 | 2 | Advanced Filter UI | 完成 | 筛选侧栏基础条件编辑入口，所有按钮接真实模型 |
| P2-3 | 2 | Multi Filter 叠加 | 完成 | 列筛选 + Advanced Filter + Quick Filter 按客户端 `AND` 链路叠加 |
| P2-4 | 2 | undo/redo | 完成 | `editHistory.ts` + `editHistory.spec.ts`，`GridApi.undoLastEdit/redoLastEdit` |
| P2-5 | 2 | batch edit | 完成 | `batchEdit.ts` + `batchEdit.spec.ts`，提交/回滚事件和真实客户端写入 |
| P2-6 | 2 | GridState 扩展 | 完成 | `advancedFilterModel`、`sideBar`、`batchEditActive` 进入 `GridState` |
| P3-1 | 3 | 即时行拖拽 | 完成 | pointer row drag 移动阶段即时重排 `localRows` 并输出 `updateRows` |
| P3-2 | 3 | 行拖拽启用边界 | 完成 | `rowDrag.ts` + `rowDrag.spec.ts`，仅纯客户端无排序/过滤/分页/分组/树/主从时启用 |
| P3-3 | 3 | 范围/剪贴板/填充回归 | 完成 | `npm run test:ui` 已通过 84 个 Playwright UI 回归；`npm run test` 已通过 33 个文件 / 347 个用例 |
| P3-4 | 3 | 固定列/虚拟列/填充宽度回归 | 完成 | `npm run test:ui` 已通过 84 个 Playwright UI 回归；最后一列自动填充和固定/虚拟列回归已纳入 UI 回归 |
| P4-1 | 4 | Excel 增强 | 完成 | `export.ts` 数值类型、基础表头样式、冻结表头；`export.spec.ts` |
| P4-2 | 4 | linked range chart | 完成 | demo 已有选区联动 range chart；`npm run test:ui` 已通过 84 个 Playwright UI 回归 |
| P4-3 | 4 | pivot chart | 完成 | `zan-grid-charts` 增加 `buildGridPivotChartCandidate()`；`GridApi.getPivotChartData()` 仅在客户端透视可用时返回数据；demo 右键菜单接入真实透视图表入口；`index.spec.ts` |
| P4-4 | 4 | sparklines renderer | 完成 | `ColumnDef.sparkline`、`SparklineCell.vue`、`sparkline.ts` + `sparkline.spec.ts`；自定义 `cellRenderer` 优先 |
| P5-1 | 5 | 拆分 Grid.vue | 部分完成 | UI 配置按钮/状态可见性逻辑、侧栏标题映射、侧栏运行态切换/配置收敛和查找状态文案已下沉到 `gridToolbar.ts`；Advanced Filter 摘要、草稿默认值、草稿追加条件和操作符 UI 选项已下沉到 `advancedFilter.ts`；列基础宽度、结构列构造、行号列宽、行号计数、可见数据列选择、基础总宽、列虚拟启用判断、自动填充目标列、自动填充额外宽度、渲染列宽、自动列宽文本估算/采样测量、可见列拼装、固定列分区、列前缀宽度、虚拟列范围、虚拟渲染列、固定列 offset、列/表头分组/spacer 样式、列 layout、列宽归一化、列宽更新、单列/全列自动宽状态变换已下沉到 `columnSizing.ts`；行虚拟滚动可见数量、内容高度、滚动高度映射、边界判断、start/end/viewport 窗口、padding 和 spacer chunk、根容器样式、表头滚动条补偿样式已下沉到 `virtualScroll.ts`；列状态快照构建、列状态还原纯转换、列运行态准备、列固定、列隐藏和全部显示纯变换已下沉到 `columnState.ts`；条件格式配置归一化、数值提取、列统计、渲染判断、格式解析、统计输出和背景抑制判断已下沉到 `conditionalFormat.ts`；编辑值解析、编辑器输入值、cellRenderer viewport/滚动延迟判断、行级 renderer 排除规则和 sparkline 渲染资格已下沉到 `cellRendering.ts`；范围归一化、活动范围、范围命中、锚点、填充柄判断、选区矩阵、选区数据、剪贴板矩阵解析、制表文本构建、范围填充 patch 生成和填充柄 patch 生成已下沉到 `cellRange.ts`；表头分组路径、渲染表头分组行、导出表头分组行已下沉到 `gridHeaderGroups.ts`；行浅克隆、行类型、合成行、加载行、树切换、树展开集合、可选择叶子行判断和渲染行 key 已下沉到 `rowKind.ts` / `treeData.ts`；Master/Detail 行构建、明细行高、明细单元格值、明细 JSON 输出和展开集合已下沉到 `masterDetail.ts`；行 ID 集合比较、可选行集合、普通行选择集合、分组选择集合、可见行批量选择集合、已选可选行计数、分组叶子行、分组选择态、server 选择态、server 已选数量和表头选择态已下沉到 `rowSelection.ts`；查找匹配构建、匹配 key 和激活 key 已下沉到 `gridFind.ts`；状态栏排序提示、行数统计、已加载行统计、分页行统计、server 聚合提示、选区状态、采样状态、数值汇总已下沉到 `gridStatusBar.ts`；行拖拽配置解析、行拖拽启用、ID 比较、drop position、重排算法已下沉到 `rowDrag.ts`；过滤模型变换、按字段移除筛选、筛选值深拷贝、筛选模型归一化和清空筛选运行态快照已下沉到 `filter.ts`；排序模型归一化、表头点击 sortModel 三态变换已下沉到 `sort.ts`；分组字段归一化/比较、分组字段 toggle/remove/clear/move/drop 顺序变换、客户端分组/透视可用性、客户端结构状态归一化已下沉到 `grouping.ts`；透视字段归一化/比较、透视运行态结果和空结果已下沉到 `pivot.ts`；导出参数解析、导出列解析、运行时导出列来源/可见列/pivot 列/隐藏列选择已下沉到 `export.ts`；pivot chart 数据候选构建已下沉到 `pivot.ts`；右键菜单项构建、菜单定位、打开/关闭状态、坐标更新、位置样式、空层级状态、子菜单层级状态、子菜单渲染样式、复制选项、复制上下文选择、单格选区上下文、目标列/目标渲染行/本地目标行解析、剪切/粘贴可用性、扩展上下文构建、清空单元格值解析、清除范围 patch 生成、粘贴 fallback 目标解析、粘贴 patch 生成、点击意图判断已下沉到 `gridContextMenu.ts`；排序箭头、表头菜单打开/关闭状态、表头菜单坐标更新、表头菜单位置样式、筛选草稿清空状态、表头菜单列类型判断、默认页签、表头筛选草稿初始化、Set Filter 当前模型值/选项值/来源切换选中项、集合筛选来源、集合筛选 option 归一化、集合筛选选中项初始化/来源切换、侧栏条件筛选状态/占位文案、侧栏条件草稿 map 更新/清除、侧栏条件输入草稿变更、列筛选草稿 map 更新/清除、分组按钮文案、分组禁用提示、动作类型、动作意图映射、文本条件解析/格式化、数字/日期条件解析、条件输入占位文案、列筛选输入展示值、列筛选输入状态、数字范围采样/滑块计算、集合筛选可见项过滤/全选/反选已下沉到 `gridHeaderMenu.ts`；聚合函数允许列表、聚合标签、列聚合状态清洗、公式变量项、公式快捷 token、token 插入规则、公式校验、公式计算、公式错误判断、公式预览值/状态、页脚汇总可见性、活跃 summary fields、server 汇总存在性/局部加载判断和页脚聚合值构建已下沉到 `gridAggregation.ts`；分组树字段解析、右键分组字段解析、列显示名、分组菜单字段标签、分组行值读取、分组树标签、树/分组缩进样式和明细行样式已下沉到 `gridGroupingDisplay.ts`；batch 编辑结果、客户端字段变更、行 patch、单元格编辑规划和单元格 patch 按行合并已下沉到 `batchEdit.ts`；编辑历史 entries 构建已下沉到 `editHistory.ts`；编辑 DOM/server 分支和菜单副作用执行仍保留在 `Grid.vue` |
| P5-2 | 5 | 文档与 demo 清理 | 完成 | README / demo 已保留 server 实验边界声明；demo server 操作按钮、指标、透视提示和 Worker 错误文案已降级为实验入口；server 兼容回归测试标题已标记为 experimental compatibility；server 兼容回归测试仍保留，不作为本阶段新增能力 |
| P5-3 | 5 | 完整客户端验收 | 完成 | `npm run test`：33 个文件 / 347 个用例通过；`npm run test:ui`：84 个 Playwright 用例通过；`npm run build`：通过；`npm run acceptance:smoke`：通过；`node ./scripts/release-packages.mjs --dry-run --only=zan-grid`：通过，因 `zan-grid@1.0.9` 已存在而跳过 publish dry-run；`npm pack --dry-run`：8 个文件，包体约 363.6 kB |

## 7. 验收标准

- 不新增 server 能力。
- 所有新增按钮都有真实行为。
- 所有 API 有类型定义、行为实现和至少一种验证。
- 失败路径不得吞异常，不得静态成功。
- 客户端 10k / 50k / 100k 场景下核心交互可用。
- 完成每个 Phase 后更新任务追踪表状态和完成证据。

Phase 0 决策：现有 server demo 保留为实验入口，原因是当前 Playwright 回归仍覆盖 `mode-100k` / `mode-1m`；本阶段只降级文案和验收边界，不删除入口。

Phase 4 验证记录：已补 pivot chart 候选数据、demo 右键入口和 sparklines renderer；`npm run test`、`npm run test:ui`、`npm run build` 和 `npm run acceptance:smoke` 均已通过。

Phase 5 当前状态：已完成低风险拆分和文档边界清理；Advanced Filter 摘要/草稿纯逻辑/操作符 UI 选项、状态栏显示逻辑、列宽/自动填充计算、自动列宽测量、可见列拼装、固定列分区、列前缀宽度、虚拟列范围、虚拟渲染列、固定列 offset、列样式、表头分组样式、spacer 样式、行虚拟滚动高度映射、边界判断、窗口索引、padding 和 spacer chunk、根容器样式、表头滚动条补偿样式、列状态快照构建、列状态还原纯转换、条件格式配置归一化、条件格式数值/统计/渲染判断、编辑值解析、编辑器输入值、cellRenderer viewport/滚动延迟判断、sparkline 渲染资格、范围选择纯计算、选区矩阵、选区数据、剪贴板矩阵解析、复制文本构建、范围填充 patch 生成、填充柄 patch 生成、表头分组路径/渲染/导出行构建、导出参数和运行时导出列来源解析、pivot chart 数据候选构建、排序模型归一化、筛选值深拷贝、筛选模型归一化、按字段移除筛选、分组字段归一化/比较、透视字段归一化/比较、右键分组字段解析、行浅克隆、行 ID 集合比较、行拖拽配置解析、行类型判断、渲染行 key、树展开集合、Master/Detail 展开集合、Master/Detail 明细单元格值与 JSON 输出、状态栏行数统计、可选行集合、普通行选择集合、分组选择集合、可见行批量选择集合、已选可选行计数、行选择状态计算、查找匹配构建、右键菜单项构建、菜单定位、右键菜单打开/关闭/坐标/位置样式/空层级状态、子菜单渲染样式、复制选项、复制上下文选择、单格选区上下文、目标列/目标渲染行/本地目标行解析、剪切/粘贴可用性、扩展上下文构建、清空单元格值解析、清除范围 patch 生成、粘贴 fallback 目标解析、粘贴 patch 生成、点击意图、排序箭头、表头菜单打开/关闭/坐标/位置样式状态、表头筛选草稿清空状态、侧栏条件筛选状态与占位文案、表头菜单纯判断、表头菜单动作意图映射、表头筛选草稿初始化、Set Filter 当前模型值/选项值/来源切换选中项、表头集合筛选 option 归一化、集合筛选选中项初始化/来源切换、表头文本/数字/日期条件解析与格式化、列筛选输入展示与状态解析、表头数字范围采样/滑块计算、集合筛选可见项过滤/全选/反选、侧栏标题映射、查找状态文案、聚合菜单纯逻辑、聚合公式校验/计算、页脚聚合值构建、分组展示纯逻辑、树/分组缩进样式、明细行样式、batch 编辑结果、客户端字段变更、行 patch、单元格编辑规划、单元格 patch 按行合并、编辑历史 entries 构建已有单测覆盖。`Grid.vue` 仍包含编辑 DOM/server 分支和菜单副作用执行等逻辑，后续应按模块逐块迁移并配套回归，不应一次性大改。

Phase 5 最新补充：分页选项归一化、页大小归一化、总页数、分页行切片和当前页夹取已下沉到 `gridPagination.ts`；分组折叠状态判断和折叠 key 集合切换已下沉到 `grouping.ts`；客户端已选行提取已下沉到 `rowSelection.ts`。本轮只替换客户端纯逻辑，server 历史兼容分支未扩展。

Phase 5 继续补充：树默认展开节点 ID 收集已下沉到 `treeData.ts`；固定底部聚合单元格取值已下沉到 `gridAggregation.ts`；Master/Detail 展开按钮资格判断已下沉到 `masterDetail.ts`；普通单元格展示内容分流已下沉到 `cellRendering.ts`；行选择勾选框显示、行勾选状态和视觉选中状态已下沉到 `rowSelection.ts`。本轮仍只处理纯计算/纯判断，未改编辑 DOM、剪贴板/填充真实写入、菜单副作用执行和 server 刷新链路。

Phase 5 最新进展：表头菜单/列类型判断和表头分组路径改为直接复用 `gridHeaderMenu.ts` / `gridHeaderGroups.ts` 的导出，删除 `Grid.vue` 无状态 wrapper；active cell 判断已下沉到 `cellRange.ts`；选中行数计算已下沉到 `rowSelection.ts`；配置行高归一化已下沉到 `virtualScroll.ts`。本轮未触碰实际滚动 DOM 测量、编辑提交、菜单动作副作用和 server 数据刷新。

Phase 5 本轮进展：列筛选草稿 map、侧栏条件筛选草稿 map、侧栏条件输入草稿变更已下沉到 `gridHeaderMenu.ts`；侧栏运行态切换和 sideBar 配置变更后的状态收敛已下沉到 `gridToolbar.ts`；列固定、列隐藏和全部显示的纯变换已下沉到 `columnState.ts`。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts src/utils/filter.spec.ts src/utils/gridToolbar.spec.ts src/utils/columnState.spec.ts`，4 个文件 63 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 继续进展：列宽归一化、列宽更新、单列自动宽状态变换、全列自动宽状态变换已下沉到 `columnSizing.ts`；清空筛选运行态快照已下沉到 `filter.ts`，计时器清理、UI 草稿重置和事件发送仍留在 `Grid.vue`。已跑 `npm run test -- src/utils/filter.spec.ts src/utils/columnSizing.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/columnState.spec.ts`，5 个文件 78 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键菜单补充：右键菜单子菜单 open path 和 submenu 列表的按深度截断、悬停追加子菜单状态已下沉到 `gridContextMenu.ts`；`Grid.vue` 仅保留 DOM anchor 测量和状态赋值。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts`，3 个文件 56 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 菜单状态补充：表头菜单/表头快捷菜单打开与关闭状态、坐标更新、筛选草稿清空状态已下沉到 `gridHeaderMenu.ts`，右键菜单打开与关闭状态、坐标更新和空层级状态已下沉到 `gridContextMenu.ts`；`Grid.vue` 仍负责真实目标解析、输入草稿赋值、事件监听和 DOM 位置校正。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts src/utils/gridContextMenu.spec.ts`，2 个文件 48 个用例通过；同时跑 `npm run test -- src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/columnSizing.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，8 个文件 126 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 样式状态补充：根容器高度/行高样式、表头滚动条补偿样式已下沉到 `virtualScroll.ts`；表头菜单位置样式已下沉到 `gridHeaderMenu.ts`；右键菜单位置样式和子菜单渲染样式已下沉到 `gridContextMenu.ts`。已跑 `npm run test -- src/utils/virtualScroll.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridContextMenu.spec.ts`，3 个文件 59 个用例通过；同时跑 `npm run test -- src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/columnSizing.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，8 个文件 129 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 结构列与透视补充：行号列宽、行号/选择/树展开/明细展开/分组树结构列构造、行号计数、可见数据列选择、基础总宽和列虚拟启用判断已下沉到 `columnSizing.ts`；透视 value columns 激活判断、运行态结果和空结果已下沉到 `pivot.ts`，`Grid.vue` 删除对应死代码。已跑 `npm run test -- src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts`，2 个文件 23 个用例通过；同时跑 `npm run test -- src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，9 个文件 139 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 结构状态补充：客户端分组/透视可用性判断、rowGroup/pivot 请求归一化和结构状态变更判断已下沉到 `grouping.ts`；`Grid.vue` 仍负责实际状态赋值、视图重置和事件侧效应。已跑 `npm run test -- src/utils/grouping.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts`，3 个文件 35 个用例通过；同时跑 `npm run test -- src/utils/grouping.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，10 个文件 150 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 聚合状态补充：聚合公式预览值、公式预览状态、页脚汇总可见性、活跃 summary fields、server 汇总存在性和 server 页脚局部加载判断已下沉到 `gridAggregation.ts`；`Grid.vue` 仍负责选择真实 rows、server 加载来源、DOM 输入焦点和事件侧效应。已跑 `npm run test -- src/utils/gridAggregation.spec.ts`，1 个文件 14 个用例通过；同时跑 `npm run test -- src/utils/gridAggregation.spec.ts src/utils/grouping.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，11 个文件 164 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 分组字段状态补充：rowGroup 字段 toggle/remove/clear/move/drop 顺序变换已下沉到 `grouping.ts`；`Grid.vue` 仍负责客户端可用性判断、拖拽事件读取和 `setInternalRowGroupFields()` 状态入口。已跑 `npm run test -- src/utils/grouping.spec.ts`，1 个文件 12 个用例通过；同时跑 `npm run test -- src/utils/grouping.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，11 个文件 165 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 排序状态补充：表头点击 sortModel 的 asc -> desc -> none 三态变换已下沉到 `sort.ts`；`Grid.vue` 仍通过 `setSortModel()` 走真实状态、事件和 server 刷新路径。已跑 `npm run test -- src/utils/sort.spec.ts`，1 个文件 6 个用例通过；同时跑 `npm run test -- src/utils/sort.spec.ts src/utils/grouping.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，12 个文件 171 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 列状态补充：列运行态准备入口已下沉到 `columnState.ts`，统一执行列克隆、组件 `markRaw` 和聚合配置清洗；`Grid.vue` 不再重复组合 `sanitizeColumnsAggFunc(cloneColumnsForState(...))`，仍负责 rowGroup/pivot 同步和列状态赋值。已跑 `npm run test -- src/utils/columnState.spec.ts`，1 个文件 6 个用例通过；同时跑 `npm run test -- src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/grouping.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，13 个文件 177 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 客户端流水线补充：客户端筛选流水线、排序 worker 结果选择、树筛选展开集合合并、树/明细/分组行结构加工顺序已下沉到 `clientPipeline.ts` / `treeData.ts`；`Grid.vue` 仅保留 server 分流、worker 调度和状态传参。已跑 `npm run test -- src/utils/clientPipeline.spec.ts`，1 个文件 8 个用例通过；已跑 `npm run test -- src/utils/treeData.spec.ts src/utils/clientPipeline.spec.ts`，2 个文件 14 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，16 个文件 200 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 排序 worker 补充：排序 worker 请求载荷构建、worker 返回 indices 到源 rows 的映射已下沉到 `clientPipeline.ts`，并删除 `Grid.vue` 内部 pivot 排序无状态 wrapper；`Grid.vue` 仍负责 worker 生命周期、postMessage 和失败回退。已跑 `npm run test -- src/utils/clientPipeline.spec.ts`，1 个文件 10 个用例通过；已跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/pivot.spec.ts src/utils/sort.spec.ts`，3 个文件 23 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts`，16 个文件 202 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 虚拟滚动与条件格式补充：行虚拟滚动启用判断已下沉到 `virtualScroll.ts`，条件格式统计 rows 选择已下沉到 `conditionalFormat.ts`；`Grid.vue` 仍负责 DOM 高度读取、server loaded rows 来源和状态传参。已跑 `npm run test -- src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts`，2 个文件 16 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts`，17 个文件 209 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 行选择表头补充：表头选择可选行来源和表头已选数量计算已下沉到 `rowSelection.ts`；`Grid.vue` 仍负责真实选择状态、点击处理和 server select-all 副作用。已跑 `npm run test -- src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts`，3 个文件 26 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts`，17 个文件 210 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 分页和行数分流补充：processed rows 的 server/client/pivot 分流已下沉到 `clientPipeline.ts`，分页总行数选择已下沉到 `gridPagination.ts`，虚拟滚动行数选择已下沉到 `virtualScroll.ts`；`Grid.vue` 统一使用 `virtualRowCount` 传递行数，不再在多个 computed/watch 中重复 server/client 判断。已跑 `npm run test -- src/utils/gridPagination.spec.ts src/utils/clientPipeline.spec.ts src/utils/virtualScroll.spec.ts`，3 个文件 28 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts`，18 个文件 218 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 Master/Detail 可见状态补充：可见明细父行 ID 收集已下沉到 `masterDetail.ts`；`Grid.vue` 的 watch 只保留 master/detail 开关判断、集合比较和状态赋值。已跑 `npm run test -- src/utils/masterDetail.spec.ts src/utils/clientPipeline.spec.ts src/utils/virtualScroll.spec.ts`，3 个文件 30 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts`，18 个文件 219 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 渲染行拼装补充：client/server render rows 的 sourceIndex/dataIndex/rowKey/loading placeholder 拼装已下沉到 `rowKind.ts`；`Grid.vue` 只传入 start/end、paged rows、`getServerRowAt()` 和 `resolveRowId()`，不改变真实 server 行读取和 rowId 规则。已跑 `npm run test -- src/utils/rowKind.spec.ts src/utils/masterDetail.spec.ts src/utils/virtualScroll.spec.ts`，3 个文件 25 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts`，19 个文件 225 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 watch 纯状态补充：客户端选中行裁剪已下沉到 `rowSelection.ts`，范围选区按可用行数裁剪已下沉到 `cellRange.ts`；`Grid.vue` 的分页/行数 watch 只负责当前页夹取、状态赋值、事件发送和滚动调度。已跑 `npm run test -- src/utils/rowSelection.spec.ts src/utils/cellRange.spec.ts`，2 个文件 20 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts`，19 个文件 226 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 查找逻辑补充：客户端查找行源构建和查找游标 wraparound 规则已下沉到 `gridFind.ts`；`Grid.vue` 保留 find 输入、滚动定位、active cell 设置和 nextTick 二次定位。已跑 `npm run test -- src/utils/gridFind.spec.ts src/utils/rowSelection.spec.ts src/utils/cellRange.spec.ts`，3 个文件 24 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，20 个文件 230 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 Advanced Filter UI 候选列补充：高级筛选可选列解析已下沉到 `advancedFilter.ts`，`Grid.vue` 模板改为使用 `advancedFilterAvailableColumns`，不再在模板内直接过滤结构列；草稿默认字段也复用同一候选列集合。已跑 `npm run test -- src/utils/advancedFilter.spec.ts src/utils/gridFind.spec.ts src/utils/rowSelection.spec.ts src/utils/cellRange.spec.ts`，4 个文件 30 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，21 个文件 236 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 行号范围选择补充：可见可选行按 sourceIndex 范围提取、范围选择时合成下一组选中 ID 已下沉到 `rowSelection.ts`；`Grid.vue` 保留鼠标事件、anchor 状态、drag 状态和 `emitSelectionChange()`。已跑 `npm run test -- src/utils/rowSelection.spec.ts src/utils/cellRange.spec.ts src/utils/advancedFilter.spec.ts`，3 个文件 27 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，21 个文件 237 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 单元格范围拖拽补充：多格选区判断、拖拽时保留已有选区判断、同 anchor 拖拽忽略和拖拽更新选区列表规则已下沉到 `cellRange.ts`；`Grid.vue` 保留鼠标事件、DOM 命中、rangeSelectionChange 事件和拖拽状态赋值。已跑 `npm run test -- src/utils/cellRange.spec.ts src/utils/rowSelection.spec.ts src/utils/advancedFilter.spec.ts`，3 个文件 28 个用例通过；同时跑 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，21 个文件 238 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 填充柄目标范围补充：填充柄拖拽目标范围计算已下沉到 `cellRange.ts` 的 `resolveGridFillHandleTargetRange()`；`Grid.vue` 仍保留 DOM cell 命中、拖拽状态赋值、`setCellRangeSelection()` 和真实 `applyCellPatches()` 写入路径。已跑 `npm run test -- src/utils/cellRange.spec.ts src/utils/rowSelection.spec.ts`，2 个文件 23 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，21 个文件 239 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 填充柄开始判断补充：填充柄拖拽开始资格判断已下沉到 `cellRange.ts` 的 `canBeginGridFillHandleDrag()`；`Grid.vue` 只保留鼠标事件入口、监听器注册和后续真实填充写入。已跑 `npm run test -- src/utils/cellRange.spec.ts`，1 个文件 13 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，21 个文件 240 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 单元格范围选择开始判断补充：范围选择开始前的列宽调整、编辑态、合成行、鼠标按钮和拖拽抑制点击判断已下沉到 `cellRange.ts` 的 `canBeginGridCellRangeSelection()`；`Grid.vue` 保留事件 `preventDefault()`、选区归一化、拖拽 anchor 状态、追加选择和 rangeSelectionChange 事件。已跑 `npm run test -- src/utils/cellRange.spec.ts`，1 个文件 14 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，21 个文件 241 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 行号选择开始判断补充：行号拖拽选择开始资格、多选模式判断和 shift 范围 anchor 选择已下沉到 `rowSelection.ts`；`Grid.vue` 保留清空单元格范围、`preventDefault()`、active cell、真实选中集合更新、拖拽状态赋值和 `emitSelectionChange()`。已跑 `npm run test -- src/utils/rowSelection.spec.ts`，1 个文件 12 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，21 个文件 242 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 pointer 行拖拽开始补充：pointer 行拖拽开始资格和初始拖拽状态构建已下沉到 `rowDrag.ts`；`Grid.vue` 保留单元格范围清理、行号选择拖拽清理、document 监听器注册、DOM 命中、即时重排和最终写入。已跑 `npm run test -- src/utils/rowDrag.spec.ts`，1 个文件 9 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，22 个文件 251 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 HTML5 行拖拽开始补充：HTML5 row drag 与 pointer row drag 的初始 `rowDragState` 构建统一复用 `rowDrag.ts` 的 `buildInitialGridRowDragState()`；`Grid.vue` 仍保留 dataTransfer 写入、清理选区状态和真实行重排路径。已跑 `npm run test -- src/utils/rowDrag.spec.ts`，1 个文件 9 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，22 个文件 251 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 行拖拽目标与 drop 位置补充：row drag over/drop 的目标合法性判断和 drop 位置复用规则已下沉到 `rowDrag.ts` 的 `canTargetGridRowDrag()` / `resolveGridRowDropPosition()`；`Grid.vue` 仍保留 `preventDefault()`、dataTransfer、context menu 关闭、DOM bounds 读取、即时重排和真实 `emitCurrentRowsUpdate()` 路径。已跑 `npm run test -- src/utils/rowDrag.spec.ts`，1 个文件 10 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，22 个文件 252 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 单元格点击判断补充：拖拽后点击抑制、点击范围外是否清空范围、自定义编辑器是否允许单击启动已下沉到 `cellRendering.ts`；`Grid.vue` 仍保留树/明细/分组切换、active cell、`cellClick` 事件、真实范围清理和 `startCellEdit()` 调用。已跑 `npm run test -- src/utils/cellRendering.spec.ts`，1 个文件 7 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 259 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 行号点击判断补充：行号单元格点击的合成行、加载行和行号列存在性判断已下沉到 `rowSelection.ts` 的 `canClickGridRowNumberCell()`；`Grid.vue` 仍保留范围清理、active cell、行选择 anchor 和 `cellClick` 事件。已跑 `npm run test -- src/utils/rowSelection.spec.ts`，1 个文件 12 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 259 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 行拖拽目标态构建补充：row drag over、即时重排后状态和 pointer fallback 状态统一复用 `rowDrag.ts` 的 `buildTargetGridRowDragState()`，pointer 目标合法性也复用 `canTargetGridRowDrag()`；`Grid.vue` 仍保留 DOM 命中、bounds 读取、真实 `applyClientRowDragSort()` 和 `emitCurrentRowsUpdate()`。已跑 `npm run test -- src/utils/rowDrag.spec.ts`，1 个文件 10 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 259 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 结构列点击分流补充：普通 cell click 顶部的 selection/tree/detail/groupTree 结构列动作解析已下沉到 `cellRendering.ts` 的 `resolveGridCellClickStructuralAction()`；`Grid.vue` 仍保留真实 `toggleTreeRowByData()`、`toggleDetailRowByData()`、`toggleGroupRow()` 调用和后续普通单元格点击流程。已跑 `npm run test -- src/utils/cellRendering.spec.ts`，1 个文件 8 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 260 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 范围选择存在性补充：cell range 是否存在的判断已下沉到 `cellRange.ts` 的 `hasGridCellRangeSelectionState()`，结构视图 reset 不再直接读取 `cellRangeSelection` / `cellRangeSelections.length` 组合条件；`Grid.vue` 仍保留真实 `clearCellRangeSelection()` 和关联事件。已跑 `npm run test -- src/utils/cellRange.spec.ts`，1 个文件 14 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 260 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 选区状态构建补充：cell range 选区状态构建、拖拽更新状态、填充柄初始状态和填充柄目标状态构建已下沉到 `cellRange.ts`；`Grid.vue` 仍保留鼠标事件、DOM cell 命中、监听器注册、`rangeSelectionChange` 事件和真实 `applyCellPatches()` 写入路径。已跑 `npm run test -- src/utils/cellRange.spec.ts`，1 个文件 15 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 261 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 cell dataset 解析补充：范围选择和填充柄拖拽从 `td[data-field][data-source-index]` 读取出的 field/sourceIndex 解析已下沉到 `cellRange.ts`，非法 field/sourceIndex 的防御判断由工具函数覆盖；`Grid.vue` 仍保留 DOM 查询、事件监听和真实选区/填充写入。已跑 `npm run test -- src/utils/cellRange.spec.ts`，1 个文件 16 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 262 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 范围选择开始状态补充：范围选择开始时的单格范围归一化、ctrl/meta 追加选区、拖拽保留已有多格选区和初始 anchor 状态构建已下沉到 `cellRange.ts` 的 `buildInitialGridCellRangeDragState()`；`Grid.vue` 仍保留鼠标事件、`preventDefault()`、真实 ref 赋值和 `rangeSelectionChange` 事件发送。已跑 `npm run test -- src/utils/cellRange.spec.ts`，1 个文件 16 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 262 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 行点击分流补充：普通行点击进入选择前的 group/detail/loading 行结构分流已下沉到 `rowSelection.ts` 的 `resolveGridRowClickAction()`；`Grid.vue` 仍保留真实分组折叠、server/tree/client 选择写入、`rowClick` 和 `selectionChange` 事件。已跑 `npm run test -- src/utils/rowSelection.spec.ts`，1 个文件 13 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 263 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 复选框行选择分流补充：复选框行选择写入前的 loading/group/synthetic 分流、group footer 禁用和分组选择启用判断已下沉到 `rowSelection.ts` 的 `resolveGridRowSelectionToggleAction()`；`Grid.vue` 仍保留真实分组选择、server select-all、tree selection、client selection、active cell 和 selectionChange 事件。已跑 `npm run test -- src/utils/rowSelection.spec.ts`，1 个文件 14 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 264 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 客户端行点击选择集合补充：普通行点击在客户端非 tree 场景下的单选/多选切换集合计算已下沉到 `rowSelection.ts` 的 `updateGridRowClickSelectionSet()`，并复用 `isGridMultipleRowSelectionMode()`；`Grid.vue` 仍保留 server 行选择兼容、tree 选择写入、`rowClick` 和 `selectionChange` 事件。已跑 `npm run test -- src/utils/rowSelection.spec.ts`，1 个文件 14 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 264 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 编辑启动资格补充：`startCellEdit()` 进入编辑态前的 loading placeholder rowId、合成行和加载行判断已下沉到 `cellRendering.ts` 的 `canStartGridCellEdit()`；`Grid.vue` 仍保留 processed row 查找、编辑状态赋值、`nextTick` DOM 聚焦和真实提交路径。已跑 `npm run test -- src/utils/cellRendering.spec.ts`，1 个文件 9 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 265 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 编辑态匹配补充：编辑态单元格匹配判断已下沉到 `cellRendering.ts` 的 `isGridEditingCellMatch()`，`Grid.vue` 的编辑器 blur 提交保护、编辑 cell class 判断和 `nextTick` 聚焦保护统一复用该 helper；真实取消、提交、DOM 查询和聚焦逻辑仍留在组件。已跑 `npm run test -- src/utils/cellRendering.spec.ts`，1 个文件 10 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 266 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键菜单打开资格补充：右键菜单对真实行、分组行、加载行和非分组合成行的打开资格判断已下沉到 `gridContextMenu.ts` 的 `canOpenGridContextMenu()`；`Grid.vue` 仍保留真实菜单状态、坐标钳制、列/行上下文和后续菜单动作副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 25 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 267 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键菜单目标字段补充：右键菜单打开时行右键、单元格右键和分组行目标字段解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuOpenField()`；`Grid.vue` 仍保留真实 `resolveRowId()`、选区数据、菜单状态和坐标钳制。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 26 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 268 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键粘贴目标矩阵补充：右键粘贴时“已有选区优先，否则 fallback 单格目标”的矩阵构造已下沉到 `gridContextMenu.ts` 的 `buildGridContextMenuPasteTargetMatrices()`；`Grid.vue` 仍保留真实剪贴板读取、文本解析、值转换和 `applyCellPatches()` 写入路径。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 27 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 269 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键清空目标矩阵补充：右键清空/剪切清除时显式选区、当前选区和单格 fallback 的目标矩阵选择已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuClearTargetMatrices()`；`Grid.vue` 仍保留真实清空值解析、patch 分组和 `applyRowPatch()` 写入。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 28 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 270 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键 groupTree 目标判断补充：右键菜单是否命中 groupTree 目标的判断已下沉到 `gridContextMenu.ts` 的 `isGridContextMenuGroupTreeTarget()`；`Grid.vue` 仍保留 `isGroupTreeField()` 字段格式判断、分组字段解析和真实菜单项执行。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 29 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 271 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键目标单元格写入资格补充：右键剪切 fallback 与粘贴动作的目标单元格写入资格已下沉到 `gridContextMenu.ts` 的 `canWriteGridContextMenuTargetCell()`；`Grid.vue` 仍保留真实剪贴板读写、`updateRow()` 和 `pasteTextToRange()` 路径，并补局部变量收窄避免后续类型检查歧义。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 29 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 271 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键复制动作执行资格补充：右键 `copy` / `copyWithHeaders` / `copyWithGroupHeaders` 的执行前置判断已下沉到 `gridContextMenu.ts` 的 `canExecuteGridContextMenuCopyAction()`；`Grid.vue` 仍保留真实复制文本构建和剪贴板写入。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 29 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 271 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 自定义右键项解析补充：`customContextMenuItems` 函数型入口解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuCustomItems()`；`Grid.vue` 仍保留真实扩展上下文构建和自定义菜单点击回调。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 30 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 272 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键字段动作参数补充：右键排序方向和列固定状态参数解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuSortDirection()` / `resolveGridContextMenuPinnedState()`；`Grid.vue` 仍保留真实 `setHeaderSort()`、`setColumnPinned()` 和列状态写入。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 273 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键字段动作资格补充：右键 `clearSort`、`autoSize`、`toggleGroupField` 的字段存在性资格判断已下沉到 `gridContextMenu.ts` 的 `canExecuteGridContextMenuFieldAction()`；`Grid.vue` 仍保留真实排序清除、自动列宽和分组字段切换副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 273 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键导出动作解析补充：右键 `exportCsv` / `exportExcel` 动作到导出类型的映射已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuExportAction()`；`Grid.vue` 仍保留真实 `exportCsvInternal()` / `exportExcelInternal()` 调用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 273 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键全局动作意图补充：右键 `autoSizeAll`、`showColumns`、`resetColumns` 的无字段动作意图解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuGlobalActionIntent()`；`Grid.vue` 仍保留真实全部自动列宽、侧栏切换和列状态重置副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 273 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键分组动作资格补充：右键 `removeGroupField` / `clearGroupFields` 的分组菜单可用性判断已下沉到 `gridContextMenu.ts` 的 `canExecuteGridContextMenuGroupingAction()`；`Grid.vue` 仍保留真实分组字段解析、移除和清空分组副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 273 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键分组行切换资格补充：右键 `toggleGroupRow` 只在目标行为分组行时执行的资格判断已下沉到 `gridContextMenu.ts` 的 `canExecuteGridContextMenuGroupRowAction()`；`Grid.vue` 仍保留真实 `toggleGroupRow(row)` 展开/收起副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 273 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 右键点击派发意图补充：右键菜单项点击后的 ignore/submenu/custom/action 派发规则已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuClickDispatch()`；`Grid.vue` 仍保留真实自定义回调、菜单关闭和 action 执行器。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 273 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 表头分组动作资格补充：表头列菜单和表头动作菜单的 `toggleGroup` / `clearGroups` 分组执行资格已下沉到 `gridHeaderMenu.ts` 的 `canExecuteGridHeaderMenuGroupingIntent()`；`Grid.vue` 仍保留真实 `toggleGroupField()`、`clearGroupFields()` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 27 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 274 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 表头动作菜单全局意图补充：表头动作菜单 `autoSizeAll` / `showColumns` / `resetColumns` 的全局动作意图解析已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderActionMenuGlobalActionIntent()`；`Grid.vue` 仍保留真实全部自动列宽、侧栏切换、列状态重置和菜单关闭副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 28 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 275 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 表头动作菜单筛选目标补充：表头动作菜单 `showFilter` 的目标字段、源字段、列过滤资格和默认筛选页签解析已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderActionMenuFilterTarget()`；`Grid.vue` 仍保留真实菜单关闭、`openHeaderMenu()` 调用和事件坐标构造。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 29 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 276 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 表头隐藏列目标补充：表头列菜单 `toggleHide` 的字段存在性、目标列存在性和下一隐藏状态解析已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuColumnHiddenToggle()`；`Grid.vue` 仍保留真实 `setColumnHidden()` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 30 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 277 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 排序状态变换补充：表头菜单、表头动作菜单和右键菜单的“设置某列排序/清除某列排序”模型变换已下沉到 `sort.ts` 的 `setGridSortModelField()` / `clearGridSortModelField()`；`Grid.vue` 仍保留真实 `setSortModel()`、server 历史刷新和 `sortChange` 事件副作用。已跑 `npm run test -- src/utils/sort.spec.ts`，1 个文件 8 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 279 个用例通过；未运行完整测试、Playwright、smoke 或 build。

Phase 5 表头字段动作目标补充：表头列菜单和表头动作菜单的 `pinColumn` / `autoSizeColumn` 字段目标解析已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuFieldActionTarget()`；`Grid.vue` 仍保留真实 `setColumnPinned()`、`autoSizeColumn()` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 31 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 280 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头排序动作目标补充：表头列菜单和表头动作菜单的 `sort` / `clearSort` 字段目标解析已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuSortActionTarget()`；`Grid.vue` 仍保留真实 `setHeaderSort()`、`setSortModel()`、server 历史刷新和菜单关闭副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 32 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 281 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头分组动作目标补充：表头列菜单和表头动作菜单的 `toggleGroupField` / `clearGroupFields` 执行目标解析已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuGroupingActionTarget()`；`Grid.vue` 仍保留真实 `toggleGroupField()`、`clearGroupFields()` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 33 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 282 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 右键字段动作目标补充：右键菜单的排序、清除排序、列固定、自动列宽和按字段分组执行目标解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuFieldActionTarget()`；`Grid.vue` 仍保留真实 `setHeaderSort()`、`setSortModel()`、`setColumnPinned()`、`autoSizeColumn()`、`toggleGroupField()` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 32 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 283 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 右键分组动作目标补充：右键菜单 `removeGroupField` / `clearGroupFields` 的执行目标解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuGroupingActionTarget()`；`Grid.vue` 仍保留真实 `removeGroupField()`、`clearGroupFields()` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 33 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 284 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 右键分组行目标补充：右键菜单 `toggleGroupRow` 的目标行解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuGroupRowActionTarget()`；`Grid.vue` 仍保留真实 `toggleGroupRow(row)` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 285 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 右键粘贴目标补充：右键菜单 `paste` 的目标行列解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuPasteActionTarget()`；`Grid.vue` 仍保留真实剪贴板读取、`pasteTextToRange()` 和菜单关闭副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 35 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 286 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 右键剪切 fallback 目标补充：右键菜单 `cut` 在无选区复制结果时的单格 fallback 目标解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuCutFallbackTarget()`；`Grid.vue` 仍保留真实剪贴板写入、`updateRow()` 清空目标单元格和菜单关闭副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 36 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 287 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 右键复制动作目标补充：右键菜单 `copy` / `copyWithHeaders` / `copyWithGroupHeaders` 的执行目标和复制参数解析已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuCopyActionTarget()`；`Grid.vue` 仍保留真实复制文本构建、剪贴板写入和菜单关闭副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 36 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 287 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 右键全局动作目标补充：右键菜单 `autoSizeAll` / `showColumns` / `resetColumns` 的全局执行目标和 columns 侧栏可打开资格已下沉到 `gridContextMenu.ts` 的 `resolveGridContextMenuGlobalActionTarget()`；`Grid.vue` 仍保留真实全部自动列宽、侧栏切换、列状态重置和菜单关闭副作用。已跑 `npm run test -- src/utils/gridContextMenu.spec.ts`，1 个文件 36 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 287 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头动作菜单全局目标补充：表头动作菜单 `autoSizeAll` / `showColumns` / `resetColumns` 的全局执行目标和 columns 侧栏可打开资格已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderActionMenuGlobalActionTarget()`；`Grid.vue` 仍保留真实全部自动列宽、侧栏切换、列状态重置和菜单关闭副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 33 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 287 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头菜单目标列状态补充：表头菜单/表头动作菜单的 source column、render column 和 groupTree 目标判断已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuSourceColumn()`、`resolveGridHeaderMenuRenderColumn()`、`isGridHeaderMenuGroupTreeTarget()`；`Grid.vue` 仍保留真实菜单状态、模板入口和后续动作副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头分组按钮文案补充：表头菜单/表头动作菜单的分组按钮文案解析已下沉到 `gridHeaderMenu.ts` 的 `getGridHeaderGroupMenuActionLabel()`，统一处理 groupTree source field、列显示名和已分组字段状态；`Grid.vue` 仍保留真实菜单按钮入口和分组动作副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头菜单打开页签补充：表头菜单打开时 active tab 和 filter sub-tab 的默认状态解析已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuOpenTabs()`，统一处理 groupTree 目标强制进入 actions 页、显式默认页签和列类型默认筛选页；`Grid.vue` 仍保留真实菜单坐标、筛选草稿、set filter 缓存和后续事件副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头 Set Filter 加载状态补充：表头菜单 server full set filter 的 loading 显示条件已下沉到 `gridHeaderMenu.ts` 的 `isGridHeaderMenuServerSetFilterLoading()`；`Grid.vue` 仍保留历史 server set filter 请求、缓存、失败兜底和加载字段清理逻辑，本轮未扩展 server 模式。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯判断，不扩展 server 模式。

Phase 5 表头 Set Filter 单项选择补充：表头菜单 Set Filter 单个值的选中/取消选中 Set 变换已下沉到 `gridHeaderMenu.ts` 的 `toggleGridHeaderMenuSetFilterValue()`；`Grid.vue` 仍保留真实选择状态赋值、筛选应用和清空按钮副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯状态变换，不扩展 server 模式。

Phase 5 表头 Set Filter 选项集合补充：表头菜单 Set Filter 从当前 options 构建全选集合的纯转换已下沉到 `gridHeaderMenu.ts` 的 `createGridHeaderMenuSetFilterSelectionFromOptions()`；`Grid.vue` 仍保留真实清空筛选调用和选择状态赋值。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯状态变换，不扩展 server 模式。

Phase 5 表头 Set Filter 来源切换补充：表头菜单 Set Filter 来源切换时的早退、目标字段、server full 选项加载触发资格和下一选择集合规划已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuSetFilterSourceChangePlan()`；`Grid.vue` 仍保留真实 source 赋值、历史 server full set filter 加载调用和选择状态赋值。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯状态规划，不扩展 server 模式。

Phase 5 表头文本条件草稿补充：表头菜单文本条件输入值和匹配模式的规范化已下沉到 `gridHeaderMenu.ts` 的 `normalizeGridHeaderMenuTextConditionInput()` / `normalizeGridHeaderMenuTextConditionModeInput()`；`Grid.vue` 仍保留真实草稿 ref 赋值、应用筛选和清空筛选副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯草稿变换，不扩展 server 模式。

Phase 5 表头筛选执行计划补充：表头菜单“应用筛选”和“清空筛选”的目标类型、字段、条件参数和清空草稿状态已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuFilterApplyPlan()` / `resolveGridHeaderMenuFilterClearPlan()`；`Grid.vue` 仍保留真实 `handleColumnNumberFilter()`、`handleColumnDateFilter()`、`handleColumnTextFilterConditions()` 调用、filterModel 写入、事件发送和 server 历史刷新。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯计划，不扩展 server 模式。

Phase 5 表头数字范围草稿补充：表头菜单数字范围滑块输入后的 between 草稿 patch 已下沉到 `gridHeaderMenu.ts` 的 `resolveGridHeaderMenuNumberRangeDraftPatch()`；`Grid.vue` 仍保留真实草稿 ref 赋值和后续筛选应用副作用。已跑 `npm run test -- src/utils/gridHeaderMenu.spec.ts`，1 个文件 34 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯草稿 patch，不扩展 server 模式。

Phase 5 表头聚合动作目标补充：表头菜单聚合函数切换的字段和聚合值目标解析已下沉到 `gridAggregation.ts` 的 `resolveGridHeaderAggregateActionTarget()`；`Grid.vue` 仍保留真实 `setColumnAggFunc()`、列状态写入和历史 server 刷新副作用。已跑 `npm run test -- src/utils/gridAggregation.spec.ts src/utils/gridHeaderMenu.spec.ts`，2 个文件 48 个用例通过；同时跑 P5 小回归，23 个文件 288 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯动作目标，不扩展 server 模式。

Phase 5 聚合列状态更新补充：聚合函数和聚合公式的列数组纯更新已下沉到 `gridAggregation.ts` 的 `updateGridColumnAggFunc()` / `updateGridColumnAggFormula()`；`Grid.vue` 只负责 `localColumns` 赋值和历史 server 刷新副作用。已跑 `npm run test -- src/utils/gridAggregation.spec.ts src/utils/gridHeaderMenu.spec.ts`，2 个文件 50 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 290 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯列状态变换，不扩展 server 模式。

Phase 5 聚合清空状态补充：清空全部聚合字段的列数组纯更新已下沉到 `gridAggregation.ts` 的 `clearGridColumnAggregates()`；`Grid.vue` 只负责 `localColumns` 赋值和历史 server 刷新副作用。已跑 `npm run test -- src/utils/gridAggregation.spec.ts src/utils/gridHeaderMenu.spec.ts`，2 个文件 51 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 291 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯列状态变换，不扩展 server 模式。

Phase 5 聚合公式选择状态补充：聚合公式输入框选择区间 state map 的写入和移除纯变换已下沉到 `gridAggregation.ts` 的 `setGridAggregateFormulaSelectionState()` / `clearGridAggregateFormulaSelectionState()`；`Grid.vue` 仍保留真实 DOM dataset、focus 和 `setSelectionRange()` 副作用。已跑 `npm run test -- src/utils/gridAggregation.spec.ts src/utils/gridHeaderMenu.spec.ts`，2 个文件 52 个用例通过；同时跑 P5 小回归 `npm run test -- src/utils/clientPipeline.spec.ts src/utils/treeData.spec.ts src/utils/masterDetail.spec.ts src/utils/grouping.spec.ts src/utils/columnState.spec.ts src/utils/sort.spec.ts src/utils/pivot.spec.ts src/utils/columnSizing.spec.ts src/utils/gridAggregation.spec.ts src/utils/gridContextMenu.spec.ts src/utils/cellRange.spec.ts src/utils/cellRendering.spec.ts src/utils/filter.spec.ts src/utils/advancedFilter.spec.ts src/utils/gridHeaderMenu.spec.ts src/utils/gridToolbar.spec.ts src/utils/rowSelection.spec.ts src/utils/rowDrag.spec.ts src/utils/virtualScroll.spec.ts src/utils/conditionalFormat.spec.ts src/utils/gridPagination.spec.ts src/utils/rowKind.spec.ts src/utils/gridFind.spec.ts`，23 个文件 292 个用例通过；未运行完整测试、Playwright、smoke 或 build。本轮仍只处理纯 state map 变换，不扩展 server 模式。

Phase 5 最终验收记录：`npm run test` 已通过 33 个文件 / 347 个用例；`npm run test:ui` 已通过 84 个 Playwright UI 用例；`npm run build` 已通过；`npm run acceptance:smoke` 已通过；`node ./scripts/release-packages.mjs --dry-run --only=zan-grid` 已通过，当前 `zan-grid@1.0.9` 已存在于 npm registry，发布新版本前必须先确认并提升版本号；`npm pack --dry-run` 已确认发布包包含 `README.md`、`package.json` 和 `dist` 产物共 8 个文件，包体约 363.6 kB。本阶段仍不新增 server 模式，server 相关入口只作为实验/遗留兼容边界保留。

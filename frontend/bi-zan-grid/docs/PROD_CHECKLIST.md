# bi-zan-grid 生产交付清单

## 1) 发布门槛（必须满足）

- `packages/zan-grid` 执行 `npm run build` 通过。
- `packages/zan-layer` 执行 `npm run build` 通过。
- 产物存在且可引用：
  - `zan-grid/dist/zan-grid.es.js`
  - `zan-grid/dist/zan-grid.umd.js`
  - `zan-grid/dist/style.css`
  - `zan-layer/lib/zan-layer.js`
  - `zan-layer/lib/zan-layer.umd.js`
  - `zan-layer/lib/index.css`
  - `zan-layer/types/index.d.ts`
- demo 联调无阻断错误（控制台无 red error）。

## 2) 核心回归矩阵

### zan-grid

- 数据能力：`setRows/getRows/updateRow/removeRow/addRow`。
- 选择能力：单选/多选、全选、跨分页 `setSelectedRows/getSelectedRows`。
- 表格交互：排序、列宽拖拽、列显隐、固定列。
- 过滤能力：列菜单过滤 + 高级过滤组合。
- 编辑能力：文本/数字/日期/下拉/多行编辑器。
- 导出能力：右键导出 CSV、表头复制、空选择复制。

### zan-layer

- 生命周期：`open/close/closeAll`。
- 拖拽缩放：拖拽移动、边角缩放、结束回调、重复操作稳定性。
- 状态切换：最小化/最大化/还原。
- 关闭路径：遮罩关闭、按钮关闭、定时关闭。

## 3) 性能压测建议

- `zan-grid`：10k / 50k / 100k 行压测。
- 观察项：首屏渲染耗时、滚动流畅度、过滤/排序 P95、内存峰值。
- `zan-layer`：连续打开/关闭 300 次，检查 DOM 是否残留。

## 4) 风险与观测

- 构建阶段如出现 bundle warning（named/default export 混用）可先记录，不阻断发布。
- 观察浏览器兼容：Chrome / Edge 最新稳定版至少各 1 次回归。
- 建议在接入业务后加埋点：
  - Grid 过滤/排序耗时
  - Layer 打开/关闭时长
  - 前端错误率

## 5) 快速验收命令

- `cd packages/zan-grid && npm run acceptance:smoke`
- `cd packages/zan-layer && npm run acceptance:smoke`

## 6) Client grouping milestone (2026-02-09)

- Added production-ready keyboard shortcuts for client-side grouping.
- Shortcut docs: `packages/zan-grid/demo/CLIENT_GROUPING_KEYBOARD.md`.
- Delivery priority remains client mode parity hardening.

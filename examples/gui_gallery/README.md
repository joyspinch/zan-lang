# Zan.Gui v2 全功能综合演示台 (`gui_gallery`)

基于 `Zan.Gui` v2 的桌面全生态综合展示程序，包含 6 大交互页面：

1. **基础组件与状态**：按钮 / 按钮组 / 徽章 / 标签 / 警告条 / KPI 统计 / 进度条 / 环形进度 / 加载与骨架屏 / 头像 / 倒计时。
2. **表单与输入控件**：输入框 / 密码框 / 多行文本 / 开关 / 复选框组 / 单选组 / 滑块 / 步进器 / 评分 / 下拉框 / 分段器 / 日期时间 / 颜色选择 / OTP 验证码。
3. **导航、容器与弹层**：面包屑 / 标签页 / 步骤条 / 分页 / 时间线 / 描述列表 / 折叠面板 / 空态与结果页 / `Layer` 弹层家族（Toast / Notify / Alert / Confirm / Prompt / Drawer / Window / SkinDrawer）。
4. **企业表格 DataTable v2**：多级表头、实时公式、条件格式（数据条/色阶/状态点）、树形展开、主从卡片、分组、事务撤销。
5. **全族图表 Charts v2**：34 种图表、双 Y 轴、MarkArea/MarkLine/MarkPoint、DataZoom 滑块、Toolbox、14 套主题、多图联动。
6. **工业组态 HMI v2**：告警横幅、限值分区表盘、柱状图、数码管、趋势限值线与游标、报警过滤与确认。

## 运行与自测

```bash
# 运行无头自测（验证全部 6 页布局与绘制指令）
zanc examples/gui_gallery/src/GuiGallery.zan --auto-stdlib --stdlib-path stdlib --pkg-dir ../zan-packages-split --strict-null --arc-guard --check-leaks -o /tmp/gui_gallery
/tmp/gui_gallery --self-test

# 启动桌面窗口
/tmp/gui_gallery
```

# AG Grid 文档项目分析 - 企业版功能实现

## 项目概述

**项目路径**: `ag-grid-release-35.0.1/documentation/ag-grid-docs`

**技术栈**:
- **框架**: Astro 5.13.3 (静态站点生成器)
- **UI 库**: React 18.2.0
- **内容管理**: Markdoc (Markdown 扩展)
- **样式**: SCSS/Sass
- **状态管理**: Nanostores, Jotai
- **搜索**: Algolia
- **图表**: AG Charts (Community + Enterprise)
- **Grid**: AG Grid (Community + Enterprise)

## 核心架构

### 1. 项目结构

```
ag-grid-docs/
├── src/
│   ├── components/          # React 组件
│   │   ├── docs/           # 文档相关组件
│   │   ├── example-runner/ # 示例运行器
│   │   ├── grid/           # Grid 演示组件
│   │   └── theme-builder/  # 主题构建器
│   ├── content/            # 内容文件
│   │   ├── docs/           # 文档 Markdown 文件
│   │   ├── api-documentation/
│   │   └── interface-documentation/
│   ├── pages/              # Astro 页面
│   ├── layouts/            # 布局组件
│   ├── utils/              # 工具函数
│   └── stores/             # 状态管理
├── public/                 # 静态资源
└── plugins/                # Astro 插件
```

### 2. 内容管理系统

**Markdoc 配置** (`markdoc.config.ts`):
- 使用 Markdoc 扩展 Markdown 语法
- 支持自定义标签和组件
- 企业版功能标记系统

**关键标签**:
```markdown
{% enterpriseIcon /%}        # 企业版图标
{% featuresSection /%}       # 功能列表
{% videoSection /%}          # 视频区域
{% trialLicenceForm /%}      # 试用许可表单
```

## 企业版功能实现机制

### 1. 功能标记系统

**企业版图标组件**:
```typescript
// src/utils/markdoc/transformMarkdoc.ts
{
  name: {
    namedExport: "EnterpriseIcon",
    path: "../../external/ag-website-shared/src/components/icon/EnterpriseIcon",
    type: "local"
  }
}
```

**在文档中的使用**:
- 所有企业版功能都标记 `{% enterpriseIcon /%}`
- 自动在功能名称旁显示企业版图标
- 视觉上区分社区版和企业版功能

### 2. 功能分类

**社区版功能** (`community-vs-enterprise/index.mdoc`):
```markdown
{% featuresSection library="grid" type="community" /%}
```

包含核心功能：
- 基础数据展示
- 排序、过滤
- 分页
- 列操作
- 基础编辑
- CSV 导出
- 等等

**企业版功能** (`community-vs-enterprise/index.mdoc`):
```markdown
{% featuresSection library="grid" type="enterprise" /%}
```

包含高级功能：
- **聚合 (Aggregation)**: 数据聚合和汇总
- **分组 (Grouping)**: 高级行分组
- **透视 (Pivoting)**: 数据透视表
- **主从表 (Master-Detail)**: 嵌套表格
- **服务端模型 (Server-Side Model)**: 大数据处理
- **Excel 导出 (Excel Export)**: 完整 Excel 功能
- **集成图表 (Integrated Charts)**: 内置图表
- **高级过滤 (Advanced Filtering)**: Set Filter, Multi Filter
- **列工具面板 (Column Tool Panel)**: 高级列管理
- **状态栏 (Status Bar)**: 底部状态栏
- **范围选择 (Range Selection)**: Excel 风格选择
- **剪贴板 (Clipboard)**: 高级复制粘贴
- **上下文菜单 (Context Menu)**: 右键菜单
- **侧边栏 (Side Bar)**: 工具面板
- **Sparklines**: 迷你图表
- **等等**

### 3. 许可证管理

**试用模式**:
```typescript
// 本地测试无需许可证
// 显示水印和控制台警告
const licenseTexts = [
  '********************************************************************',
  '*************** AG Grid Enterprise License ***************',
  '****************** License Key Not Found ******************',
  '* All AG Grid Enterprise features are unlocked for trial. *',
  '* If you want to hide the watermark please email info@ag-grid.com *',
];
```

**生产环境**:
- 需要购买许可证
- 通过 `LicenseManager.setLicenseKey()` 设置
- 移除水印和警告

### 4. 包管理

**依赖关系** (`package.json`):
```json
{
  "ag-grid-community": "35.0.1",      // 社区版
  "ag-grid-enterprise": "35.0.1",     // 企业版
  "ag-charts-community": "13.0.1",    // 图表社区版
  "ag-charts-enterprise": "13.0.1"    // 图表企业版
}
```

**模块化加载**:
```typescript
// 社区版
import { ModuleRegistry } from 'ag-grid-community';

// 企业版功能按需导入
import { RowGroupingModule } from 'ag-grid-enterprise';
import { SetFilterModule } from 'ag-grid-enterprise';
import { ExcelExportModule } from 'ag-grid-enterprise';

ModuleRegistry.registerModules([
  RowGroupingModule,
  SetFilterModule,
  ExcelExportModule
]);
```

## 文档组织结构

### 1. 企业版功能文档目录

**聚合相关**:
- `aggregation/` - 聚合概述
- `aggregation-columns/` - 聚合列
- `aggregation-custom-functions/` - 自定义聚合函数
- `aggregation-filtering/` - 聚合过滤
- `aggregation-total-rows/` - 总计行

**分组相关**:
- `grouping/` - 分组概述
- `grouping-data/` - 分组数据
- `grouping-display-types/` - 显示类型
- `grouping-group-panel/` - 分组面板
- `grouping-multiple-group-columns/` - 多列分组
- 等等

**透视相关**:
- `pivoting/` - 透视概述
- `pivoting-column-groups/` - 透视列组
- `pivoting-result-columns/` - 结果列
- `pivoting-totals/` - 透视总计

**主从表相关**:
- `master-detail/` - 主从表概述
- `master-detail-custom-detail/` - 自定义详情
- `master-detail-grids/` - 嵌套表格
- `master-detail-height/` - 高度管理
- 等等

**服务端模型**:
- `server-side-model/` - 服务端模型概述
- `server-side-model-datasource/` - 数据源
- `server-side-model-grouping/` - 服务端分组
- `server-side-model-filtering/` - 服务端过滤
- `server-side-model-sorting/` - 服务端排序
- 等等

**Excel 导出**:
- `excel-export/` - Excel 导出概述
- `excel-export-api/` - API 参考
- `excel-export-styles/` - 样式定制
- `excel-export-images/` - 图片导出
- `excel-export-formulas/` - 公式支持
- 等等

**集成图表**:
- `integrated-charts/` - 集成图表概述
- `integrated-charts-range-chart/` - 范围图表
- `integrated-charts-pivot-chart/` - 透视图表
- `integrated-charts-customisation/` - 图表定制
- 等等

**高级过滤**:
- `filter-set/` - Set Filter
- `filter-multi/` - Multi Filter
- `filter-advanced/` - 高级过滤

**其他企业功能**:
- `side-bar/` - 侧边栏
- `status-bar/` - 状态栏
- `context-menu/` - 上下文菜单
- `cell-selection-fill-handle/` - 填充手柄
- `clipboard/` - 剪贴板
- `sparklines-overview/` - Sparklines
- `excel-import/` - Excel 导入
- `formulas/` - 公式
- 等等

### 2. 示例系统

**示例运行器** (`src/components/example-runner/`):
- 支持多框架 (React, Angular, Vue, JavaScript)
- 实时代码编辑
- 在线运行
- CodeSandbox 集成

**示例生成器** (`src/components/example-generator/`):
- 自动生成不同框架的示例代码
- 支持模块化和包导入
- 企业版功能自动标记

## 关键实现细节

### 1. 企业版功能检测

**类型定义** (`src/types/ag-grid.d.ts`):
```typescript
interface MenuItem {
  icon?: IconName;
  frameworks?: Framework[];
  isEnterprise?: boolean;  // 企业版标记
  children?: MenuItem[];
}
```

### 2. 脚本路径管理

**Grid 脚本** (`src/utils/gridLibraryPaths.ts`):
```typescript
export const getGridEnterpriseScriptPath = (sitePrefix?: string) => {
  if (USE_PUBLISHED_PACKAGES) {
    return PUBLISHED_UMD_URLS['ag-grid-enterprise'];
  }
  return pathJoin(
    sitePrefixUrl,
    `/files/ag-grid-enterprise/dist/ag-grid-enterprise${getIsDev() ? '' : '.min'}.js`
  );
};

export const getChartsEnterpriseScriptPath = (sitePrefix?: string) => {
  if (USE_PUBLISHED_PACKAGES) {
    return PUBLISHED_UMD_URLS['ag-charts-enterprise'];
  }
  return pathJoin(
    sitePrefixUrl,
    `/files/ag-charts-enterprise/dist/umd/ag-charts-enterprise${getIsDev() ? '' : '.min'}.js`
  );
};
```

### 3. 文件映射

**页面工具** (`src/utils/pages.ts`):
```typescript
const FILE_MAPPINGS = {
  'ag-grid-community/styles/**': 'packages/ag-grid-community/styles/**/*.css',
  'ag-grid-community/dist/**': 'packages/ag-grid-community/dist/**/*.{cjs,js,map}',
  'ag-grid-enterprise/styles/**': 'packages/ag-grid-enterprise/styles/**/*.css',
  'ag-grid-enterprise/dist/**': 'packages/ag-grid-enterprise/dist/**/*.{cjs,js,map}',
  'ag-charts-enterprise/dist/**': 'node_modules/ag-charts-enterprise/dist/**/*.{cjs,js,map}',
};
```

### 4. 试用许可证表单

**组件**: `{% trialLicenceForm /%}`
- 收集用户信息
- 生成 30 天试用许可证
- 提供企业版完整功能访问
- 包含技术支持

## 企业版功能分类总结

### 数据处理
1. **Row Grouping** - 行分组
2. **Aggregation** - 数据聚合
3. **Pivoting** - 数据透视
4. **Tree Data** - 树形数据
5. **Server-Side Model** - 服务端数据模型

### 数据展示
1. **Master-Detail** - 主从表
2. **Full Width Rows** - 全宽行
3. **Sparklines** - 迷你图表
4. **Integrated Charts** - 集成图表

### 数据编辑
1. **Cell Selection (Range)** - 范围选择
2. **Fill Handle** - 填充手柄
3. **Clipboard** - 剪贴板增强
4. **Undo/Redo** - 撤销/重做

### 数据过滤
1. **Set Filter** - 集合过滤器
2. **Multi Filter** - 多条件过滤器
3. **Advanced Filter** - 高级过滤器
4. **Filter Tool Panel** - 过滤工具面板

### 数据导出
1. **Excel Export** - Excel 导出
   - 样式支持
   - 图片支持
   - 公式支持
   - 多工作表
2. **Excel Import** - Excel 导入

### UI 组件
1. **Side Bar** - 侧边栏
2. **Tool Panels** - 工具面板
3. **Status Bar** - 状态栏
4. **Context Menu** - 上下文菜单
5. **Column Menu** - 列菜单增强

### 其他功能
1. **Formulas** - 公式引擎
2. **Viewport Row Model** - 视口行模型
3. **Massive Row Count** - 大数据量支持

## 许可证模式

### 1. 社区版 (MIT License)
- 完全免费
- 开源
- 可商用
- 核心功能完整

### 2. 企业版 (Commercial License)
- 需要购买许可证
- 按开发者数量计费
- 永久许可证
- 包含 1 年支持和更新
- 30 天免费试用

### 3. Enterprise Bundle
- AG Grid Enterprise + AG Charts Enterprise
- 集成图表企业版功能
- 统一许可证管理

## 技术亮点

### 1. 模块化架构
- 按需加载企业版功能
- 减小包体积
- 提高性能

### 2. 框架无关
- 支持 React, Angular, Vue, JavaScript
- 统一 API
- 框架特定优化

### 3. 文档系统
- Markdoc 扩展 Markdown
- 自定义标签系统
- 企业版功能自动标记
- 多框架示例自动生成

### 4. 示例系统
- 实时代码编辑
- 在线运行
- CodeSandbox 集成
- 多框架支持

## 总结

AG Grid 的文档项目展示了一个成熟的企业级产品如何组织和展示其功能：

1. **清晰的功能分级**: 社区版 vs 企业版
2. **完善的标记系统**: 企业版图标自动标记
3. **模块化架构**: 按需加载，优化性能
4. **丰富的文档**: 每个功能都有详细文档和示例
5. **灵活的许可证**: 试用、购买、Bundle 多种选择
6. **优秀的开发体验**: 实时示例、多框架支持

这种架构可以作为开发商业化组件库的参考模型。

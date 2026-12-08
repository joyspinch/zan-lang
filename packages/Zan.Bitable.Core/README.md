# Zan.Bitable.Core

Headless 多维表格（Bitable）核心引擎包（零 `Zan.Gui` 依赖）：

- **字段类型模型**：文本、数字、单选、多选、复选框、日期、链接、公式、人员、评分。
- **表与记录**：键控索引、多视图（表格视图 / 看板视图 / 画廊 / 表单）、撤销/重做历史。
- **跨字段公式引擎**：支持 `[字段名]` 引用、算术/比较/逻辑、`SUM/AVG/MIN/MAX/COUNT/ROUND/ABS/IF/AND/OR/NOT/CONCAT/LEN/UPPER/LOWER/TRIM/CONTAINS/TODAY` 与依赖环检测（`#CYCLE!`）。
- **查询引擎**：多条件筛选（`and`/`or`）、多列类型化稳定排序、分组与看板分栏、列汇总（计数/非空/求和/均值/最大/最小）。
- **持久化与互导**：`.zbit` JSON 双向无损读写，`.xlsx` 类型推断导入与样式化导出。

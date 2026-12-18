# Zan.Xlsx

xlsx（OOXML SpreadsheetML）读写 + 公式引擎。纯 headless，依赖 Zan.Office.Core（不依赖 Zan.Gui）。

- 公开 API 与选型备忘：[docs/API.md](docs/API.md)
- 部件覆盖：sharedStrings/inlineStr（含富文本 run）、styles.xml 基础解析（字体/填充/边框/对齐/numberFormat，走 StyleTable.Intern）、合并区、列宽/行高/冻结窗格、公式文本 + 缓存值、多 sheet、1900 日期序列值口径。
- 公式引擎：解析器（A1/区域/+-*/^%/比较/&/函数）→ 求值（错误值传播）→ 依赖图（区域前驱按已用包络截断）→ 脏标记增量重算 → 环检测（#REF! + 路径报告）。内置 45 函数，`FormulaFuncs.Register` 为扩展位。

## 批量导入与导出

按行处理文件时，用 `XlsxRowReader.ReadFile(path, sheetIndex, visit)` 和 `XlsxWriter.SaveRowsFile`。导入按工作簿顺序选择一张表，分块解压，把每行的值交给同步回调。共享字符串较多时会占用临时磁盘。回调可逐行或按固定批次入库，避免在调用方累积全部行。详见[逐行读取示例与限制](docs/API.md#逐行读取)。

## 连续打开可编辑工作簿

`XlsxReader.Load` 和 `LoadWithPassword` 可在同一实例上顺序调用。每次开始都会清空上次的诊断和 `package`，只有成功时才保留新的透传包。需要保留前一本工作簿的原始部件时，在下次加载前保存 `reader.package` 的引用。并发加载请分别创建读取器。

`Load` 和 `LoadWithPassword` 每个部件最多解压 64 MiB，首次读取的不同部件合计最多 256 MiB。读取器将单个部件限额和剩余额度中的较小值传入 ZIP 解压器。重复读取同一部件沿用原有计费规则。

## 大量文本的读写

`XlsxReader` 按部件借用 XML 解析工作区，逐行读取工作表。普通共享字符串直接取解码后的值，富文本额外保存格式和原始片段。完整的 ZIP 输入、当前部件的 XML 索引和工作簿模型仍占用内存。大批量平面数据导出可使用 `Zan.Data.Excel` 的流式接口。

`XlsxWriter.Save` 跨工作表合并普通文本，相同文本的不同富文本格式分别保留。`sharedStrings.xml` 的 `count` 统计实际写出的共享引用，`uniqueCount` 统计去重后的条目。公式文本缓存单独写入。保存结束后释放临时索引和样式构建表，保留 `error`、`warnings` 和调用方设置的 `package`。复用写入器保存其他工作簿前，请切换或清空 `package`。

## 直接保存到文件

若数据来自逐行读取的报表，可以直接调用 `writer.SaveRowsFile(layout, path, expected, rows, cols, output)`。`layout` 只提供空白单表和预先设置的样式、列宽、冻结窗格等信息。回调按行调用 `BeginRow` 和 `WriteCell`，文本直接写为内联字符串，避免按不同文本数量维护索引。详见[逐行保存示例](docs/API.md#逐行保存)。

`writer.SaveFile(book, path)` 将工作簿写到目标同目录的暂存文件，ZIP 封口并刷盘后替换目标。返回 `false` 时查看 `writer.error`。需要检查外部修改时，使用 `writer.SaveFile(book, path, expected)`，其中 `expected` 是打开时按原始字节捕获的 `OfficeFileVersion`。保存成功会同步版本基线。

普通模型导出按 256 KiB 分块压缩工作表数据和共享字符串。工作簿、共享字符串索引、样式及图表等仍占内存，单个大字段也可能使 XML 构建缓冲超过分块大小。启用版本检查会按 64 KiB 分块读取压缩文件计算摘要。设置 `writer.package` 后，工作表仍通过整份 XML 拼接以保留未知元素。带密码的 `SaveEncryptedFile` 在内存中完成加密，空密码走 `SaveFile`。输出使用经典 ZIP，受 `ZipWriter` 的 32 位大小限制。需要返回完整字节数组时使用 `Save`。

## 性能基准

从仓库根目录运行以下基准。默认用 13 个不同值，`unique` 用 32,768 个不同值。两组都写入 4,096 行、8 列并逐格核对，输出分别统计保存和加载的毫秒数及当前线程累计分配字节数。建表与核对在计时区间外。

```powershell
build/zanc.exe tests/perf/office/xlsx_strings.zan --auto-stdlib --package-project . --subsystem console --publish -o _scratch/xlsx_strings.exe
_scratch/xlsx_strings.exe
_scratch/xlsx_strings.exe unique
```

百万格基准在四张表各写 15,625 行、16 列，跨表复用 16,384 个含中文及 XML 特殊字符的值。`memory` 和 `file` 分别通过内存打包和分块保存写入文件，两者均计入刷盘和替换时间。`allocated` 表示保存阶段当前线程累计分配的字节数。进程峰值工作集需由外部工具单独采样。每次运行使用新路径，`verify` 独立读回并逐格检查。

```powershell
build/zanc.exe tests/perf/office/xlsx_file.zan --auto-stdlib --package-project . --subsystem console --publish -o _scratch/xlsx_file.exe
_scratch/xlsx_file.exe memory _scratch/memory.xlsx
_scratch/xlsx_file.exe file _scratch/file.xlsx
_scratch/xlsx_file.exe verify _scratch/memory.xlsx
_scratch/xlsx_file.exe verify _scratch/file.xlsx
```

## 编译命令（工作目录 = 仓库根）

```
# CLI 独立 exe（含 tools/xlsx2csv）
D:/project/zan-lang/build/zanc.exe $(find packages/Zan.Xlsx/src tools/xlsx2csv -name "*.zan"; find packages/Zan.Office.Core/src -name "*.zan") --auto-stdlib -o build/xlsx2csv.exe

# 探针（不含 tools/xlsx2csv——探针与 CLI 都有 Main，同编会抢入口）
D:/project/zan-lang/build/zanc.exe $(find packages/Zan.Xlsx/src -name "*.zan"; find packages/Zan.Office.Core/src -name "*.zan") _scratch/w2-xlsx/<探针>.zan --auto-stdlib -o build/<名字>.exe
```

## CLI

```
xlsx2csv <文件.xlsx> [sheet名] [--formulas] [--calc] [--all] [--sep=X]
```

退出码：0 成功；1 文件失败；2 未找到 sheet；3 参数错误。语料在 `tests/fixtures/xlsx/`（genfixtures 探针手工构造，不经过本包 writer，是 reader 的独立真值）。

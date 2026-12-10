# Zan.Office.Format

Excel 数字格式代码引擎：把格式代码（`0.00`、`#,##0`、`yyyy-mm-dd`、`[h]:mm:ss`、
`"¥"#,##0.00` 等）渲染成与 Excel `.Text` 一致的显示文本。纯 headless，依赖
Zan.Office.Core（不依赖 Zan.Gui）。

- 公开 API 与选型备忘：[docs/API.md](docs/API.md)
- 格式码 × 样例 × Excel 显示 × 本引擎显示对照表：[docs/format-codes.md](docs/format-codes.md)
- 黄金语料：`_scratch/w4-fmt/golden_fmt.txt`（Excel COM 逐格 `.Text`，68 码 × 53 值
  ≈ 3600 行；生成脚本 `gen_fmt_corpus.ps1`，断言探针 `conformance.zan`）
- 口径纪律：显示舍入全部以 Excel `.Text` 实测定标（不靠理论推断）：
  15 位有效数字先行舍入、1900 假闰日、整秒跨日进位、分数收敛子、条件节负号等
  细节见 API.md"实测口径"一节。

## 编译命令（工作目录 = 仓库根）

```
# conformance 探针（headless，不引 Gui）
D:/project/zan-lang/build/zanc.exe $(find packages/Zan.Office.Format/src packages/Zan.Office.Core/src -name "*.zan") _scratch/w4-fmt/conformance.zan --auto-stdlib -o build/fmt_conf.exe

# 零泄漏版
D:/project/zan-lang/build/zanc.exe $(find packages/Zan.Office.Format/src packages/Zan.Office.Core/src -name "*.zan") _scratch/w4-fmt/conformance.zan --auto-stdlib --check-leaks -o build/fmt_conf_leak.exe
```

## 使用范式

```
using Zan.Office.Format;

string s = FormatCode.Format(1234.5678, "#,##0.00");   // "1,234.57"
string d = FormatCode.Format(45658.0, "yyyy-mm-dd");   // "2025-01-01"
string g = FormatCode.General(0.30000000000000004);    // "0.3"（Excel General 口径）
string t = FormatCode.FormatCell(cellValue, code);     // CellValue 分派入口
```

# Zan.Xlsx

xlsx（OOXML SpreadsheetML）读写 + 公式引擎。纯 headless，依赖 Zan.Office.Core（不依赖 Zan.Gui）。

- 公开 API 与选型备忘：[docs/API.md](docs/API.md)
- 部件覆盖：sharedStrings/inlineStr（含富文本 run）、styles.xml 基础解析（字体/填充/边框/对齐/numberFormat，走 StyleTable.Intern）、合并区、列宽/行高/冻结窗格、公式文本 + 缓存值、多 sheet、1900 日期序列值口径。
- 公式引擎：解析器（A1/区域/+-*/^%/比较/&/函数）→ 求值（错误值传播）→ 依赖图（区域前驱按已用包络截断）→ 脏标记增量重算 → 环检测（#REF! + 路径报告）。内置 45 函数，`FormulaFuncs.Register` 为扩展位。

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

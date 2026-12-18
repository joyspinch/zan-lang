# Zan.Game.Idle — 放置类数值运行时

题材无关的放置（idle/incremental）数值件，把 legend / wuwei / server-game
三个模板各自手滚的等价逻辑抽干成库。全部 `long` 运算、渲染器无关
（不依赖 Gui/Zan.Game.Kit），纯逻辑可在无头测试里跑。

| 文件 | 内容 |
|---|---|
| `BigNum.zan` | 千进制后缀格式化（1.2K / 3.4M / 5.6B … Qa..Dc）+ 千分位分组文本 |
| `Curves.zan` | 指数成本（下一件/批量总价）、产出速率、逐级复合成长曲线，long 饱和钳制 |
| `Wallet.zan` | 多资源账本：Define/Add/TrySpend/TrySpendItems，cap 饱和、变更快照轮询、存档文本往返 |
| `Offline.zan` | 离线收益结算：24h 缺省封顶、时钟回拨安全、静默阈值与逐步/闭式判定 |

约定：成本/产出曲线参数一旦随版本发布就不可再改（会破坏存量存档的
购买力），调数值只能加新参数并做存档版本迁移。溢出策略一律"卡在
上限"而不是回绕——回绕会变负数，触发免费购买漏洞。

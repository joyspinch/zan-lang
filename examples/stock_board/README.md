# Zan.Gui.Charts v2 动态股票交易看板 (`stock_board`)

基于 `Zan.Gui` v2 + `Zan.Gui.Charts` v2 打造的实时模拟行情股票交易看板示例：

- **6 支自选标的实时跳动**：贵州茅台 (`600519`)、宁德时代 (`300750`)、比亚迪 (`002594`)、腾讯控股 (`00700`)、英伟达 (`NVDA`)、比特币 (`BTC-USDT`)，内置确定性模拟行情发生器，按 `1x / 2x / 4x` 实时推送盘中 Tick（先驱动当前 K 线高低收与成交量跳动，每 4 个 Tick 闭合一根新 K 线）。
- **专业主图 + 内嵌成交量副图**：支持 K 线 (`Candlestick`) / 美国线 (`OhlcBar`)、A 股红涨绿跌 / 国际绿涨红跌、空心阳线切换，并支持实时叠加 `MA5 + MA20`、`BOLL 布林带 (RangeArea)`、`VWAP` 与 `Heikin-Ashi 平均 K 线`。
- **多图联动技术副图**：下方独立副图支持一键切换 `MACD (DIF/DEA/HIST)`、`RSI(14)`、`KDJ(9,3,3)`，通过 `ChartLinkGroup` 与主图同步缩放、平移与十字线悬停。
- **右侧盘口深度 + 资金流瀑布**：实时渲染买卖十档盘口深度图 (`Depth`) 与主力/超大单/大单/中单/散户净流入瀑布图 (`Waterfall`)。

## 运行与自测

```bash
zanc examples/stock_board/StockBoard.zan --auto-stdlib --stdlib-path stdlib --pkg-dir ../zan-packages-split --strict-null --arc-guard --check-leaks -o build/stock_board
build/stock_board --self-test
build/stock_board
```

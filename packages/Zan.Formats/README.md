# Zan.Formats

Zan 官方统一多格式序列化套件，包含二进制与文本数据交换格式实现：

- **Zan.Formats.Bson**：MongoDB BSON 二进制 JSON 编码与解码
- **Zan.Formats.Cbor**：RFC 8949 简明二进制对象表示（CBOR）
- **Zan.Formats.MsgPack**：MessagePack 高效二进制序列化
- **Zan.Formats.Protobuf**：Protocol Buffers 基础 Wire 格式与 Varint 读写
- **Zan.Formats.Toml**：TOML 配置解析器
- **Zan.Formats.Yaml**：YAML 数据格式解析器
- **Zan.Formats.Csv**：RFC 4180 高性能 CSV 读写引擎

## CSV 导入

`Csv.Parse(text, 128, 50000)` 限制每条记录最多 128 个字段、最多 50000 条数据记录。表头同样受字段数限制，单独计行。`Csv.ParseSep(text, "\t", 128, 50000)` 可指定分隔符。超限抛出 `ArgumentException`。这两个重载无需修改进程级默认值。行列限额无法限制单字段字节数，接收文件时请另设文件大小上限。

`CsvTable` 持有输入文本。普通字段和仅带外层引号的字段共用原文，内部双写引号按需解码。批量读取时可以用 `CellView`，并在视图使用期间保留表对象。

## 快速使用

各格式均保持独立的专业命名空间，开箱即用：

```zan
using Zan.Formats.Bson;
using Zan.Formats.Cbor;
using Zan.Formats.MsgPack;
using Zan.Formats.Toml;
using Zan.Formats.Yaml;
using Zan.Formats.Csv;
```

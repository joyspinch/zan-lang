# Zan.Json

JSON 契约层（纯 Zan，无原生依赖）。基础 JSON（`JsonValue` / `JsonReader` /
`JsonSerializer`）在 `src/System/Json/`（或同包统一由 `using Zan.Json;` 提供）；
本包补上契约层的三块：**JSON Schema 校验**、**JSONPath 查询**、**JSON Patch 变换**。

`using Zan.Json;` 按需拉入——基础 JSON 与高级契约统一在此命名空间。

## 实体与动态数据

已知结构使用 `Json.Deserialize<T>` 和 `Json.Serialize<T>`。绑定会复用类型的字段映射，并在解析工作区内填充实体。`JsonWriter.WriteEntity<T>` 使用同一映射，适合在一个对象或数组中直接写入实体。

只读动态数据使用 `JsonDoc`。数组可用 `FirstChild`、`NextSibling` 按顺序遍历。对象用 `FirstProperty`、`NextProperty` 遍历属性，`PropertyValue` 读取值槽位，`PropertyName` 返回可独立保存的键名，`PropertyNameView` 返回借用视图。属性枚举保留输入顺序和重复键，键视图只在文档及底层缓冲有效期间使用。修改树时使用 `JsonValue`。

反复查找同一个宽对象的属性时，用 `IndexObject` 建一次索引，再用 `Get` 按键取得值槽位。`IndexObject` 对非对象或无效槽位返回 `null`。索引查找命中第一个同名属性，缺失时返回 `-1`。

```zan
JsonObjectIndex index = doc.IndexObject(doc.root);
if (index != null) {
    int count = doc.IntAt(index.Get("count"), 0);
}
```

索引复用文档的键与槽位。使用期间保持属性表、键字节和槽位布局稳定。`ParseBytes` 会复制所选区间，调用方之后可以复用原始字节数组。作用域文档的索引在同一回调内使用。只查少量键时可直接调用 `JsonDoc.Get`，遍历全部属性时可使用属性游标。

含大量转义字符串且只读取少量字段时，可以用 `JsonDoc.ParseScopedDeferred`。

```zan
int count = JsonDoc.ParseScopedDeferred<int>(json, (doc) => doc.PathInt("count", 0));
```

解析器在回调前校验全部输入，并立即解码转义键。带转义的字符串值在首次访问时解码并缓存。请在调用线程的同步回调内通过 `JsonDoc` 访问器读取，文档和 `StringView` 的有效期都限于该回调。需要带出文本时，返回 `StrAt` 或 `PathStr` 得到的 `string`。`Count` 用于数组和对象，按需模式的原始槽会在访问时更新，`escPool` 按键的解析顺序和值的首次读取顺序填充。需要读取大部分字符串时，可使用即时解码的 `JsonDoc.ParseScoped`。

## 按请求限制解析资源

服务端可以给单次解析传入 `JsonParseLimits(maxBytes, maxNodes, maxProperties, maxDepth)`。以下示例允许 1 MiB 的 UTF-8 源文本、50,000 个值节点、20,000 个属性和 64 层深度。

```zan
JsonParseLimits limits = new JsonParseLimits(1024 * 1024, 50000, 20000, 64);
JsonDoc doc = JsonDoc.Parse(json, limits);
int id = JsonDoc.ParseScopedDeferred<int>(json, limits, (d) => d.PathInt("id", 0));
```

`JsonDoc.ParseBytes(buf, off, len, limits)` 只计入所选区间。`JsonDoc.ParseScoped` 和 `ParseScopedDeferred` 都把限额放在回调前。`JsonValue.Parse(json, limits)` 和 `Json.Deserialize<T>(json, limits)` 同样支持限额。带限额的实体绑定先用文档解析器校验输入，再按字段映射绑定。省略限额或传入 `null` 时沿用默认解析路径。

- 所有限额均为非负整数，等于上限时仍可接受。字节数含空白，解析器在复制输入前检查。接收网络请求时还应在读取请求体时限制大小。
- 每个值（含根、容器和 `null`）各占一个节点。属性数累计所有对象的键值对，重复键分别计数。解析器在扫描时检查限额，超限抛出 `JsonException`，不会进入作用域回调。
- `MaxValueDepth()` 返回最深值的深度。根为 0，每个对象成员值或数组元素增加一层。指定的深度与全局 `JsonDoc.MaxDepth` 取较小值，无需为单次请求修改全局设置。

作用域解析为最多 4 MiB 的源文本复用线程工作区，超出时使用本次调用独占的缓冲。解析失败会释放租约。键缓存最多存放 256 个不超过 128 字节的键，更长的键照常解析。缓存容量与请求限额独立。

`JsonWriter.WriteEntity<T>` 会计入外层写入深度，序列化抛错时恢复缓冲和当前属性或数组状态。`WriteRaw` 和 `WriteRawProperty` 直接写入调用方已验证的 JSON 片段。

## 文件

| 文件 | 内容 |
|---|---|
| `JsonSchema.zan` | schema 入口（`Parse` / `Of` / `Validate` / `IsValid`）+ 校验结果与错误项 |
| `JsonSchemaValidator.zan` | 校验器（draft 2020-12 子集） |
| `JsonPath.zan` | JSONPath 解析与求值 |
| `JsonPatch.zan` | RFC 6902 补丁应用器 |
| `JsonPointer.zan` | JSON Pointer（RFC 6901）拆/拼与转义 |
| `JsonEqual.zan` | JSON 值深度比较（数字按数值比） |

## JSON Schema

```zan
using System;
using Zan.Json;

JsonSchema schema = JsonSchema.Parse(
    "{\"type\":\"object\",\"required\":[\"name\"],"
    + "\"properties\":{\"name\":{\"type\":\"string\",\"minLength\":2},"
    + "\"age\":{\"type\":\"integer\",\"minimum\":0}},"
    + "\"additionalProperties\":false}");

JsonSchemaResult r = schema.Validate(JsonValue.Parse("{\"name\":\"a\"}"));
if (!r.IsValid()) {
    Console.WriteLine(r.Message());   // /name: string is shorter than minLength [minLength]
}
```

支持的关键字：`type` / `enum` / `const` / `required` / `properties` /
`patternProperties` / `additionalProperties` / `items` / `prefixItems` /
`minItems` / `maxItems` / `uniqueItems` / `minimum` / `maximum` /
`exclusiveMinimum` / `exclusiveMaximum` / `multipleOf` / `minLength` /
`maxLength` / `pattern` / `allOf` / `anyOf` / `oneOf` / `not` / `$ref`。

边界：`$ref` 只解析本地指针；`$ref` 与同级关键字并存时只按 `$ref` 校验；
递归 schema 按实例深度限 64 层；字符串长度按码点数算。

## JSONPath

```zan
List<JsonValue> hits = JsonPath.Query(doc, "$.store.book[?(@.price > 10)].title");
JsonValue one = JsonPath.First(doc, "$.store.book[-1].title", null);
bool has = JsonPath.Exists(doc, "$..isbn");
```

支持：`$` 根、`.name` / `['name']`、`[*]`、`[0]` / `[-1]`、`[start:end]`、
`..name` / `..*`、`[?(条件)]`、逗号并接。条件支持 `@.field` 存在性与
`== != > >= < <=`（数字与字符串）。路径写错抛 `ArgumentException`。

## JSON Patch

```zan
JsonValue patched = JsonPatch.Apply(doc,
    "[{\"op\":\"replace\",\"path\":\"/a\",\"value\":9},"
    + "{\"op\":\"add\",\"path\":\"/b/1\",\"value\":7}]");
```

支持 `add` / `remove` / `replace` / `move` / `copy` / `test`，路径用 JSON
Pointer（`"-"` 表示数组末尾追加）。补丁应用在**副本**上并返回新文档，
原文档不动；失败抛 `JsonPatchException`。

## 依赖

`pattern` / `patternProperties` 用 `Zan.Text.RegularExpressions`
（`Zan.Text` 的正则引擎）；字符串长度用 stdlib `System.Text.Encoding`。

## 深度比较

`JsonEqual.DeepEquals` 忽略不同对象键之间的顺序。遇到重复键时，两边同名键的
数量必须一致，值按各自出现的顺序配对。数组仍逐项按顺序比较。
保有原始文本的数字按十进制有效位和指数比较，例如 `1` 与 `1.0e0` 相等。
需要保留超过 `double` 精度的输入时，使用 `JsonValue.NewNum` 传入原始数字文本。

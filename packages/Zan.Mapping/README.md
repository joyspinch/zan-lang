# Zan.Mapping

`Zan.Mapping` 提供两种对象映射方式，均由纯 Zan 实现，无需运行期反射。

- `MapProfile<TSource, TTarget>` 适合需要转换、校验和逐成员错误定位的业务规则。
- `GenMapping` 读取 `zanc --gen-meta` 导出的实体元数据，按约定生成可审查的 Zan 源码。

## 运行期映射

导入 `System`、`System.Collections.Generic` 和 `Zan.Mapping`。下面的示例将订单列表转成 DTO。

```zan
using System;
using System.Collections.Generic;
using Zan.Mapping;

class Order {
    public string code;
    public int amount;
}

class OrderDto {
    public string code;
    public int amount;
}

class OrderMapping {
    public static MappingResult<OrderDto> ConvertOrders(List<Order> orders) {
        MapProfile<Order, OrderDto> profile = new MapProfile<Order, OrderDto>(() => new OrderDto());
        profile.Member("code", (Order s, OrderDto d) => { d.code = s.code; return d; });
        profile.Member("amount", (Order s, OrderDto d) => {
            if (s.amount < 0) { throw new Exception("negative amount"); }
            d.amount = s.amount;
            return d;
        });
        return profile.TryMapList(orders);
    }
}
```

工厂负责为每条输入创建独立目标。`Member` 按注册顺序执行，每条规则都要返回修改后的目标，结构体的修改也会传给下一条规则。可用 `RuleCount`、`MemberName(index)`、`MemberNames()` 检查配置。同一线程可复用已配置好的档案。档案无并发保护。

| 调用 | 成功 | 失败 |
|---|---|---|
| `Map` | 返回目标 | 抛 `MappingException` |
| `TryMap` | 读取 `Target` | `IsError` 为真，`Target` 保持默认值 |
| `MapList` | 返回目标列表 | 抛 `MappingException`，带 `FailedIndex` |
| `TryMapList` | 读取 `Targets` | 首错即停，`Targets` 保留此前完整成功的元素 |

`MappingResult` 用 `Error`、`Member`、`Message` 定位失败，回调抛出的异常保留在 `Cause`。抛异常的入口使用 `MappingException.error`、`member`、`Message` 和 `InnerException`。错误消息可能包含业务异常文本，对外响应建议只传必要的错误码。

### 批量映射的边界

- `FailedIndex` 从 0 开始。成功、单条映射和缺少整个输入列表时为 `-1`。传入 `null` 列表得到 `InvalidSourceList` 和空引用 `Targets`。传入长度为 0 的列表则成功返回空列表。
- 输入元素为 `null` 时返回 `SourceNull`。缺少工厂、工厂抛异常或返回 `null` 时返回 `InvalidFactory`。存在工厂且无成员规则时，对非空元素返回 `NoRules`，不会调用工厂。成员函数缺失、抛异常或返回 `null` 时返回 `MemberFailed`。依赖空档案创建默认对象的调用方应直接调用工厂。
- 批内共用一个结果对象，先预留最多 256 个元素的空间，超过时再按输入长度预留。每次映射固定调用开始时的规则数，回调追加的规则从下次调用生效。
- 回调返回后若源列表版本发生变化（包括先删后补），当前项失败并报告 `InvalidSourceList`。请勿在回调中修改输入，直接按下标覆盖元素不会改变版本号。映射不会回滚回调对外部对象的修改。

### 值转换器

```zan
ValueConverter<int, string> toText = new ValueConverter<int, string>(
    "int2text", (int v) => v.ToString());
string text = toText.Apply(42);
bool ok = toText.TryConvert(1, out text);
```

直接调用 `Apply` 失败时抛 `MappingException`，错误码为 `ConvertFailed`，`member` 为转换器名。`TryConvert` 失败时返回 `false` 并把输出重置为默认值。成员规则内部调用 `Apply` 失败时，外层报告 `MemberFailed`，可从原始异常查看转换器详情。

## 生成期映射

先用 `zanc --gen-meta entities.json src/Order.zan` 导出包含源类型和目标类型的元数据。下例还需要导入 `Zan.Json` 和 `System.IO`。

```zan
JsonValue entities = JsonSerializer.Deserialize(File.ReadAllText("entities.json"));
string code = "";
string error = "";
if (GenMapping.TryEmitFromEntities(entities, "Order", "OrderDto",
                                   "OrderMapper", "Demo", true,
                                   out code, out error)) {
    File.WriteAllText("OrderMapper.zan", code);
}
```

`MatchByConvention` 返回配对结果。生成前可用 `UnmatchedByConvention` 查看未映射的目标成员。生成器只处理公开实例字段，先匹配同名同类型字段，再尝试一级扁平化，例如 `customer.name` 到 `customerName`。扁平化名称和类型名比较忽略 ASCII 大小写。一次配对只为命中的嵌套类型建立字段索引。

源类型或目标类型短名重名时，`TryEmitFromEntities` 返回 `false` 并填写 `error`。嵌套类型重名、扁平化存在多条可选路径、目标字段缺少类型等情况列入未匹配项。生成器不会自动调用转换器。需要自行指定路径时，可用 `MappingSpec.Members` 添加 `MappingMember("customer.name", "customerName")`。重复写入同一个目标字段会使 `TryEmit` 失败，`Emit` 会抛 `InvalidSpec`。

生成的 `Map` 在创建目标前检查源对象和每个中间路径。`WithListMap` 启用时还会生成按输入长度预留空间的 `MapList`。空引用列表、空引用元素或空引用中间路径会抛 `ArgumentNullException`。已有生成物需要重新生成后才能获得这些检查。

## 验证

- `tests/conformance/mapping_profile.zan` 覆盖类与结构体、成员规则、工厂、转换器、批次中断与重试、回调修改输入及规则。
- `tests/conformance/mapping_gen.zan` 覆盖配对、歧义、可见性、路径检查和非法规格。
- `tests/conformance/opt_wave34_core.out` 记录生成源码的完整示例。

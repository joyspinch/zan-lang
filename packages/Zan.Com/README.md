# Zan.Com

Windows 64 位 COM 自动化。基础调用使用 `using Zan.Com;`，事件和类型库分别按需导入 `Zan.Com.Events` 与 `Zan.Com.TypeLib`。不依赖 GUI。可视控件见 [Zan.Gui.ActiveX](../Zan.Gui.ActiveX/README.md)。

## 调用方法与属性

```zan
using System;
using Zan.Com;

class Program {
    static void Main() {
        using (var dict = ComObject.Create("Scripting.Dictionary")) {
            dict.Call("Add", "名字", "Zan");
            dict.Set("Item", "版本", 1);
            Console.WriteLine(dict.GetInt("Count"));
            Console.WriteLine(dict.Get("Item", "名字").AsString());
        }
    }
}
```

从仓库根目录运行 [完整示例](../../examples/activex/DictionaryDemo.zan)。

```powershell
build/zanc.exe examples/activex/DictionaryDemo.zan --auto-stdlib -o build/dictionary.exe
build/dictionary.exe
```

- `Create` 接受 ProgID 或标准 CLSID 字符串（可带大括号）。默认尝试本机进程内和进程外服务器。`Activate(id, 1)` 只允许进程内，`Activate(id, 4)` 只允许本机进程外。对接 Office 时还需安装对应组件。
- `Get` 和 `Call` 返回 `ComValue`。索引属性从左到右传索引，`Set` 或 `SetRef` 把要写入的值放在最后。`SetRef` 用于接口引用，例如 `dict.SetRef("Item", "child", ComValue.Object(child))`。
- `MemberId` 查找 DISPID。`InvokeId` 的标志 1、2、4、8 依次代表方法、读属性、写属性、写引用。调用失败抛 `ComException`，`Code` 保留 HRESULT。`Handle()` 返回借用指针。
- `int`、`bool`、`double`、`string` 可直接传入。另有 `ComValue.Long`、`Empty`、`Null`、`Missing`、`Object` 和 `Array`。支持保留内含零字符的 BSTR 和一维 `SAFEARRAY(VARIANT)`，数组按元素顺序转换为从 0 下标开始的 Zan 数组。暂不支持多维数组、其他类型的 SAFEARRAY、日期、货币、十进制和输出参数写回。遇到不支持的返回类型会抛异常。
- `ComObject` 在创建线程以 STA 初始化并平衡释放。创建、调用、订阅和释放应在同一线程完成。已在 MTA 的线程会返回 `RPC_E_CHANGED_MODE`。需要消息的组件应使用有消息循环的 STA。
- `GetObject` 和 `CallObject` 返回独立引用，使用 `using` 释放。`Get` 或 `Call` 可能返回对象或含对象的数组时，也请用 `using` 管理返回值。`TakeObject()` 把引用转交调用者。输入的对象和数组只在调用期间借用。`Dispose()` 不代替服务器自身的 `Quit` 或文档的 `Close`。

## 订阅事件

```zan
using (var doc = ComObject.Create("Msxml2.DOMDocument.6.0")) {
    doc.Set("async", false);
    using (var sub = ComSubscription.Subscribe(doc,
            "3EFAA427-272F-11D2-836F-0000F87A7782", Changed)) {
        doc.Call("loadXML", "<root/>");
    }
}
```

导入 `Zan.Com.Events`。`Changed` 的签名为 `static void Changed(int id, ComValue[] args)`。传入厂商声明的 **事件分发接口 IID**，不能传普通方法接口 IID。回调参数按声明顺序排列，回调结束后自动释放，处理器抛出的异常可通过 `LastError` 查看。仅支持回到订阅 STA 的 IDispatch 连接点，不支持原生自定义 vtable 事件、跨线程直接回调或可写的取消参数。先释放订阅再关闭事件源。见 [MSXML 测试](../../tests/conformance/com_automation.zan)。

如果已知类型库路径和事件接口名，还可导入 `Zan.Com.Events.Named`、`Zan.Com.TypeLib`，按事件名订阅。接口描述可复用。

```zan
string xml = Environment.GetEnvironmentVariable("SystemRoot") + "\\System32\\msxml6.dll";
ComInterface events = NamedComEvents.Source(xml, "XMLDOMDocumentEvents");
using (var named = doc.On(events, "onreadystatechange", (ComValue[] args) => {
    Console.WriteLine("状态已改变");
})) {
    doc.Call("loadXML", "<root/>");
}
```

## 从类型库生成封装

从可信的 `.tlb` 或带类型库资源的 `.dll`、`.ocx`、`.exe` 读取分发接口。`LoadTypeLibEx` 使用 `REGKIND_NONE`，不注册文件。先列出接口，再选择一个生成到新文件。

```powershell
build/zanc.exe packages/Zan.Com/tools/ImportCom.zan --auto-stdlib -o build/import-com.exe
build/import-com.exe "$env:SystemRoot\System32\scrrun.dll"
build/import-com.exe "$env:SystemRoot\System32\scrrun.dll" IDictionary build/DispatchIDictionary.zan
```

编译应用时一并传入生成的 `.zan`。在上例 `dict` 的 `using` 块中可以写 `var api = new DispatchIDictionary(dict);`，然后调用 `api.CallAdd("键", 1)` 和 `api.GetCount()`。生成类借用原对象，按 DISPID 调用。生成器为常见标量生成类型签名，复杂类型保留 `ComValue`，可选参数显式传 `ComValue.Missing()`。不生成自定义 vtable、枚举、类工厂或 COM 服务端。运行时也可用 `ComTypeLibrary.Read(path)` 读取接口名、IID、成员名、参数类型和 DISPID。

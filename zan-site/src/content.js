import { documents, documentHref } from './documentation.js';
import { ecosystemPackages as packages } from './ecosystem.js';

export const distributionRepo = 'https://github.com/joyspinch/zanlang';
export const downloadsUrl = distributionRepo;
export { ecosystemPackages as packages } from './ecosystem.js';

export const examples = {
  adt: {
    filename: 'adt_match.zan',
    output: '带载荷泛型 ADT + 穷尽 switch 模式匹配与 when 守卫',
    code: `using System;\n\nenum Shape {\n    Circle(double radius),\n    Rect(double w, double h),\n    Point\n}\n\nclass Program {\n    static double Area(Shape s) => s switch {\n        Shape.Circle(var r) when r > 10.0 => r * r * 3.0,\n        Shape.Circle(var r) => r * r * 3.14,\n        Shape.Rect(var w, var h) => w * h,\n        Shape.Point => 0.0\n    };\n\n    static void Main() {\n        Console.WriteLine(Area(Shape.Rect(4.0, 5.0))); // 20\n    }\n}`,
  },
  binding: {
    filename: 'binding.zan',
    output: '编译器原生双向 Binding<T>：零反射同步控件与模型',
    code: `using System;\n\nclass User { public string Name; }\nclass Input { public Binding<string> Data; }\n\nclass Program {\n    static void Main() {\n        var u = new User { Name = "alice" };\n        var input = new Input();\n        input.Data = u.Name;       // 编译器降级为双向绑定访问器\n        input.Data.Set("bob");\n        Console.WriteLine(u.Name); // 输出: bob\n    }\n}`,
  },
  gui: {
    filename: 'native_gui.zan',
    output: '声明式 HTML/CSS 直接投影为原生控件（零 Chromium）',
    code: `using Gui;\nusing Gui.Markup;\n\n// HTML 片段在运行期由 Zan.Gui.Markup 投影到 138 个原生控件\nstring ui = """\n  <div class="card">\n    <h2 data-bind="title"></h2>\n    <button data-on-click="save">保存配置</button>\n  </div>\n""";\n\nvar handlers = new HtmlHandlers();\nhandlers.Add("save", () => SaveConfig());\nControl root = Html.Load(app, ui, handlers, ".");`,
  },
  async: {
    filename: 'async_task.zan',
    output: '无栈状态机 async/await + 多 worker 原生协程并发',
    code: `using System;\n\nclass Program {\n    static async int CubeAsync(int n) {\n        await Task.Yield();\n        return n * n * n;\n    }\n\n    static void Main() {\n        Task<int> a = Task.Run(CubeAsync(3));\n        Task<int> b = Task.Run(CubeAsync(4));\n        Console.WriteLine(a.Result + b.Result); // 91\n    }\n}`,
  },
  values: {
    filename: 'span_zero_copy.zan',
    output: '值语义 struct + Span<byte> 零拷贝视图，无 GC 停顿',
    code: `using System;\nusing System.Interop;\n\nstruct Point { public int X; public int Y; }\n\n// 紧凑值类型 + 零拷贝 Span 视图直控内存，配合边界检查消除\nnint mem = NativeMemory.Alloc(4096);\ntry {\n    Span<byte> buf = new Span<byte>(mem, 4096);\n    buf[0] = 0x5A;\n    buf[4095] = 0xFF;\n} finally {\n    NativeMemory.Free(mem);\n}`,
  },
  interop: {
    filename: 'native_abi.zan',
    output: '直接 DllImport + 显式内存布局，无缝对接 C ABI 与系统 API',
    code: `using System;\n\n[StructLayout(LayoutKind.Explicit)]\nstruct Word {\n    [FieldOffset(0)] public int All;\n    [FieldOffset(0)] public byte B0;\n    [FieldOffset(3)] public byte B3;\n}\n\nclass NativeClock {\n    [DllImport("kernel32.dll")]\n    static extern long GetTickCount64();\n\n    static void Main() => Console.WriteLine(GetTickCount64());\n}`,
  },
};

export const aiSteps = {
  context: {
    label: 'zan_start_here',
    intro: '先读取项目入口、纯 Zan 工具链能力与开发约定。以下内容为流程示意。',
    body: '{\n  "step": "inspect project, SDK and pure-Zan toolchain",\n  "next": "look up exact symbols and source windows"\n}',
    next: 'lookup',
  },
  lookup: {
    label: 'zan_lookup_symbol',
    intro: '查询真实签名与源码位置（支持精确命名空间裁剪校验）；结果以本机 SDK 为准。',
    body: '{\n  "query": "Html.Load",\n  "package": "Zan.Gui.Markup",\n  "next": "read exact overloads and source window"\n}',
    next: 'build',
  },
  build: {
    label: 'zan_compile',
    intro: '编译目标源码，读取结构化诊断码与行号；多文件工程传入完整源码目录或文件集。',
    body: '{\n  "command": "zanc ./src -g --strict-runtime -o build/app.exe",\n  "diagnostics": []\n}',
    next: 'refine',
  },
  refine: {
    label: 'zan_gui_snapshot',
    intro: '实跑验证行为、检查 --check-leaks 孤儿环报表或核对 GUI 控件树快照。',
    body: '{\n  "leaks": 0,\n  "guiControls": "verified",\n  "status": "ready for --publish"\n}',
    next: 'context',
  },
};

export const guides = Object.fromEntries(documents.map(item => [item.id, { ...item, nav: item.title, href: documentHref(item.id) }]));
export const searchItems = [
  { title: '为什么是 Zan：痛点与语言对比', description: '与 C#/.NET、Rust/C++、Go、Electron 逐项对比，看 Zan 解决的四大工程痛点。', keywords: '痛点 对比 C# Rust Go C++ Electron 性能 体积 自举', kind: 'SECTION', section: 'pain-points', icon: 'shield' },
  { title: '真实项目示例与模板', description: '原生控件画廊、图表、数据库示例与 Zan 项目模板。', keywords: '示例 模板 gallery example', kind: 'SECTION', section: 'examples', icon: 'code' },
  { title: '采用前常见问题', description: 'C# 与 .NET 兼容边界、ZCSL 商用分发、原生依赖、平台支持和问题反馈。', keywords: 'FAQ 商用 授权 分发 依赖 反馈 ZCSL', kind: 'SECTION', section: 'faq', icon: 'book' },
  ...documents.map(item => ({ title: item.title, description: item.description, keywords: item.keywords, kind: 'GUIDE', guide: item.id, icon: item.icon })),
  ...packages.map(item => ({ title: item.name, description: item.description, keywords: `${item.title} ${item.namespaces.join(' ')}`, kind: 'PACKAGE', package: item.name, icon: item.icon })),
];

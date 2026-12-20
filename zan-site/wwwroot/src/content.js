import { msg } from './messages.js';
import { documents } from './documentation.js';
import { ecosystemPackages as packages } from './ecosystem.js';

export const distributionRepo = 'https://github.com/joyspinch/zanlang';
export const downloadsUrl = distributionRepo;
export { ecosystemPackages as packages } from './ecosystem.js';

export const examples = {
  adt: {
    filename: 'adt_match.zan',
    output: msg.genericADTsWithPayloadsExhaustive,
    code: `using System;\n\nenum Shape {\n    Circle(double radius),\n    Rect(double w, double h),\n    Point\n}\n\nclass Program {\n    static double Area(Shape s) => s switch {\n        Shape.Circle(var r) when r > 10.0 => r * r * 3.0,\n        Shape.Circle(var r) => r * r * 3.14,\n        Shape.Rect(var w, var h) => w * h,\n        Shape.Point => 0.0\n    };\n\n    static void Main() {\n        Console.WriteLine(Area(Shape.Rect(4.0, 5.0))); // 20\n    }\n}`,
  },
  binding: {
    filename: 'binding.zan',
    output: msg.compilerNativeBindingTKeeps,
    code: `using System;\n\nclass User { public string Name; }\nclass Input { public Binding<string> Data; }\n\nclass Program {\n    static void Main() {\n        var u = new User { Name = "alice" };\n        var input = new Input();\n        input.Data = u.Name;       // ${msg.bindingComment}\n        input.Data.Set("bob");\n        Console.WriteLine(u.Name); // ${msg.outputComment}\n    }\n}`,
  },
  gui: {
    filename: 'native_gui.zan',
    output: msg.mapHTMLAndCSSTo,
    code: `using Gui;\nusing Gui.Markup;\n\n// ${msg.guiComment}\nstring ui = """\n  <div class="card">\n    <h2 data-bind="title"></h2>\n    <button data-on-click="save">${msg.saveSettings}</button>\n  </div>\n""";\n\nvar handlers = new HtmlHandlers();\nhandlers.Add("save", () => SaveConfig());\nControl root = Html.Load(app, ui, handlers, ".");`,
  },
  async: {
    filename: 'async_task.zan',
    output: msg.stacklessAsyncAwaitAndMulti,
    code: `using System;\n\nclass Program {\n    static async int CubeAsync(int n) {\n        await Task.Yield();\n        return n * n * n;\n    }\n\n    static void Main() {\n        Task<int> a = Task.Run(CubeAsync(3));\n        Task<int> b = Task.Run(CubeAsync(4));\n        Console.WriteLine(a.Result + b.Result); // 91\n    }\n}`,
  },
  values: {
    filename: 'span_zero_copy.zan',
    output: msg.valueStructsAndZeroCopy,
    code: `using System;\nusing System.Interop;\n\nstruct Point { public int X; public int Y; }\n\n// ${msg.spanComment}\nnint mem = NativeMemory.Alloc(4096);\ntry {\n    Span<byte> buf = new Span<byte>(mem, 4096);\n    buf[0] = 0x5A;\n    buf[4095] = 0xFF;\n} finally {\n    NativeMemory.Free(mem);\n}`,
  },
  interop: {
    filename: 'native_abi.zan',
    output: msg.dllimportAndExplicitMemoryLayout,
    code: `using System;\n\n[StructLayout(LayoutKind.Explicit)]\nstruct Word {\n    [FieldOffset(0)] public int All;\n    [FieldOffset(0)] public byte B0;\n    [FieldOffset(3)] public byte B3;\n}\n\nclass NativeClock {\n    [DllImport("kernel32.dll")]\n    static extern long GetTickCount64();\n\n    static void Main() => Console.WriteLine(GetTickCount64());\n}`,
  },
};

export const aiSteps = {
  context: {
    label: 'zan_start_here',
    intro: msg.readProjectEntryPointsToolchain,
    body: '{\n  "step": "inspect project, SDK and pure-Zan toolchain",\n  "next": "look up exact symbols and source windows"\n}',
    next: 'lookup',
  },
  lookup: {
    label: 'zan_lookup_symbol',
    intro: msg.checkActualSignaturesAndSource,
    body: '{\n  "query": "Html.Load",\n  "package": "Zan.Gui.Markup",\n  "next": "read exact overloads and source window"\n}',
    next: 'build',
  },
  build: {
    label: 'zan_compile',
    intro: msg.compileTheProjectAndRead,
    body: '{\n  "command": "zanc ./src -g --strict-runtime -o build/app.exe",\n  "diagnostics": []\n}',
    next: 'refine',
  },
  refine: {
    label: 'zan_gui_snapshot',
    intro: msg.runTheProgramInspectCheck,
    body: '{\n  "leaks": 0,\n  "guiControls": "verified",\n  "status": "ready for --publish"\n}',
    next: 'context',
  },
};

export const guides = Object.fromEntries(documents.map(item => [item.id, { ...item, nav: item.title, href: `./docs/${item.id}.html` }]));
export const searchItems = [
  { title: msg.whyZanLanguageComparisons, description: msg.compareZanWithCNET, keywords: msg.comparisonCRustGoC, kind: 'SECTION', section: 'pain-points', icon: 'shield' },
  { title: msg.projectsAndTemplates, description: msg.nativeControlsChartsDatabaseExamples, keywords: msg.examplesTemplatesGallery, kind: 'SECTION', section: 'examples', icon: 'code' },
  { title: msg.frequentlyAskedQuestions, description: msg.cAndNETCompatibilityZCSL, keywords: msg.faqCommercialLicensingDistributionDependencies, kind: 'SECTION', section: 'faq', icon: 'book' },
  ...documents.map(item => ({ title: item.title, description: item.description, keywords: item.keywords, kind: 'GUIDE', guide: item.id, icon: item.icon })),
  ...packages.map(item => ({ title: item.name, description: item.description, keywords: `${item.title} ${item.namespaces.join(' ')}`, kind: 'PACKAGE', package: item.name, icon: item.icon })),
];

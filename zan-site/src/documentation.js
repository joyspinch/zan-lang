export const documentationDate = '2026-12-09';

// Markdown 是正文唯一来源；页面、搜索和 AI 导出由构建器一起生成。
export const documents = [
  { id: 'overview', title: '认识 Zan', description: '语言定位、解决的工程痛点、与主流语言对比、纯 Zan 自举架构与商用许可。', keywords: 'AOT LLVM ARC C# Rust Go Electron 痛点 对比 自举 ZCSL 语言概览', group: '开始', icon: 'spark' },
  { id: 'quickstart', title: '安装与第一个程序', description: '准备 SDK，编译运行，组织多文件项目、调试诊断与原生发布。', keywords: '安装 Hello World Main auto-stdlib publish debug', group: '开始', icon: 'arrow' },
  { id: 'language', title: '语法与程序结构', description: '声明、精确命名空间裁剪、控制流、模式匹配、异常与资源清理。', keywords: 'using namespace if foreach switch try catch finally var 精确裁剪', group: '语言', icon: 'code' },
  { id: 'types', title: '类型与抽象', description: '基础类型、类、结构体、带载荷 ADT 联合体、泛型、Binding 绑定糖、委托与模式。', keywords: 'class struct interface enum ADT Option Result Binding delegate lambda generic tuple pattern char', group: '语言', icon: 'code' },
  { id: 'memory', title: '内存与资源生命周期', description: 'ARC、weak、孤儿引用环路径诊断、空值、集合别名、UTF-8 字符串和显式释放。', keywords: 'retain release weak null Dispose Close using UTF-8 字节 引用环 check-leaks arc-guard', group: '语言', icon: 'shield' },
  { id: 'async', title: '异步与并发', description: 'async/await 状态机、Task、多 worker 调度器、Channel、取消与同步原语。', keywords: 'Task.Spawn Task.Run Task<T> Channel CancellationToken ZAN_CO_WORKERS 协程', group: '语言', icon: 'network' },
  { id: 'interop', title: '原生互操作', description: 'DllImport、C ABI、结构体布局、NativeMemory、零拷贝视图和平台条件编译。', keywords: 'DllImport extern unsafe Marshal StructLayout nint sizeof fixed Span', group: '语言', icon: 'chip' },
  { id: 'libraries', title: '标准库与应用开发', description: '分层能力体系：138 控件原生 GUI、无头 Office/协同、3D/CAD、网络服务端、数据库、AI 与游戏。', keywords: 'System Gui HTML CSS Binding Office Xlsx Docx Render3D Cad Media Workflow JsonValue HTTP 数据库 MCP 游戏', group: '应用与工具', icon: 'box' },
  { id: 'packages', title: '扩展包完整目录', description: '当前全部 88 个第一方包的用途、实际命名空间、状态与许可，一页检索。', keywords: 'package zan.pkg namespace 包管理 生态 88', group: '应用与工具', icon: 'box', generated: true },
  { id: 'tooling', title: '工具链与发布', description: '纯 Zan 自举 zanc、调试/发布双档、孤儿环诊断、RequestProfiler、移动打包与 LSP/DAP。', keywords: 'CLI LSP DAP check-leaks strict-runtime emit-apk emit-ipa emit-hap api embed RequestProfiler', group: '应用与工具', icon: 'chip' },
  { id: 'platforms', title: '平台支持与边界', description: '按编译、运行、GUI 与打包维度，查看 7 大平台与 RISC-V 目标的实际支持进展。', keywords: 'Windows Linux macOS Android iOS OpenHarmony HAP APK IPA WASI RISC-V', group: '应用与工具', icon: 'chip', generated: true },
  { id: 'ai', title: '让 AI 正确使用 Zan', description: '源码透明上下文、文档读取顺序、MCP 接入、真实 API 查询与编译运行验证闭环。', keywords: 'LLM llms.txt llms-full.txt agent MCP Cursor Claude Code Copilot', group: 'AI', icon: 'spark' },
];

export function documentHref(id) {
  return `./docs/${id}.html`;
}

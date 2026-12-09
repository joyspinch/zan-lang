import { packageCatalog } from './package-catalog.js';
import { packageTitles as titles, packageDescriptions } from './package-guide.js';

// 实际包名、状态与许可来自构建时的清单；这里仅维护中文导览与场景分类。
export const standardLibrary = [
  { name: 'System', title: '语言与运行基础', description: '日期时间、数值转换、异常、环境信息、GC/内存观测与原生互操作。', icon: 'chip' },
  { name: 'System.Collections', title: '集合与缓冲', description: '队列、栈、链表、集合、并发容器与对象/数组池。', icon: 'data' },
  { name: 'System.IO', title: '基础文件读写', description: '文件、目录、文件流和字节缓冲；压缩、监视与映射见 Zan.IO。', icon: 'box' },
  { name: 'System.Text', title: '文本编码', description: 'UTF-8/UTF-16 文本编码与字节处理；正则、拼音与模板见 Zan.Text。', icon: 'code' },
  { name: 'System.Threading', title: '协程、线程与同步', description: '线程、定时器、取消令牌、Channel 通道、TaskCompletionSource 与原子/锁原语。', icon: 'chip' },
  { name: 'System.DependencyInjection', title: '依赖注入', description: '轻量级服务注册、作用域解析与依赖生命周期管理。', icon: 'box' },
  { name: 'System.Diagnostics', title: '活动追踪', description: '基础活动与诊断钩子；结构化日志、进程与指标见 Zan.Diagnostics。', icon: 'network' },
  { name: 'System.Interop', title: '原生互操作工具', description: 'NativeMemory、动态库加载、Marshal 结构体布局与平台接口辅助。', icon: 'code' },
  { name: 'System.Runtime.Intrinsics', title: '处理器向量能力', description: '跨平台 Vector128 / Vector256 SIMD 封装与硬件特性检测。', icon: 'chip' },
];

const groups = [
  {
    id: 'desktop',
    title: '原生界面、3D 与媒体',
    description: '138 个原生控件、HTML/CSS 声明式界面、GPU 3D/CAD、免 FFmpeg 硬件解码、设计器与多内核浏览器嵌入。',
    icon: 'screen',
    example: '专业工作台：用 HTML/CSS + Binding<T> 搭建原生主窗口，嵌入数据表格、图表、CAD 或工作流画布，零 Chromium 打包。',
    names: [
      'Zan.Gui', 'Zan.Gui.Markup', 'Zan.Gui.Browser', 'Zan.Gui.WebView', 'Zan.Gui.Cef', 'Zan.Gui.Firefox',
      'Zan.Browser.Firefox', 'Zan.Gui.Charts', 'Zan.Gui.CodeEditor', 'Zan.Gui.DataTable', 'Zan.Gui.Designer',
      'Zan.Gui.Workplace', 'Zan.Gui.Cad', 'Zan.Gui.Workflow', 'Zan.Gui.Media', 'Zan.Gui.Barcode', 'Zan.Gui.Testing',
      'Zan.Render3D', 'Zan.Drawing', 'Zan.Media', 'Zan.Industrial', 'Zan.Barcode', 'Zan.Pdf',
    ],
  },
  {
    id: 'server',
    title: '服务端、协议与实时协同',
    description: '全栈网络协议、原生 Web 服务、DAG 工作流、多人文档实时协同、后台任务与消息队列。',
    icon: 'network',
    example: '高并发业务网关：直接编译为静态 musl ELF，跑 HTTP/2 + WebSocket + MQTT，内建阶段级 RequestProfiler 追踪耗时。',
    names: [
      'Zan.Net', 'Zan.Ssh', 'Zan.Kafka', 'Zan.RabbitMQ', 'Zan.Web', 'Zan.Mvc', 'Zan.Hosting', 'Zan.Jobs',
      'Zan.Caching', 'Zan.Messaging', 'Zan.Validation', 'Zan.Mapping', 'Zan.Resilience',
      'Zan.Workflow', 'Zan.Office.Collab', 'Zan.Office.Collab.Net', 'Zan.Office.Workflow',
    ],
  },
  {
    id: 'data',
    title: '数据、数据库与无头 Office',
    description: '多数据库/ORM/嵌入式 ZanDb、BM25 全文检索、列式 DataFrame，以及零 GUI 的完整 Excel/Word/PPT/多维表套件。',
    icon: 'data',
    example: '自动化报表引擎：读取大体积 .xlsx 执行公式重算、聚合分析并直接导出带中文的 PDF，无需安装 Office 或浏览器。',
    names: [
      'Zan.Configuration', 'Zan.Json', 'Zan.Xml', 'Zan.Formats', 'Zan.Text', 'Zan.TextLayout', 'Zan.Linq',
      'Zan.Data', 'Zan.DataFrame', 'Zan.Tensor',
      'Zan.Office.Core', 'Zan.Office.Format', 'Zan.Office.Pdf', 'Zan.Xlsx', 'Zan.Docx', 'Zan.Pptx', 'Zan.Bitable.Core',
    ],
  },
  {
    id: 'game',
    title: '游戏引擎与玩法套件',
    description: '与渲染解耦的固定步长帧循环、无头仿真架构，以及按玩法拆分的 7 大可复用游戏机制包。',
    icon: 'game',
    example: '确定性玩法核：同一份核心规则代码既可在服务端权威无头跑测，又能挂载原生 2D/3D 宿主实机运行。',
    names: [
      'Zan.Game', 'Zan.Game.Arpg', 'Zan.Game.Board', 'Zan.Game.Cards', 'Zan.Game.Extraction',
      'Zan.Game.Factory', 'Zan.Game.Idle', 'Zan.Game.Tactics', 'Zan.Resources',
    ],
  },
  {
    id: 'system',
    title: '系统集成与安全运维',
    description: '桌面集成、硬件传感器、国密加密与 JWT、文件压缩监视、结构化日志与原子应用更新。',
    icon: 'chip',
    example: '企业客户端：系统托盘常驻、国密通信、目录监控备份，并内置带校验和的断点续传增量更新。',
    names: [
      'Zan.Desktop', 'Zan.Companion', 'Zan.Hardware', 'Zan.IO', 'Zan.Diagnostics',
      'Zan.Security', 'Zan.Globalization', 'Zan.AppUpdate',
    ],
  },
  {
    id: 'integration',
    title: 'AI、商业 SDK 与工程工具',
    description: '大模型/RAG/Agent 套件、对象存储、Web3、8 大商业与安防 SDK，以及 Lua 脚本、CLI、测试与基准工具。',
    icon: 'spark',
    example: '企业智能体应用：集成 Zan.Ai 本地 RAG 检索与按子域裁剪的微信/电商/安防 SDK，单二进制直接交付。',
    names: [
      'Zan.Ai', 'Zan.Oss', 'Zan.Web3', 'Zan.Sdk.Core', 'Zan.Sdk.Wechat', 'Zan.Sdk.Taobao', 'Zan.Sdk.Alimama',
      'Zan.Sdk.OceanEngine', 'Zan.Sdk.Jd', 'Zan.Sdk.Jushuitan', 'Zan.Sdk.Hikvision', 'Zan.Sdk.Steam',
      'Zan.Scripting', 'Zan.Cli', 'Zan.Testing', 'Zan.Bench', 'Zan.Commercial',
    ],
  },
];

export const ecosystemPackages = packageCatalog.map(item => {
  const group = groups.find(group => group.names.includes(item.name)) || groups.find(group => group.id === 'integration');
  const description = packageDescriptions[item.name] || item.description;
  return { ...item, description, href: `./docs/packages.html#${item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, category: group.id, title: titles[item.name] || item.name, icon: group.icon, tags: item.namespaces.slice(0, 2) };
});

export const ecosystemGroups = groups.map(({ names, ...group }) => ({ ...group, packages: ecosystemPackages.filter(item => item.category === group.id).map(item => item.name) }));

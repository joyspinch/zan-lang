import { msg } from './messages.js';
import { packageCatalog } from './package-catalog.js';
import { packageTitles as titles, packageDescriptions } from './package-guide.js';

// 实际包名、状态与许可来自构建时的清单；这里仅维护中文导览与场景分类。
export const standardLibrary = [
  { name: 'System', title: msg.languageAndRuntime, description: msg.datesConversionsExceptionsEnvironmentMemory, icon: 'chip' },
  { name: 'System.Collections', title: msg.collectionsAndBuffers, description: msg.queuesStacksListsSetsConcurrent, icon: 'data' },
  { name: 'System.IO', title: msg.basicFileIO, description: msg.filesDirectoriesStreamsAndByte, icon: 'box' },
  { name: 'System.Text', title: msg.textEncoding, description: msg.utf8UTF16And, icon: 'code' },
  { name: 'System.Threading', title: msg.tasksAndSynchronization, description: msg.threadsTimersCancellationChannelsTaskCompletionSource, icon: 'chip' },
  { name: 'System.DependencyInjection', title: msg.dependencyInjection, description: msg.serviceRegistrationScopedResolutionAnd, icon: 'box' },
  { name: 'System.Diagnostics', title: msg.activityTracing, description: msg.activityAndDiagnosticHooksSee, icon: 'network' },
  { name: 'System.Interop', title: msg.nativeInteropUtilities, description: msg.nativememoryDynamicLibrariesMarshalLayouts, icon: 'code' },
  { name: 'System.Runtime.Intrinsics', title: msg.cpuVectors, description: msg.portableVector128AndVector256SIMD, icon: 'chip' },
];

const groups = [
  {
    id: 'desktop',
    title: msg.nativeUI3DAndMedia,
    description: msg.label138NativeControlsHTMLCSS,
    icon: 'screen',
    example: msg.buildANativeWorkbenchWith,
    names: [
      'Zan.Gui', 'Zan.Gui.ActiveX', 'Zan.Gui.Markup', 'Zan.Gui.Browser', 'Zan.Gui.WebView', 'Zan.Gui.Cef', 'Zan.Gui.Firefox',
      'Zan.Browser.Firefox', 'Zan.Gui.Charts', 'Zan.Gui.CodeEditor', 'Zan.Gui.DataTable', 'Zan.Gui.DataTable.Office', 'Zan.Gui.Designer',
      'Zan.Gui.Workplace', 'Zan.Gui.Cad', 'Zan.Gui.Workflow', 'Zan.Gui.Media', 'Zan.Gui.Barcode', 'Zan.Gui.Testing',
      'Zan.Render3D', 'Zan.Modeling', 'Zan.Drawing', 'Zan.Media',
      'Zan.Capture', 'Zan.Midi', 'Zan.Ocr', 'Zan.Speech',
      'Zan.Industrial', 'Zan.Barcode', 'Zan.Pdf',
    ],
  },
  {
    id: 'server',
    title: msg.serversAndCollaboration,
    description: msg.networkingNativeWebServicesDAG,
    icon: 'network',
    example: msg.deployAStaticMuslGateway,
    names: [
      'Zan.Net', 'Zan.Ssh',
      'Zan.Discovery', 'Zan.Snmp',
      'Zan.Kafka', 'Zan.RabbitMQ', 'Zan.Web', 'Zan.Mvc', 'Zan.Hosting', 'Zan.Jobs',
      'Zan.Caching', 'Zan.Messaging', 'Zan.Validation', 'Zan.Mapping', 'Zan.Resilience',
      'Zan.Workflow', 'Zan.Office.Collab', 'Zan.Office.Collab.Net', 'Zan.Office.Workflow',
    ],
  },
  {
    id: 'data',
    title: msg.dataAndHeadlessOffice,
    description: msg.databasesORMEmbeddedZanDbBM25,
    icon: 'data',
    example: msg.recalculateLargeWorkbooksAggregateRows,
    names: [
      'Zan.Configuration', 'Zan.Json', 'Zan.Xml', 'Zan.Formats', 'Zan.Text', 'Zan.TextLayout', 'Zan.Linq',
      'Zan.Data', 'Zan.DataFrame', 'Zan.Tensor',
      'Zan.Office.Core', 'Zan.Office.Format', 'Zan.Office.Pdf', 'Zan.Xlsx', 'Zan.Docx', 'Zan.Pptx', 'Zan.Bitable.Core',
    ],
  },
  {
    id: 'game',
    title: msg.gamesAndSimulations,
    description: msg.aFixedStepSimulationLoop,
    icon: 'game',
    example: msg.runTheSameGameRules,
    names: [
      'Zan.Game', 'Zan.Game.Arpg', 'Zan.Game.Board', 'Zan.Game.Cards', 'Zan.Game.Extraction',
      'Zan.Game.Factory', 'Zan.Game.Gui', 'Zan.Game.Idle', 'Zan.Game.Net',
      'Zan.Gamepad',
      'Zan.Game.Tactics', 'Zan.Resources',
    ],
  },
  {
    id: 'system',
    title: msg.systemIntegrationAndSecurity,
    description: msg.desktopIntegrationSensorsSMCryptography,
    icon: 'chip',
    example: msg.buildATrayAppWith,
    names: [
      'Zan.Desktop', 'Zan.Com', 'Zan.Companion', 'Zan.Hardware',
      'Zan.Bluetooth', 'Zan.Can', 'Zan.Dmx', 'Zan.Gpio', 'Zan.Keychain', 'Zan.Nfc', 'Zan.SerialPort', 'Zan.Usb',
      'Zan.IO', 'Zan.Diagnostics',
      'Zan.Security', 'Zan.Globalization', 'Zan.AppUpdate',
    ],
  },
  {
    id: 'integration',
    title: msg.aiSDKsAndDevelopmentTools,
    description: msg.llmsRetrievalAgentsObjectStorage,
    icon: 'spark',
    example: msg.combineLocalRetrievalViaZan,
    names: [
      'Zan.Ai', 'Zan.Oss', 'Zan.Web3', 'Zan.Sdk.Core', 'Zan.Sdk.Hikvision', 'Zan.Sdk.Steam',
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

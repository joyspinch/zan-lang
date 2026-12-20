import type { WorkflowNode, WorkflowNodeTemplate, ZanWorkflowGraph } from './workflow-types';
import { DEFAULT_NODE_WIDTH, snapCoord } from './workflow-geometry';

/** 通用多领域节点目录（AI / 多模态剪辑 / 业务自动化 / IoT 与数据管线）。 */
export function createDefaultNodeCatalog(): WorkflowNodeTemplate[] {
  return [
    {
      type: 'trigger.input',
      category: 'trigger',
      categoryLabel: '触发与输入',
      title: '任务触发器',
      subtitle: 'Webhook / 定时 / 手动',
      color: '#0284c7',
      inputs: [],
      outputs: [
        { id: 'flow', label: '触发信号', dataType: 'flow', multiple: true },
        { id: 'payload', label: '输入载荷', dataType: 'json', multiple: true }
      ],
      defaultParams: { mode: 'manual', cron: '' },
      paramSchema: [
        {
          key: 'mode',
          label: '触发方式',
          kind: 'select',
          options: [
            { label: '手动执行', value: 'manual' },
            { label: 'Webhook 回调', value: 'webhook' },
            { label: '定时调度', value: 'cron' }
          ]
        },
        { key: 'cron', label: 'Cron 表达式', kind: 'text', placeholder: '0 */15 * * *' }
      ]
    },
    {
      type: 'ai.llm',
      category: 'ai',
      categoryLabel: 'AI 与智能体',
      title: '大语言模型',
      subtitle: '提示词推理 / 结构化输出',
      color: '#285ec7',
      inputs: [
        { id: 'prompt', label: '提示词', dataType: 'text' },
        { id: 'context', label: '上下文', dataType: 'any' }
      ],
      outputs: [
        { id: 'text', label: '生成文本', dataType: 'text', multiple: true },
        { id: 'json', label: '结构化数据', dataType: 'json', multiple: true }
      ],
      defaultParams: { model: 'gemini-2.5-pro', temperature: 0.7, systemPrompt: '你是专业的企业智能助手。' },
      paramSchema: [
        {
          key: 'model',
          label: '模型',
          kind: 'select',
          options: [
            { label: 'Gemini 2.5 Pro', value: 'gemini-2.5-pro' },
            { label: 'Gemini 2.5 Flash', value: 'gemini-2.5-flash' },
            { label: 'DeepSeek-V3', value: 'deepseek-v3' },
            { label: '本地 Ollama', value: 'ollama-local' }
          ]
        },
        { key: 'temperature', label: '温度', kind: 'number', min: 0, max: 2, step: 0.1 },
        { key: 'systemPrompt', label: '系统提示词', kind: 'textarea', placeholder: '设定角色与输出要求...' }
      ]
    },
    {
      type: 'ai.rag',
      category: 'ai',
      categoryLabel: 'AI 与智能体',
      title: '知识库检索',
      subtitle: '向量召回 / 重排',
      color: '#7c3aed',
      inputs: [{ id: 'query', label: '检索问句', dataType: 'text' }],
      outputs: [{ id: 'docs', label: '命中片段', dataType: 'json', multiple: true }],
      defaultParams: { collection: 'enterprise_docs', topK: 5 },
      paramSchema: [
        { key: 'collection', label: '知识库集合', kind: 'text' },
        { key: 'topK', label: 'Top-K', kind: 'number', min: 1, max: 20, step: 1 }
      ]
    },
    {
      type: 'media.clip',
      category: 'media',
      categoryLabel: '音视频与多模态',
      title: '视频素材加载',
      subtitle: '读取本地/对象存储媒体',
      color: '#e11d48',
      inputs: [{ id: 'trigger', label: '触发', dataType: 'flow' }],
      outputs: [
        { id: 'video', label: '视频轨', dataType: 'video', multiple: true },
        { id: 'audio', label: '音频轨', dataType: 'audio', multiple: true }
      ],
      defaultParams: { source: 'assets/raw_clip.mp4', fps: 30 },
      paramSchema: [
        { key: 'source', label: '素材路径/URL', kind: 'text' },
        { key: 'fps', label: '目标帧率', kind: 'number', min: 15, max: 60, step: 1 }
      ]
    },
    {
      type: 'media.asr',
      category: 'media',
      categoryLabel: '音视频与多模态',
      title: 'ASR 语音转字幕',
      subtitle: '自动切分时间轴与字幕',
      color: '#d97706',
      inputs: [{ id: 'audio', label: '音频输入', dataType: 'audio' }],
      outputs: [{ id: 'script', label: '字幕文本', dataType: 'text', multiple: true }],
      defaultParams: { language: 'zh-CN', diarize: true },
      paramSchema: [
        { key: 'language', label: '识别语种', kind: 'text' },
        { key: 'diarize', label: '区分说话人', kind: 'boolean' }
      ]
    },
    {
      type: 'media.compose',
      category: 'media',
      categoryLabel: '音视频与多模态',
      title: '视频合成导出',
      subtitle: '字幕烧录 / 转场 / MP4 编码',
      color: '#e11d48',
      inputs: [
        { id: 'video', label: '视频轨', dataType: 'video' },
        { id: 'script', label: '分镜/字幕', dataType: 'text' }
      ],
      outputs: [{ id: 'out', label: '成片输出', dataType: 'video', multiple: true }],
      defaultParams: { resolution: '1920x1080', codec: 'h264' },
      paramSchema: [
        {
          key: 'resolution',
          label: '分辨率',
          kind: 'select',
          options: [
            { label: '1080P (16:9)', value: '1920x1080' },
            { label: '竖屏 1080P (9:16)', value: '1080x1920' },
            { label: '4K UHD', value: '3840x2160' }
          ]
        },
        { key: 'codec', label: '编码器', kind: 'text' }
      ]
    },
    {
      type: 'logic.branch',
      category: 'logic',
      categoryLabel: '流程与数据',
      title: '条件路由',
      subtitle: '按表达式分流下游分支',
      color: '#0284c7',
      inputs: [{ id: 'input', label: '输入数据', dataType: 'any' }],
      outputs: [
        { id: 'true', label: '满足条件', dataType: 'any', multiple: true },
        { id: 'false', label: '否则分支', dataType: 'any', multiple: true }
      ],
      defaultParams: { expression: 'score >= 80' },
      paramSchema: [{ key: 'expression', label: '条件表达式', kind: 'text', placeholder: 'amount > 10000' }]
    },
    {
      type: 'action.webhook',
      category: 'action',
      categoryLabel: '输出与集成',
      title: 'Webhook / 通知',
      subtitle: 'HTTP 回调 / 站内通知 / 写库',
      color: '#16a34a',
      inputs: [{ id: 'payload', label: '输出内容', dataType: 'any' }],
      outputs: [],
      defaultParams: { url: '/api/hooks/notify', method: 'POST' },
      paramSchema: [
        { key: 'url', label: '目标地址', kind: 'text' },
        {
          key: 'method',
          label: 'HTTP 方法',
          kind: 'select',
          options: [
            { label: 'POST', value: 'POST' },
            { label: 'PUT', value: 'PUT' }
          ]
        }
      ]
    }
  ];
}

export function instantiateNode(
  tpl: WorkflowNodeTemplate,
  x: number,
  y: number,
  indexHint = 1
): WorkflowNode {
  return {
    id: `n_${Date.now().toString(36)}_${indexHint}_${Math.random().toString(36).slice(2, 5)}`,
    type: tpl.type,
    category: tpl.category,
    title: tpl.title,
    subtitle: tpl.subtitle,
    x: snapCoord(x, true),
    y: snapCoord(y, true),
    w: tpl.w || DEFAULT_NODE_WIDTH,
    color: tpl.color || '',
    collapsed: false,
    inputs: tpl.inputs.map(p => ({ ...p })),
    outputs: tpl.outputs.map(p => ({ ...p })),
    params: { ...tpl.defaultParams },
    paramSchema: tpl.paramSchema ? tpl.paramSchema.map(f => ({ ...f })) : undefined,
    status: 'idle',
    progress: 0,
    durationMs: 0
  };
}

/** 内置 4 套跨领域工作流范例（一键切换体验）。 */
export function createScenarioPreset(scenario: string): ZanWorkflowGraph {
  const catalog = createDefaultNodeCatalog();
  const pick = (type: string) => catalog.find(c => c.type === type) || catalog[0];

  if (scenario === 'ai-agent') {
    const n1 = { ...instantiateNode(pick('trigger.input'), 80, 180, 1), id: 'n_in', title: '用户提问入口', subtitle: 'Chat / API 请求' };
    n1.outputs = [{ id: 'query', label: '用户问题', dataType: 'text', multiple: true }];
    const n2 = { ...instantiateNode(pick('ai.rag'), 400, 120, 2), id: 'n_rag' };
    const n3 = { ...instantiateNode(pick('ai.llm'), 740, 160, 3), id: 'n_llm', title: 'Agent 推理回复' };
    const n4 = { ...instantiateNode(pick('action.webhook'), 1080, 160, 4), id: 'n_out', title: '流式回复输出' };
    return {
      version: 1,
      name: 'AI Agent 知识库问答编排',
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [n1, n2, n3, n4],
      edges: [
        { id: 'e1', fromNode: 'n_in', fromPort: 'query', toNode: 'n_rag', toPort: 'query' },
        { id: 'e2', fromNode: 'n_in', fromPort: 'query', toNode: 'n_llm', toPort: 'prompt' },
        { id: 'e3', fromNode: 'n_rag', fromPort: 'docs', toNode: 'n_llm', toPort: 'context' },
        { id: 'e4', fromNode: 'n_llm', fromPort: 'text', toNode: 'n_out', toPort: 'payload' }
      ],
      groups: [
        { id: 'g1', title: '检索增强生成（RAG）', x: 360, y: 70, w: 660, h: 270, color: '#285ec7' }
      ]
    };
  }

  if (scenario === 'iot-rule') {
    const n1 = { ...instantiateNode(pick('trigger.input'), 80, 180, 1), id: 'n_mqtt', title: 'MQTT 主题订阅', subtitle: 'sensors/+/telemetry' };
    const n2 = { ...instantiateNode(pick('logic.branch'), 420, 180, 2), id: 'n_filter', title: '温度阈值过滤', subtitle: 'temp > 75.0' };
    const n3 = { ...instantiateNode(pick('action.webhook'), 780, 100, 3), id: 'n_alert', title: '高危告警推送', subtitle: '钉钉 / 企微 / 铃铛' };
    const n4 = { ...instantiateNode(pick('action.webhook'), 780, 280, 4), id: 'n_store', title: '时序数据归档', subtitle: '写入 SQLite / DB' };
    return {
      version: 1,
      name: 'IoT 设备遥测规则流转',
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [n1, n2, n3, n4],
      edges: [
        { id: 'e1', fromNode: 'n_mqtt', fromPort: 'payload', toNode: 'n_filter', toPort: 'input' },
        { id: 'e2', fromNode: 'n_filter', fromPort: 'true', toNode: 'n_alert', toPort: 'payload', label: '越限' },
        { id: 'e3', fromNode: 'n_filter', fromPort: 'false', toNode: 'n_store', toPort: 'payload', label: '正常' }
      ],
      groups: []
    };
  }

  // 默认：AI 视频剪辑工作流
  const n1 = { ...instantiateNode(pick('media.clip'), 80, 180, 1), id: 'n_clip' };
  const n2 = { ...instantiateNode(pick('media.asr'), 400, 260, 2), id: 'n_asr' };
  const n3 = { ...instantiateNode(pick('ai.llm'), 720, 260, 3), id: 'n_script', title: 'AI 分镜与高光剪辑' };
  const n4 = { ...instantiateNode(pick('media.compose'), 1060, 180, 4), id: 'n_compose' };
  return {
    version: 1,
    name: 'AI 视频自动剪辑管线',
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [n1, n2, n3, n4],
    edges: [
      { id: 'e1', fromNode: 'n_clip', fromPort: 'audio', toNode: 'n_asr', toPort: 'audio' },
      { id: 'e2', fromNode: 'n_asr', fromPort: 'script', toNode: 'n_script', toPort: 'prompt' },
      { id: 'e3', fromNode: 'n_clip', fromPort: 'video', toNode: 'n_compose', toPort: 'video' },
      { id: 'e4', fromNode: 'n_script', fromPort: 'text', toNode: 'n_compose', toPort: 'script' }
    ],
    groups: [
      { id: 'g1', title: 'AI 字幕与脚本理解', x: 360, y: 200, w: 640, h: 220, color: '#7c3aed' }
    ]
  };
}

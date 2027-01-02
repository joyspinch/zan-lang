/**
 * ZanWorkflowGraph v1 — 跨端统一无限画布工作流协议（AdminUI 与 Zan.Gui.Workflow 共用同一 JSON IR）
 *
 * 适用于 AI 多模态/视频剪辑、Agent/RAG 编排、企业审批流、IoT 规则引擎、ETL 数据管线与架构白板。
 */

export type WorkflowPortDataType = 'any' | 'text' | 'json' | 'image' | 'video' | 'audio' | 'flow';

export type WorkflowNodeStatus = 'idle' | 'running' | 'done' | 'error';

export interface WorkflowPort {
  id: string;
  label: string;
  dataType: WorkflowPortDataType;
  multiple?: boolean;
}

export interface WorkflowPreview {
  kind: 'text' | 'image' | 'metrics';
  value?: string;
  imageUrl?: string;
}

export interface WorkflowParamField {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'number' | 'select' | 'boolean';
  options?: Array<{ label: string; value: string }>;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
}

export interface WorkflowNode {
  id: string;
  type: string;
  category: string;
  title: string;
  subtitle?: string;
  x: number;
  y: number;
  w: number;
  h?: number;
  color?: string;
  collapsed?: boolean;
  inputs: WorkflowPort[];
  outputs: WorkflowPort[];
  params: Record<string, unknown>;
  paramSchema?: WorkflowParamField[];
  status?: WorkflowNodeStatus;
  progress?: number;
  durationMs?: number;
  preview?: WorkflowPreview;
}

export interface WorkflowEdge {
  id: string;
  fromNode: string;
  fromPort: string;
  toNode: string;
  toPort: string;
  dataType?: WorkflowPortDataType;
  label?: string;
  animated?: boolean;
}

export interface WorkflowGroup {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
  collapsed?: boolean;
}

export interface AlignmentGuide {
  axis: 'x' | 'y';
  coord: number;
  from: number;
  to: number;
}

export interface WorkflowClipboardFragment {
  kind: 'zan-workflow-fragment';
  version: 1;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface WorkflowViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface ZanWorkflowGraph {
  version: 1;
  name: string;
  viewport: WorkflowViewport;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  groups: WorkflowGroup[];
}

export interface WorkflowNodeTemplate {
  type: string;
  category: string;
  categoryLabel: string;
  title: string;
  subtitle: string;
  color?: string;
  w?: number;
  inputs: WorkflowPort[];
  outputs: WorkflowPort[];
  defaultParams: Record<string, unknown>;
  paramSchema?: WorkflowParamField[];
}

export interface WorkflowPageConf {
  PageType?: string;
  title?: string;
  subtitle?: string;
  scenario?: string;
  readOnly?: boolean;
  allowCycles?: boolean;
  dataUrl?: string;
  saveUrl?: string;
  runUrl?: string;
  graph?: Partial<ZanWorkflowGraph>;
  catalog?: WorkflowNodeTemplate[];
}

export const PORT_TYPE_META: Record<WorkflowPortDataType, { label: string; color: string }> = {
  any: { label: '任意', color: '#64748b' },
  text: { label: '文本', color: '#16a34a' },
  json: { label: '数据', color: '#285ec7' },
  image: { label: '图像', color: '#7c3aed' },
  video: { label: '视频', color: '#e11d48' },
  audio: { label: '音频', color: '#d97706' },
  flow: { label: '流程', color: '#0284c7' }
};

import { nextTick, ref, type Ref } from 'vue';
import { request } from '@/service/request';
import { cloneGraph, normalizeWorkflowGraph } from './core/workflow-engine';
import type { ZanWorkflowGraph } from './core/workflow-types';

export interface UseWorkflowPersistenceOptions {
  graph: Ref<ZanWorkflowGraph>;
  selectedNodeIds: Ref<Set<string>>;
  selectedEdgeId: Ref<string>;
  pushHistory: () => void;
  fitToView: (animate?: boolean) => void;
  getSaveUrl: () => string | undefined;
}

export function useWorkflowPersistence(options: UseWorkflowPersistenceOptions) {
  const { graph, selectedNodeIds, selectedEdgeId, pushHistory, fitToView, getSaveUrl } = options;
  const saving = ref(false);

  async function handleSave() {
    if (saving.value) return;
    saving.value = true;
    try {
      const payload = cloneGraph(graph.value);
      const saveUrl = getSaveUrl();
      if (saveUrl) {
        const res = await request({ url: saveUrl, method: 'post', data: payload });
        if (res?.error) {
          window.$message?.error((res.error as { message?: string })?.message || '保存工作流失败');
          return;
        }
        window.$message?.success('工作流已保存到服务端');
        return;
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(payload.name || 'workflow').replace(/[\\/:*?"<>|]+/g, '_')}.zanflow.json`;
      a.click();
      URL.revokeObjectURL(url);
      window.$message?.success('已导出 .zanflow.json（可与 Zan.Gui 桌面端互通）');
    } finally {
      saving.value = false;
    }
  }

  async function handleImportFile(file: File) {
    try {
      const raw = JSON.parse(await file.text());
      pushHistory();
      graph.value = normalizeWorkflowGraph(raw);
      selectedNodeIds.value = new Set();
      selectedEdgeId.value = '';
      nextTick(() => fitToView());
      window.$message?.success(`已导入工作流：${graph.value.name}`);
    } catch {
      window.$message?.error('无效的 .zanflow.json 文件');
    }
  }

  return {
    saving,
    handleSave,
    handleImportFile
  };
}

import { ref, type ComputedRef, type Ref } from 'vue';
import type { ZanWorkflowGraph } from './core/workflow-types';
import { cloneGraph } from './core/workflow-engine';
import { extractClipboardFragment, pasteClipboardFragment } from './core/workflow-interactions';

export interface UseWorkflowHistoryOptions {
  graph: Ref<ZanWorkflowGraph>;
  selectedNodeIds: Ref<Set<string>>;
  selectedEdgeId: Ref<string>;
  readOnly: ComputedRef<boolean>;
  snapEnabled: Ref<boolean>;
  maxHistory?: number;
}

export function useWorkflowHistory(options: UseWorkflowHistoryOptions) {
  const maxHistory = options.maxHistory ?? 60;
  const historyPast = ref<ZanWorkflowGraph[]>([]);
  const historyFuture = ref<ZanWorkflowGraph[]>([]);
  let memoryClipboard = '';
  let inspectorUndoArmed = false;

  function pushHistory() {
    historyPast.value.push(cloneGraph(options.graph.value));
    if (historyPast.value.length > maxHistory) historyPast.value.shift();
    historyFuture.value = [];
  }

  function undo() {
    if (historyPast.value.length === 0) return;
    historyFuture.value.push(cloneGraph(options.graph.value));
    options.graph.value = historyPast.value.pop()!;
    options.selectedNodeIds.value = new Set();
    options.selectedEdgeId.value = '';
  }

  function redo() {
    if (historyFuture.value.length === 0) return;
    historyPast.value.push(cloneGraph(options.graph.value));
    options.graph.value = historyFuture.value.pop()!;
    options.selectedNodeIds.value = new Set();
    options.selectedEdgeId.value = '';
  }

  function beginInspectorEdit() {
    if (!inspectorUndoArmed && !options.readOnly.value) {
      pushHistory();
      inspectorUndoArmed = true;
    }
  }

  function endInspectorEdit() {
    inspectorUndoArmed = false;
  }

  async function copySelectionToClipboard() {
    const frag = extractClipboardFragment(options.graph.value, options.selectedNodeIds.value);
    if (!frag) return;
    const text = JSON.stringify(frag, null, 2);
    memoryClipboard = text;
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // fallback to in-memory clipboard
    }
    window.$message?.success(`已复制 ${frag.nodes.length} 个节点（可跨端粘贴到 Zan.Gui 桌面画布）`);
  }

  async function pasteFromClipboard(offsetX = 40, offsetY = 40) {
    if (options.readOnly.value) return;
    let text = memoryClipboard;
    try {
      const clip = await navigator.clipboard?.readText();
      if (clip && clip.trim().startsWith('{')) text = clip;
    } catch {
      // use memoryClipboard
    }
    if (!text) return;
    const pasted = pasteClipboardFragment(text, offsetX, offsetY, options.snapEnabled.value);
    if (!pasted) return;
    pushHistory();
    options.graph.value.nodes.push(...pasted.nodes);
    options.graph.value.edges.push(...pasted.edges);
    options.selectedNodeIds.value = new Set(pasted.nodes.map(n => n.id));
    options.selectedEdgeId.value = '';
    window.$message?.success(`已粘贴 ${pasted.nodes.length} 个节点`);
  }

  return {
    historyPast,
    historyFuture,
    pushHistory,
    undo,
    redo,
    beginInspectorEdit,
    endInspectorEdit,
    copySelectionToClipboard,
    pasteFromClipboard
  };
}

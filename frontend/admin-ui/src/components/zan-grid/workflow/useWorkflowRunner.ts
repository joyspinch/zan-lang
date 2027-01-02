import { ref, type ComputedRef, type Ref } from 'vue';
import type { WorkflowNode, ZanWorkflowGraph } from './core/workflow-types';
import { cloneGraph, topologicalLayers } from './core/workflow-engine';
import { computeNodeCacheKey, parseSseChunk } from './core/workflow-interactions';

export interface WorkflowRunCacheEntry {
  cacheKey: string;
  durationMs: number;
  previewValue: string;
}

export interface UseWorkflowRunnerOptions {
  graph: Ref<ZanWorkflowGraph>;
  nodeById: ComputedRef<Map<string, WorkflowNode>>;
  getRunUrl: () => string | undefined;
}

export function useWorkflowRunner(options: UseWorkflowRunnerOptions) {
  const running = ref(false);
  const runCache = ref<Map<string, WorkflowRunCacheEntry>>(new Map());

  let runCancelled = false;
  let runAbortCtrl: AbortController | null = null;

  function applySseEventToGraph(evt: ReturnType<typeof parseSseChunk>['events'][number]) {
    if (!evt.nodeId) return;
    const node = options.nodeById.value.get(evt.nodeId);
    if (!node) return;
    node.status = evt.status;
    node.progress = evt.progress;
    node.durationMs = evt.durationMs;
    if (evt.cacheHit) {
      node.preview = { kind: 'text', value: '缓存命中 · 0ms' };
    } else if (evt.error) {
      node.preview = { kind: 'text', value: evt.error };
    } else if (evt.preview) {
      node.preview = { kind: 'text', value: evt.preview };
    }
    for (const e of options.graph.value.edges) {
      if (e.toNode === evt.nodeId) {
        e.animated = evt.status === 'running';
      }
    }
  }

  function stopRun() {
    runCancelled = true;
    runAbortCtrl?.abort();
    runAbortCtrl = null;
    running.value = false;
  }

  async function handleRun() {
    if (running.value) {
      stopRun();
      return;
    }
    runCancelled = false;
    running.value = true;

    for (const n of options.graph.value.nodes) {
      n.status = 'idle';
      n.progress = 0;
      n.durationMs = 0;
    }
    for (const e of options.graph.value.edges) e.animated = false;

    const runUrl = options.getRunUrl();
    if (runUrl) {
      runAbortCtrl = new AbortController();
      try {
        const resp = await fetch(runUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
          body: JSON.stringify(cloneGraph(options.graph.value)),
          signal: runAbortCtrl.signal
        });
        if (!resp.ok) {
          window.$message?.error(`工作流运行失败（HTTP ${resp.status}）`);
          return;
        }
        const ctype = resp.headers.get('content-type') || '';
        if (ctype.includes('text/event-stream') && resp.body) {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          let cacheHits = 0;
          while (!runCancelled) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const parsed = parseSseChunk(buf);
            buf = parsed.rest;
            for (const evt of parsed.events) {
              if (evt.cacheHit) cacheHits += 1;
              applySseEventToGraph(evt);
            }
          }
          if (!runCancelled) {
            window.$message?.success(
              cacheHits > 0 ? `服务端流式执行完成（${cacheHits} 个节点命中缓存）` : '服务端流式执行完成'
            );
          }
        } else {
          window.$message?.success('服务端已受理并完成工作流执行');
        }
      } catch (err: unknown) {
        if (!(err instanceof Error && err.name === 'AbortError')) {
          window.$message?.error(err instanceof Error && err.message ? err.message : '工作流运行失败');
        }
      } finally {
        for (const e of options.graph.value.edges) e.animated = false;
        runAbortCtrl = null;
        running.value = false;
      }
      return;
    }

    // 本地拓扑流式试跑（带节点级哈希缓存：未改动上游自动命中缓存秒跳过）
    const layers = topologicalLayers(options.graph.value.nodes, options.graph.value.edges);
    const resolvedKeys = new Map<string, string>();
    let cacheHits = 0;

    for (const layer of layers) {
      if (runCancelled) break;
      const layerSet = new Set(layer);
      const toCompute: Array<{ node: WorkflowNode; key: string }> = [];

      for (const id of layer) {
        const node = options.nodeById.value.get(id);
        if (!node) continue;
        const upstream: Record<string, string> = {};
        for (const e of options.graph.value.edges) {
          if (e.toNode === id) {
            upstream[`${e.toPort}<-${e.fromNode}.${e.fromPort}`] = resolvedKeys.get(e.fromNode) || '';
          }
        }
        const key = computeNodeCacheKey(node, upstream);
        resolvedKeys.set(id, key);
        const cached = runCache.value.get(id);
        if (cached && cached.cacheKey === key) {
          cacheHits += 1;
          node.status = 'done';
          node.progress = 100;
          node.durationMs = 0;
          node.preview = { kind: 'text', value: `缓存命中 · 0ms` };
        } else {
          node.status = 'running';
          node.progress = 35;
          toCompute.push({ node, key });
        }
      }

      if (toCompute.length > 0) {
        for (const e of options.graph.value.edges) {
          e.animated = layerSet.has(e.toNode);
        }
        await new Promise(resolve => setTimeout(resolve, 320));
        if (runCancelled) break;
        for (const { node, key } of toCompute) {
          node.status = 'done';
          node.progress = 100;
          node.durationMs = 90 + Math.floor(Math.random() * 180);
          const val = `已完成（${node.durationMs}ms）`;
          node.preview = { kind: 'text', value: val };
          runCache.value.set(node.id, { cacheKey: key, durationMs: node.durationMs, previewValue: val });
        }
      }
    }
    for (const e of options.graph.value.edges) e.animated = false;
    running.value = false;
    if (!runCancelled) {
      window.$message?.success(
        cacheHits > 0 ? `工作流试跑完成（${cacheHits} 个节点命中缓存跳过）` : '工作流试跑完成'
      );
    }
  }

  function clearRunCache() {
    runCache.value.clear();
    window.$message?.info('已清空节点运行缓存');
  }

  return {
    running,
    runCache,
    handleRun,
    clearRunCache,
    stopRun
  };
}

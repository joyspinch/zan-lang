import { computed, onBeforeUnmount, ref, type Ref } from 'vue';
import {
  DEFAULT_NODE_WIDTH,
  computeFitViewport,
  estimateNodeHeight,
  screenToWorld,
  zoomAtPoint
} from './core/workflow-engine';
import { isLodOverview } from './core/workflow-interactions';
import type { WorkflowViewport, ZanWorkflowGraph } from './core/workflow-types';

export const MINIMAP_W = 168;
export const MINIMAP_H = 104;

export interface UseWorkflowViewportOptions {
  stageRef: Ref<HTMLElement | null>;
  graph: Ref<ZanWorkflowGraph>;
  selectedNodeIds: Ref<Set<string>>;
  wheelMode: Ref<'mouse' | 'trackpad'>;
}

export function useWorkflowViewport(options: UseWorkflowViewportOptions) {
  const { stageRef, graph, selectedNodeIds, wheelMode } = options;

  const stageWidth = ref(1200);
  const stageHeight = ref(720);
  const lodOverview = computed(() => isLodOverview(graph.value.viewport.zoom));

  let cameraRaf = 0;
  let stageResizeObs: ResizeObserver | null = null;

  function cancelCameraAnimation() {
    if (cameraRaf) {
      cancelAnimationFrame(cameraRaf);
      cameraRaf = 0;
    }
  }

  function animateViewportTo(target: WorkflowViewport, durationMs = 180) {
    cancelCameraAnimation();
    const startVp = { ...graph.value.viewport };
    const startAt = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startAt) / durationMs);
      const ease = 1 - (1 - t) ** 3;
      graph.value.viewport = {
        x: startVp.x + (target.x - startVp.x) * ease,
        y: startVp.y + (target.y - startVp.y) * ease,
        zoom: startVp.zoom + (target.zoom - startVp.zoom) * ease
      };
      if (t < 1) {
        cameraRaf = requestAnimationFrame(step);
      } else {
        cameraRaf = 0;
      }
    };
    cameraRaf = requestAnimationFrame(step);
  }

  const stageGridStyle = computed(() => {
    const z = graph.value.viewport.zoom;
    const step = Math.max(10, 20 * z);
    const bx = ((graph.value.viewport.x % step) + step) % step;
    const by = ((graph.value.viewport.y % step) + step) % step;
    return {
      backgroundSize: `${step.toFixed(2)}px ${step.toFixed(2)}px`,
      backgroundPosition: `${bx.toFixed(2)}px ${by.toFixed(2)}px`
    };
  });

  const worldTransformStyle = computed(() => {
    const { x, y, zoom } = graph.value.viewport;
    return {
      transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${zoom})`
    };
  });

  const zoomPercent = computed(() => `${Math.round(graph.value.viewport.zoom * 100)}%`);

  const minimapData = computed(() => {
    const nodes = graph.value.nodes;
    let minX = 0;
    let minY = 0;
    let maxX = 1200;
    let maxY = 720;
    if (nodes.length > 0) {
      minX = Math.min(...nodes.map(n => n.x)) - 120;
      minY = Math.min(...nodes.map(n => n.y)) - 120;
      maxX = Math.max(...nodes.map(n => n.x + (n.w || DEFAULT_NODE_WIDTH))) + 120;
      maxY = Math.max(...nodes.map(n => n.y + estimateNodeHeight(n))) + 120;
    }
    const spanX = Math.max(400, maxX - minX);
    const spanY = Math.max(260, maxY - minY);
    const scale = Math.min(MINIMAP_W / spanX, MINIMAP_H / spanY);
    const items = nodes.map(n => ({
      id: n.id,
      x: (n.x - minX) * scale,
      y: (n.y - minY) * scale,
      w: Math.max(6, (n.w || DEFAULT_NODE_WIDTH) * scale),
      h: Math.max(4, estimateNodeHeight(n) * scale),
      color: n.color || 'rgb(var(--primary-color))',
      selected: selectedNodeIds.value.has(n.id)
    }));
    const stageW = stageRef.value?.clientWidth || 1000;
    const stageH = stageRef.value?.clientHeight || 600;
    const topLeft = screenToWorld(0, 0, graph.value.viewport);
    const botRight = screenToWorld(stageW, stageH, graph.value.viewport);
    const vpRect = {
      x: (topLeft.x - minX) * scale,
      y: (topLeft.y - minY) * scale,
      w: Math.max(12, (botRight.x - topLeft.x) * scale),
      h: Math.max(8, (botRight.y - topLeft.y) * scale)
    };
    return { minX, minY, scale, items, vpRect };
  });

  function getStageLocalPoint(ev: PointerEvent | WheelEvent | DragEvent): { x: number; y: number } {
    const rect = stageRef.value?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  function fitToView(animate = true) {
    const el = stageRef.value;
    if (!el) return;
    stageWidth.value = el.clientWidth;
    stageHeight.value = el.clientHeight;
    const target = computeFitViewport(graph.value, el.clientWidth, el.clientHeight, 64);
    if (animate) animateViewportTo(target, 180);
    else graph.value.viewport = target;
  }

  function stepZoom(factor: number) {
    const el = stageRef.value;
    const cx = el ? el.clientWidth / 2 : 500;
    const cy = el ? el.clientHeight / 2 : 300;
    animateViewportTo(zoomAtPoint(graph.value.viewport, graph.value.viewport.zoom * factor, cx, cy), 130);
  }

  function resetZoom() {
    const el = stageRef.value;
    const cx = el ? el.clientWidth / 2 : 500;
    const cy = el ? el.clientHeight / 2 : 300;
    animateViewportTo(zoomAtPoint(graph.value.viewport, 1, cx, cy), 160);
  }

  function handleWheel(ev: WheelEvent) {
    ev.preventDefault();
    cancelCameraAnimation();
    const pt = getStageLocalPoint(ev);
    const isTrackpadPan =
      wheelMode.value === 'trackpad'
        ? !ev.ctrlKey && !ev.metaKey
        : !ev.ctrlKey && !ev.metaKey && (Math.abs(ev.deltaX) > 0 || ev.shiftKey);
    if (isTrackpadPan) {
      const dx = ev.shiftKey && ev.deltaX === 0 ? ev.deltaY : ev.deltaX;
      const dy = ev.shiftKey && ev.deltaX === 0 ? 0 : ev.deltaY;
      graph.value.viewport.x -= dx;
      graph.value.viewport.y -= dy;
      return;
    }
    const factor = ev.deltaY < 0 ? 1.1 : 1 / 1.1;
    graph.value.viewport = zoomAtPoint(graph.value.viewport, graph.value.viewport.zoom * factor, pt.x, pt.y);
  }

  function handleMinimapClick(ev: MouseEvent) {
    const el = ev.currentTarget as HTMLElement | null;
    if (!el || !stageRef.value) return;
    const rect = el.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const worldX = mx / minimapData.value.scale + minimapData.value.minX;
    const worldY = my / minimapData.value.scale + minimapData.value.minY;
    const z = graph.value.viewport.zoom;
    animateViewportTo(
      {
        x: Math.round(stageRef.value.clientWidth / 2 - worldX * z),
        y: Math.round(stageRef.value.clientHeight / 2 - worldY * z),
        zoom: z
      },
      160
    );
  }

  function observeStageResize() {
    if (stageRef.value && typeof ResizeObserver !== 'undefined') {
      stageResizeObs = new ResizeObserver(entries => {
        for (const entry of entries) {
          stageWidth.value = entry.contentRect.width || stageWidth.value;
          stageHeight.value = entry.contentRect.height || stageHeight.value;
        }
      });
      stageResizeObs.observe(stageRef.value);
    }
  }

  onBeforeUnmount(() => {
    stageResizeObs?.disconnect();
    stageResizeObs = null;
    cancelCameraAnimation();
  });

  return {
    stageWidth,
    stageHeight,
    lodOverview,
    stageGridStyle,
    worldTransformStyle,
    zoomPercent,
    minimapData,
    getStageLocalPoint,
    fitToView,
    stepZoom,
    resetZoom,
    handleWheel,
    handleMinimapClick,
    observeStageResize
  };
}

import { defineComponent, getCurrentInstance, h, onBeforeUnmount, reactive } from 'vue';
import { NConfigProvider, darkTheme } from 'naive-ui';
import { layer, setupLayer } from '@/plugins/layer';
import { naiveDateLocales, naiveLocales } from '@/locales/naive';
import { useAppStore } from '@/store/modules/app';
import { useThemeStore } from '@/store/modules/theme';
import { useTaskStore } from '@/store/modules/task';

// Global LIFO stack of open zan-layer modals so pressing Esc closes only the topmost layer
const globalLayerStack: Array<{ id: string; close: () => void }> = [];
let escListenerBound = false;

function handleGlobalLayerEsc(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.isComposing || globalLayerStack.length === 0) return;
  // Let open dropdown/popover/select menus handle Esc first
  if (document.querySelector('.n-dropdown-menu, .n-base-select-menu, .n-popover')) return;
  const top = globalLayerStack[globalLayerStack.length - 1];
  if (!top) return;
  e.preventDefault();
  top.close();
}

function registerGlobalLayer(id: string, close: () => void) {
  if (!escListenerBound && typeof window !== 'undefined') {
    window.addEventListener('keydown', handleGlobalLayerEsc);
    escListenerBound = true;
  }
  const idx = globalLayerStack.findIndex(item => item.id === id);
  if (idx >= 0) globalLayerStack.splice(idx, 1);
  globalLayerStack.push({ id, close });
}

function unregisterGlobalLayer(id: string) {
  const idx = globalLayerStack.findIndex(item => item.id === id);
  if (idx >= 0) globalLayerStack.splice(idx, 1);
  if (globalLayerStack.length === 0 && escListenerBound && typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleGlobalLayerEsc);
    escListenerBound = false;
  }
}

export interface OpenNaiveLayerOptions {
  title: string;
  component: any;
  componentProps?: Record<string, any>;
  area?: [string, string];
  maxmin?: boolean;
  resize?: boolean;
  shade?: boolean;
  shadeClose?: boolean;
  anim?: number;
  move?: boolean;
  offset?: any;
  closeBtn?: boolean;
  onErrorContext?: Record<string, any>;
  onEnd?: () => void;
}

/**
 * 统一托管当前组件内打开的 zan-layer 弹窗：
 * 1) 自动包一层与 themeStore 同步的 NConfigProvider；
 * 2) 自动追踪 layerId（关闭时移除，组件卸载时全部关闭，防止闭包/DOM 内存泄漏）；
 * 3) 通过 reactive props 在 layer.open 返回后正确回填 layerId。
 */
export function useLayerScope() {
  const appStore = useAppStore();
  const themeStore = useThemeStore();
  const taskStore = useTaskStore();
  const instance = getCurrentInstance();
  const activeLayerIds = new Set<string>();

  const closeAll = () => {
    for (const id of Array.from(activeLayerIds)) {
      activeLayerIds.delete(id);
      unregisterGlobalLayer(id);
      taskStore.unregisterLayer(id);
      try {
        layer.close(id);
      } catch {
        // ignore already closed layers
      }
    }
  };

  onBeforeUnmount(() => {
    closeAll();
  });

  const openNaiveLayer = (options: OpenNaiveLayerOptions): string => {
    if (instance?.appContext?.app) {
      setupLayer(instance.appContext.app);
    }
    let layerId = '';

    const reactiveProps = reactive<Record<string, any>>({
      ...(options.componentProps || {}),
      layerId: '',
      onLayerResize: (size: { width?: string; height?: string }) => {
        if (!layerId) return;
        layer.resize(layerId, size);
      },
      onClose: () => {
        if (!layerId) return;
        activeLayerIds.delete(layerId);
        unregisterGlobalLayer(layerId);
        taskStore.unregisterLayer(layerId);
        layer.close(layerId);
      }
    });

    const LayerContentHost = defineComponent({
      name: 'ZanNaiveLayerHost',
      errorCaptured(error, _instance, info) {
        console.error('[ZanLayer content error]', {
          ...(options.onErrorContext || {}),
          info,
          error
        });
        return false;
      },
      setup() {
        return () =>
          h(
            NConfigProvider,
            {
              theme: themeStore.darkMode ? darkTheme : undefined,
              themeOverrides: themeStore.naiveTheme || {},
              locale: naiveLocales[appStore.locale],
              dateLocale: naiveDateLocales[appStore.locale]
            },
            () => h(options.component, reactiveProps)
          );
      }
    });

    layerId = layer.open({
      title: options.title,
      content: () => h(LayerContentHost),
      appContext: instance?.appContext,
      area: options.area || ['760px', 'auto'],
      maxmin: options.maxmin ?? false,
      resize: options.resize ?? true,
      shade: options.shade ?? true,
      shadeClose: options.shadeClose ?? false,
      anim: options.anim ?? 5,
      move: options.move ?? true,
      offset: options.offset,
      closeBtn: options.closeBtn ?? true,
      min: (minimizedId: string) => {
        taskStore.registerMinimizedLayer(minimizedId || layerId, options.title);
      },
      revert: (revertedId: string) => {
        const targetId = revertedId || layerId;
        const el = targetId ? document.getElementById(targetId) : null;
        if (el) el.style.display = 'block';
        taskStore.unregisterLayer(targetId);
      },
      end: () => {
        if (layerId) {
          activeLayerIds.delete(layerId);
          unregisterGlobalLayer(layerId);
          taskStore.unregisterLayer(layerId);
        }
        options.onEnd?.();
      }
    } as any);

    if (layerId) {
      reactiveProps.layerId = layerId;
      activeLayerIds.add(layerId);
      registerGlobalLayer(layerId, () => reactiveProps.onClose());
    }

    return layerId;
  };

  return {
    openNaiveLayer,
    closeAll
  };
}

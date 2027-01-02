import { defineComponent, getCurrentInstance, h, onBeforeUnmount, onDeactivated, reactive, type Component } from 'vue';
import { NConfigProvider, darkTheme } from 'naive-ui';
import { naiveDateLocales, naiveLocales } from '@/locales/naive';
import { useAppStore } from '@/store/modules/app';
import { useThemeStore } from '@/store/modules/theme';
import { useTaskStore } from '@/store/modules/task';

type UnknownRecord = Record<string, unknown>;

export interface OpenNaiveLayerOptions {
  title: string;
  component: Component;
  componentProps?: UnknownRecord;
  area?: [string, string];
  maxmin?: boolean;
  resize?: boolean;
  shade?: boolean;
  shadeClose?: boolean;
  anim?: number;
  move?: boolean;
  offset?: string | string[];
  closeBtn?: boolean;
  onErrorContext?: UnknownRecord;
  onEnd?: () => void;
}

/**
 * 统一托管当前组件内打开的弹层弹窗：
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
  let plugin: typeof import('@/plugins/layer') | undefined;
  let pending: symbol | undefined;

  const closeAll = () => {
    pending = undefined;
    for (const id of Array.from(activeLayerIds)) {
      activeLayerIds.delete(id);
      taskStore.unregisterLayer(id);
      try {
        plugin?.layer.close(id);
      } catch {
        // ignore already closed layers
      }
    }
  };

  onBeforeUnmount(closeAll);
  onDeactivated(() => { pending = undefined; });

  const openNaiveLayer = async (options: OpenNaiveLayerOptions) => {
    if (!plugin) {
      if (pending) return;
      const request = Symbol();
      pending = request;
      try {
        const loaded = await import('@/plugins/layer');
        if (pending !== request) return;
        plugin = loaded;
      } catch {
        if (pending === request) window.$message?.error('窗口组件加载失败，请重试');
        return;
      } finally {
        if (pending === request) pending = undefined;
      }
    }
    const { layer, setupLayer } = plugin;
    if (instance?.appContext?.app) {
      setupLayer(instance.appContext.app);
    }
    let layerId = '';

    const reactiveProps = reactive<UnknownRecord>({
      ...(options.componentProps || {}),
      layerId: '',
      onLayerResize: (size: { width?: string; height?: string }) => {
        if (!layerId) return;
        layer.resize(layerId, size);
      },
      onClose: () => {
        if (!layerId) return;
        activeLayerIds.delete(layerId);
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

    type LayerOpenArg = Parameters<typeof layer.open>[0];
    const openConfig: LayerOpenArg & { appContext?: unknown } = {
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
          taskStore.unregisterLayer(layerId);
        }
        options.onEnd?.();
      }
    };

    layerId = layer.open(openConfig);

    if (layerId) {
      reactiveProps.layerId = layerId;
      activeLayerIds.add(layerId);
    }

    return layerId;
  };

  return {
    openNaiveLayer,
    closeAll
  };
}

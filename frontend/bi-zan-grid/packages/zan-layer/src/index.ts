import { render, h, isVNode, ref } from 'vue';
import type { App, AppContext } from 'vue';
import ZanLayer from './component/ZanLayer.vue';
import type { LayerProps, InstallOptions, LayerResizeOptions } from './types';
import { nextId } from './utils';
import { setBaseIndex, zIndexKey } from './tokens';

interface LayerInstanceRecord {
  id: string;
  modalContainer: HTMLDivElement;
  modalInstance: any;
  clearAutoCloseTimer: () => void;
}

// 实例队列
const layerInstance: LayerInstanceRecord[] = [];

// 添加实例
const addInstance = (instance: LayerInstanceRecord) => {
  layerInstance.push(instance);
};

// 删除实例
const delInstance = (id: any) => {
  const key = String(id);
  const idx = layerInstance.findIndex((item) => item.id === key);
  if (idx !== -1) {
    layerInstance.splice(idx, 1);
  }
};

// 清空实例
const cleanInstance = () => {
  layerInstance.splice(0, layerInstance.length);
};

// 是否存在
const isExist = (id: any) => {
  if (id == null) return false;
  const key = String(id);
  return layerInstance.some((item) => item.id === key);
};

const findById = (id: any): LayerInstanceRecord | null => {
  if (id == null) return null;
  const key = String(id);
  return layerInstance.find((item) => item.id === key) || null;
};

// 合并配置（不修改调用方入参）
const mergeOption = (option: any, defaultOption: any) => {
  return Object.assign({}, defaultOption, option || {});
};

// 创建容器（避免与 Teleport 后的 .zan-layer 元素产生重复 DOM id）
const createContainer = (options: any) => {
  const modalContainer = document.createElement('div');
  modalContainer.dataset.zanLayerHost = String(options.id);
  document.body.appendChild(modalContainer);
  return modalContainer;
};

// 子 VNode（仅调用一次函数内容，避免副作用重复执行）
const modalChildrenVNode = (content: any) => {
  if (typeof content === 'function') {
    const rendered = content();
    return isVNode(rendered) ? { default: () => rendered } : undefined;
  }
  return isVNode(content) ? { default: () => content } : undefined;
};

const teardownContainer = (modalContainer: HTMLDivElement) => {
  setTimeout(() => {
    render(null, modalContainer);
    if (typeof document !== 'undefined' && document.body?.contains(modalContainer)) {
      document.body.removeChild(modalContainer);
    }
  }, 500);
};

export const layer = {
  _context: <AppContext | null>null,

  // 打开弹窗
  open: (option: LayerProps) => {
    const defaultOption = {};
    return layer.create(option, defaultOption);
  },

  // 抽屉
  drawer: (option: LayerProps) => {
    const defaultOption: LayerProps = {
      type: 'drawer',
    };
    return layer.create(option, defaultOption);
  },

  // 消息
  msg: (message: string, option: LayerProps = {}, callback?: Function) => {
    const defaultOption: LayerProps = {
      type: 0,
      title: false,
      content: message,
      shadeClose: false,
      closeBtn: false,
      isMessage: true,
      shade: false,
      btn: undefined,
      time: 2000,
    };
    return layer.create(option, defaultOption, callback);
  },

  // 加载
  load: (load: number = 0, option: LayerProps = {}) => {
    const defaultOption: LayerProps = {
      type: 3,
      load: load,
      anim: 5,
      isOutAnim: false,
      shadeClose: false,
      shade: true,
      shadeOpacity: '0.3',
    };
    return layer.create(option, defaultOption);
  },

  // 确认
  confirm: (msg: string, option: LayerProps = {}) => {
    const defaultOption: LayerProps = {
      type: 0,
      content: msg,
      shadeClose: false,
    };
    return layer.create(option, defaultOption);
  },

  // 通知
  notify: (option: LayerProps, callback?: Function) => {
    const nextOption: LayerProps = { ...(option || {}), type: 6 };
    const defaultOption: LayerProps = {
      offset: 'rt',
      time: 3000,
      area: 'auto',
      shade: false,
    };
    return layer.create(nextOption, defaultOption, callback);
  },

  // 图片预览
  photos: (option: string | LayerProps) => {
    const nextOption: LayerProps =
      typeof option === 'string'
        ? { imgList: [{ src: option }] }
        : { ...(option || {}) };
    const defaultOption: LayerProps = {
      type: 5,
      anim: 2,
      startIndex: 0,
      isOutAnim: true,
      shadeClose: true,
      shadeOpacity: '0.2',
    };
    return layer.create(nextOption, defaultOption);
  },

  // 输入层
  prompt: (option: LayerProps) => {
    const nextOption: LayerProps = { ...(option || {}), type: 7 };
    const defaultOption: LayerProps = {
      type: 'prompt',
      shadeClose: false,
      shadeOpacity: '0.2',
    };
    return layer.create(nextOption, defaultOption);
  },

  // 创建弹窗
  create: (
    option: LayerProps,
    defaultOption: LayerProps,
    callback?: Function
  ) => {
    if (typeof document === 'undefined') {
      return '';
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clearAutoCloseTimer = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };
    const options = mergeOption(option, defaultOption);

    if (options.id != null && options.id !== '') {
      options.id = String(options.id);
      layer.close(options.id);
    } else {
      options.id = nextId();
    }

    const layerId = String(options.id);
    const modalContainer = createContainer(options);
    const modalInstance = h(
      ZanLayer,
      {
        ...options,
        isFunction: true,
        internalDestroy() {
          clearAutoCloseTimer();
          modalInstance.component?.exposed?.close();
          teardownContainer(modalContainer);
          delInstance(layerId);
        },
      },
      modalChildrenVNode(options.content)
    );
    modalInstance.appContext = options.appContext || layer._context;
    render(modalInstance, modalContainer);
    modalInstance.component?.exposed?.open();

    const autoCloseTime = options.time;
    if (typeof autoCloseTime === 'number' && Number.isFinite(autoCloseTime) && autoCloseTime > 0) {
      timer = setTimeout(() => {
        timer = undefined;
        modalInstance.component?.exposed?.close();
        if (callback) callback(layerId);
        teardownContainer(modalContainer);
        delInstance(layerId);
      }, autoCloseTime);
    }

    addInstance({ id: layerId, modalContainer, modalInstance, clearAutoCloseTimer });
    return layerId;
  },

  // User dismissal honors beforeClose and unsaved form guards.
  requestClose: (id: string) => {
    const instance = findById(id);
    instance?.modalInstance.component?.exposed?.requestClose();
  },

  // 关闭弹窗
  close: (id: any) => {
    const instance = findById(id);
    if (instance) {
      instance.clearAutoCloseTimer();
      instance.modalInstance.component?.exposed?.close();
      teardownContainer(instance.modalContainer);
      delInstance(instance.id);
    }
  },

  // 关闭所有弹窗
  closeAll: () => {
    const snapshot = [...layerInstance];
    cleanInstance();
    snapshot.forEach((item) => {
      item.clearAutoCloseTimer();
      item.modalInstance.component?.exposed?.close();
      teardownContainer(item.modalContainer);
    });
  },

  // 重置位置
  reset: (id: any) => {
    const instance = findById(id);
    instance?.modalInstance.component?.exposed?.reset();
  },

  // 最小化
  min: (id: any) => {
    const instance = findById(id);
    instance?.modalInstance.component?.exposed?.min();
  },

  // 最大化
  full: (id: any) => {
    const instance = findById(id);
    instance?.modalInstance.component?.exposed?.full();
  },

  // 复原最小/最大化
  revert: (id: any) => {
    const instance = findById(id);
    instance?.modalInstance.component?.exposed?.revert();
  },

  // 改变弹层大小
  resize: (id: any, options: LayerResizeOptions) => {
    if (!options) return;
    const instance = findById(id);
    instance?.modalInstance.component?.exposed?.resize?.(options);
  },
};

// 全局安装
const install = (app: App, options?: InstallOptions): void => {
  layer._context = app._context;
  app.component(ZanLayer.name as string, ZanLayer);
  app.config.globalProperties.$layer = layer;
  if (options && typeof options.zIndex === 'number' && Number.isFinite(options.zIndex)) {
    setBaseIndex(options.zIndex);
    app.provide(zIndexKey, ref(options.zIndex));
  }
};

declare module 'vue' {
  interface ComponentCustomProperties {
    $layer: typeof layer;
  }
}

const ZanLayerPlugin = {
  install(app: unknown, options?: InstallOptions): void {
    install(app as App, options);
  },
};

export { ZanLayer, layer as zanLayer };
export { isTopLayer, useLayerCloseGuard } from './composable/layerKeyboard';
export default ZanLayerPlugin;
export * from './types';

import './styles/index.css';

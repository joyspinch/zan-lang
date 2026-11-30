import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { getDictAsync } from '@/service/api/common';
import { SetupStoreId } from '@/enum';

export interface DictItem {
  label: string;
  value: string | number;
  color?: string;
  type?: 'success' | 'error' | 'warning' | 'info' | 'default';
}

export interface DictConfig {
  [key: string]: DictItem[];
}

export const useDictStore = defineStore(SetupStoreId.Dict, () => {
  // 字典数据（静态映射使用 shallowRef 避免深层代理开销）
  const dictData = shallowRef<Record<string, Record<string, string>>>({});

  // 字典配置（包含颜色和类型信息）
  const dictConfig = shallowRef<DictConfig>({});

  // 加载状态
  const loading = ref(false);
  const loaded = ref(false);

  // 错误信息
  const error = ref<string | null>(null);

  // 单飞 Promise：并发调用共享同一次请求
  let inFlightInit: Promise<void> | null = null;

  /**
   * 初始化字典数据（支持并发复用与已加载缓存）
   */
  function initDict(force = false): Promise<void> {
    if (inFlightInit) return inFlightInit;
    if (loaded.value && !force) return Promise.resolve();

    loading.value = true;
    error.value = null;

    inFlightInit = (async () => {
      try {
        const { data, error: apiError } = await getDictAsync();

        if (!apiError && data) {
          processDictData(data);
          loaded.value = true;
        } else {
          error.value = apiError?.message || '获取字典数据失败';
          if (!loaded.value && Object.keys(dictData.value).length === 0) {
            setDefaultDict();
          }
        }
      } catch (err) {
        error.value = err instanceof Error ? err.message : '获取字典数据失败';
        if (!loaded.value && Object.keys(dictData.value).length === 0) {
          setDefaultDict();
        }
      } finally {
        loading.value = false;
        inFlightInit = null;
      }
    })();

    return inFlightInit;
  }

  /**
   * 处理从服务器获取的字典数据
   */
  function processDictData(data: any) {
    // 处理实际 API 返回的数据结构
    // 数据格式: { dictKey: { DictName: "显示名称", Content: { key: value } } }
    if (typeof data === 'object' && data !== null) {
      const processedData: Record<string, Record<string, string>> = {};

      Object.keys(data).forEach(dictKey => {
        const dictInfo = data[dictKey];
        if (dictInfo && dictInfo.Content) {
          processedData[dictKey] = dictInfo.Content;
        }
      });

      dictData.value = processedData;

      // 生成字典配置（包含颜色和类型信息）
      generateDictConfig(processedData);
    }
  }

  /**
   * 生成字典配置
   */
  function generateDictConfig(data: Record<string, Record<string, string>>) {
    const config: DictConfig = {};

    Object.keys(data).forEach(dictName => {
      const dictItems = data[dictName];
      config[dictName] = Object.entries(dictItems).map(([key, value]) => {
        // 根据字典名称和键值设置默认的颜色和类型
        let type: DictItem['type'] = 'default';

        // 状态类字典的颜色映射
        if (dictName === 'Status' || dictName === 'On') {
          switch (key) {
            case '1':
              type = 'success';
              break;
            case '0':
              type = 'error';
              break;
            default:
              type = 'default';
          }
        } else if (dictName === 'MoneyStatus') {
          switch (key) {
            case '10':
              type = 'success';
              break;
            case '0':
              type = 'warning';
              break;
            case '20':
            case '30':
            case '40':
              type = 'error';
              break;
            default:
              type = 'default';
          }
        } else if (dictName === 'OrderStatus') {
          switch (key) {
            case '20':
              type = 'success';
              break;
            case '10':
              type = 'warning';
              break;
            case '80':
              type = 'error';
              break;
            default:
              type = 'default';
          }
        }

        return {
          label: value,
          value: key,
          type
        };
      });
    });

    dictConfig.value = config;
  }

  /**
   * 设置默认字典数据
   */
  function setDefaultDict() {
    const defaultData = {
      Status: {
        '0': '禁用',
        '1': '启用',
        '2': '待审核'
      }
    };

    dictData.value = defaultData;
    generateDictConfig(defaultData);
  }

  /**
   * 获取字典数据
   */
  function getDict(dictName: string): Record<string, string> {
    return dictData.value[dictName] || {};
  }

  /**
   * 获取字典配置
   */
  function getDictConfig(dictName: string): DictItem[] {
    return dictConfig.value[dictName] || [];
  }

  /**
   * 获取字典项的显示文本
   */
  function getDictLabel(dictName: string, value: string | number): string {
    const dict = getDict(dictName);
    return dict[String(value)] || String(value);
  }

  /**
   * 获取字典项的类型（用于标签颜色）
   */
  function getDictType(dictName: string, value: string | number): DictItem['type'] {
    const config = getDictConfig(dictName);
    const key = String(value);
    const dictItem = config.find(item => String(item.value) === key);
    return dictItem?.type || 'default';
  }

  /**
   * 检查字典是否存在
   */
  function hasDict(dictName: string): boolean {
    return dictName in dictData.value;
  }

  /**
   * 重置字典数据
   */
  function resetDict() {
    dictData.value = {};
    dictConfig.value = {};
    loaded.value = false;
    error.value = null;
  }

  return {
    dictData,
    dictConfig,
    loading,
    loaded,
    error,
    initDict,
    getDict,
    getDictConfig,
    getDictLabel,
    getDictType,
    hasDict,
    resetDict
  };
});

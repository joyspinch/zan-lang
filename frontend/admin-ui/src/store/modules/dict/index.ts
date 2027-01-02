import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { getDictAsync } from '@/service/api/common';
import { SetupStoreId } from '@/enum';
import { dictTone } from '@/utils/dict-color';
import {
  DEFAULT_DICT_DATA,
  buildDictConfig,
  getOwnDictEntry,
  parseServerDictPayload,
  resolveDictLabel,
  type DictConfig,
  type DictItem
} from './dict-helpers';

export type { DictConfig, DictItem };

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
  function processDictData(data: unknown) {
    const processedData = parseServerDictPayload(data);
    if (!processedData) return;
    dictData.value = processedData;
    dictConfig.value = buildDictConfig(processedData);
  }

  /**
   * 设置默认字典数据
   */
  function setDefaultDict() {
    dictData.value = DEFAULT_DICT_DATA;
    dictConfig.value = buildDictConfig(DEFAULT_DICT_DATA);
  }

  /**
   * 获取字典数据
   */
  function getDict(dictName: string): Record<string, string> {
    return Object.prototype.hasOwnProperty.call(dictData.value, dictName) ? dictData.value[dictName] : {};
  }

  /**
   * 获取字典配置
   */
  function getDictConfig(dictName: string): DictItem[] {
    return Object.prototype.hasOwnProperty.call(dictConfig.value, dictName) ? dictConfig.value[dictName] : [];
  }

  /**
   * 获取字典项的显示文本
   */
  function getDictLabel(dictName: string, value: string | number): string {
    return resolveDictLabel(dictData.value, dictName, value);
  }

  /**
   * 获取字典项的类型（用于标签颜色）
   */
  function getDictType(dictName: string, value: string | number): DictItem['type'] {
    return dictTone(value, getOwnDictEntry(dictData.value, dictName, value), undefined, dictName);
  }

  /**
   * 检查字典是否存在
   */
  function hasDict(dictName: string): boolean {
    return Object.prototype.hasOwnProperty.call(dictData.value, dictName);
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

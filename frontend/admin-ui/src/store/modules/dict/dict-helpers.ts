import { dictTone, type DictTone } from '@/utils/dict-color';

export interface DictItem {
  label: string;
  value: string | number;
  color?: string;
  type?: DictTone;
}

export interface DictConfig {
  [key: string]: DictItem[];
}

export const DEFAULT_DICT_DATA: Record<string, Record<string, string>> = {
  Status: {
    '0': '禁用',
    '1': '启用',
    '2': '待审核'
  }
};

export function parseServerDictPayload(data: unknown): Record<string, Record<string, string>> | null {
  if (typeof data !== 'object' || data === null) return null;
  const processedData: Record<string, Record<string, string>> = {};
  const record = data as Record<string, { Content?: Record<string, string> }>;

  Object.keys(record).forEach(dictKey => {
    const dictInfo = record[dictKey];
    if (dictInfo && dictInfo.Content && typeof dictInfo.Content === 'object') {
      processedData[dictKey] = dictInfo.Content;
    }
  });

  return processedData;
}

export function buildDictConfig(data: Record<string, Record<string, string>>): DictConfig {
  const config: DictConfig = {};

  Object.keys(data).forEach(dictName => {
    const dictItems = data[dictName];
    config[dictName] = Object.entries(dictItems).map(([value, label]) => ({
      label,
      value,
      type: dictTone(value, label, undefined, dictName)
    }));
  });

  return config;
}

export function getOwnDictEntry(
  dictData: Record<string, Record<string, string>>,
  dictName: string,
  value: string | number
): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(dictData, dictName)) return undefined;
  const dict = dictData[dictName];
  const key = String(value);
  return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined;
}

export function resolveDictLabel(
  dictData: Record<string, Record<string, string>>,
  dictName: string,
  value: string | number
): string {
  return getOwnDictEntry(dictData, dictName, value) ?? String(value);
}

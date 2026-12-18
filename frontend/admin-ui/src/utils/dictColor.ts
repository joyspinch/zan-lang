/**
 * 字典颜色自动匹配工具
 * 根据字典值或标签自动分配颜色
 */

// 预定义的颜色方案
const colorSchemes = [
  { type: 'success', color: '#18a058', bgColor: '#f0f9ff' },
  { type: 'info', color: '#2080f0', bgColor: '#e6f4ff' },
  { type: 'warning', color: '#f0a020', bgColor: '#fff7e6' },
  { type: 'error', color: '#d03050', bgColor: '#fff1f0' },
  { type: 'default', color: '#666666', bgColor: '#f5f5f5' },
  { type: 'purple', color: '#9c27b0', bgColor: '#f3e5f5' },
  { type: 'cyan', color: '#00bcd4', bgColor: '#e0f7fa' },
  { type: 'pink', color: '#e91e63', bgColor: '#fce4ec' }
];

// 状态关键词映射
const statusKeywords: Record<string, string> = {
  // 成功/启用/通过
  启用: 'success',
  成功: 'success',
  通过: 'success',
  已完成: 'success',
  正常: 'success',
  激活: 'success',
  上线: 'success',
  '1': 'success',
  true: 'success',
  yes: 'success',
  active: 'success',
  enabled: 'success',
  success: 'success',
  completed: 'success',
  approved: 'success',

  // 错误/禁用/失败
  禁用: 'error',
  失败: 'error',
  错误: 'error',
  异常: 'error',
  删除: 'error',
  下线: 'error',
  '0': 'error',
  false: 'error',
  no: 'error',
  disabled: 'error',
  error: 'error',
  failed: 'error',
  rejected: 'error',
  deleted: 'error',

  // 警告/待审核/处理中
  待审核: 'warning',
  审核中: 'warning',
  处理中: 'warning',
  待处理: 'warning',
  进行中: 'warning',
  '2': 'warning',
  pending: 'warning',
  processing: 'warning',
  warning: 'warning',
  reviewing: 'warning',

  // 信息/默认
  草稿: 'info',
  待发布: 'info',
  未开始: 'info',
  draft: 'info',
  info: 'info',
  new: 'info'
};

/**
 * 根据字典值或标签获取颜色类型
 */
export function getDictColorType(value: string | number, label?: string): string {
  const searchText = (label || String(value)).toLowerCase();

  // 精确匹配
  if (statusKeywords[searchText]) {
    return statusKeywords[searchText];
  }

  // 模糊匹配
  for (const [keyword, type] of Object.entries(statusKeywords)) {
    if (searchText.includes(keyword.toLowerCase())) {
      return type;
    }
  }

  // 默认根据索引分配颜色
  return 'default';
}

/**
 * 根据索引获取颜色（用于没有明确语义的选项）
 */
export function getDictColorByIndex(index: number): { type: string; color: string; bgColor: string } {
  return colorSchemes[index % colorSchemes.length];
}

/**
 * 获取完整的颜色配置
 */
export function getDictColor(
  value: string | number,
  label?: string,
  index?: number
): {
  type: string;
  color: string;
  bgColor: string;
} {
  const type = getDictColorType(value, label);
  const scheme = colorSchemes.find(s => s.type === type);

  if (scheme) {
    return scheme;
  }

  // 如果没有匹配到，使用索引分配
  if (typeof index === 'number') {
    return getDictColorByIndex(index);
  }

  return colorSchemes[4]; // 默认灰色
}

/**
 * 为字典选项列表自动分配颜色
 */
export function assignDictColors(options: Record<string, string>): Record<
  string,
  {
    label: string;
    type: string;
    color: string;
    bgColor: string;
  }
> {
  const result: Record<string, any> = {};
  const entries = Object.entries(options);

  entries.forEach(([key, label], index) => {
    const colorConfig = getDictColor(key, label, index);
    result[key] = {
      label,
      ...colorConfig
    };
  });

  return result;
}

/** Match complete labels only. A business code, a year or a negated phrase can contain a status keyword. */
export type DictTone = 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';

const labels = new Map<string, DictTone>();
function register(tone: DictTone, names: string) {
  for (const name of names.split(' ')) labels.set(name, tone);
}
register('success', '启用 已启用 成功 通过 已通过 审核通过 已完成 正常 激活 已激活 上线 已上线 true yes active enabled success completed approved');
register('error', '禁用 已禁用 失败 错误 异常 删除 已删除 下线 已下线 未通过 审核未通过 审核失败 已拒绝 已驳回 false no disabled error failed rejected deleted');
register('warning', '待审核 审核中 处理中 待处理 进行中 pending processing warning reviewing');
register('info', '草稿 待发布 未开始 draft info new');
register('default', '未启用 未激活 未完成 inactive');

const codes = new Map<string, Map<string, DictTone>>();
const status = new Map<string, DictTone>([['1', 'success'], ['0', 'error'], ['2', 'warning']]);
codes.set('MoneyStatus', new Map([['10', 'success'], ['0', 'warning'], ['20', 'error'], ['30', 'error'], ['40', 'error']]));
codes.set('OrderStatus', new Map([['20', 'success'], ['10', 'warning'], ['80', 'error']]));

export function dictTone(value: unknown, label?: unknown, explicit?: unknown, dictKey?: string): DictTone {
  if (explicit === 'default' || explicit === 'primary' || explicit === 'info' || explicit === 'success' ||
      explicit === 'warning' || explicit === 'error') return explicit;
  const text = String(label ?? '').trim().toLowerCase();
  const key = String(value ?? '').trim();
  const known = labels.get(text || key.toLowerCase());
  if (known) return known;
  if (dictKey && dictKey !== 'Status' && dictKey !== 'On') return codes.get(dictKey)?.get(key) ?? 'default';
  return text ? 'default' : status.get(key) ?? 'default';
}

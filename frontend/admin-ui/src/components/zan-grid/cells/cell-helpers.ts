import { matchesConditionRules } from '../protocol/protocol-normalizer';

const DESTRUCTIVE_ACTION_RE = /删除|移除|移出|下线/;
const WARNING_ACTION_RE = /禁用|停用|重置/;
const SUCCESS_ACTION_RE = /启用/;

export function normalizeSwitchValue(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

export function isDestructiveActionName(name: string): boolean {
  return DESTRUCTIVE_ACTION_RE.test(name);
}

export function resolveInlineActionType(btn: any): 'primary' | 'error' | 'warning' | 'success' {
  const t = String(btn?.Type || btn?.type || '').toLowerCase();
  const name = String(btn?.Name || btn?.name || '');
  if (t === 'danger' || t === 'error' || isDestructiveActionName(name)) return 'error';
  if (t === 'warning' || WARNING_ACTION_RE.test(name)) return 'warning';
  if (t === 'success' || SUCCESS_ACTION_RE.test(name)) return 'success';
  return 'primary';
}

export function splitInlineRowActions(
  actions: any[],
  row: Record<string, any> | null | undefined,
  maxPrimary = 2
): { primaryButtons: any[]; overflowButtons: any[] } {
  const visible = (Array.isArray(actions) ? actions : []).filter(btn =>
    matchesConditionRules(row, btn?.visibleWhen ?? btn?.VisibleWhen)
  );
  return {
    primaryButtons: visible.slice(0, maxPrimary),
    overflowButtons: visible.slice(maxPrimary)
  };
}

export function formatIconLabel(value: string): string {
  return value.replace(/^mdi:/, '');
}

export function clampProgressPercentage(value: unknown): number {
  return Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
}

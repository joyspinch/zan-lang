import { h } from 'vue';
import { NButton, NTag } from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import { fmtDurUs } from './monitor-formatters';

type MonitorRow = Record<string, unknown>;

export const LOGIN_TABLE_COLUMNS: DataTableColumns<MonitorRow> = [
  {
    title: '账号',
    key: 'username',
    width: 160,
    render: row =>
      h('div', { class: 'flex items-center gap-2' }, [
        h(
          'span',
          {
            class: 'inline-flex h-24px w-24px items-center justify-center rounded-full text-11px font-semibold',
            style: { color: 'var(--zan-accent)', background: 'var(--zan-active)' }
          },
          String(row.username || '?').slice(0, 1).toUpperCase()
        ),
        h('span', { class: 'font-medium' }, String(row.username || '—'))
      ])
  },
  {
    title: '来源 IP',
    key: 'ip',
    width: 150,
    render: row => h('code', { class: 'text-12px opacity-80' }, String(row.ip || '—'))
  },
  {
    title: '结果',
    key: 'ok',
    width: 96,
    render: row =>
      h(
        NTag,
        { size: 'small', round: true, bordered: false, type: Number(row.ok) === 1 ? 'success' : 'error' },
        () => (Number(row.ok) === 1 ? '登录成功' : '登录失败')
      )
  },
  { title: '说明', key: 'reason', ellipsis: { tooltip: true } },
  {
    title: '时间',
    key: 'createdAt',
    width: 180,
    render: row => h('span', { class: 'tabular-nums text-12px opacity-75' }, String(row.createdAt || '—'))
  }
];

export const HISTORY_BUCKET_COLUMNS: DataTableColumns<MonitorRow> = [
  { title: '时间桶', key: 'bucket', width: 160 },
  { title: '调用', key: 'calls', width: 90 },
  { title: 'QPS', key: 'qps', width: 80 },
  { title: '错误', key: 'errors', width: 80 },
  { title: '错误率', key: 'errRate', width: 90 },
  { title: '平均', key: 'avg', width: 95 },
  { title: 'P95', key: 'p95', width: 95 },
  { title: '最大', key: 'max', width: 95 },
  { title: '流量', key: 'bytes', width: 100 }
];

export function createTopRouteColumns(onDiagnose: (method: string, path: string) => void): DataTableColumns<MonitorRow> {
  return [
    { title: '接口', key: 'req', ellipsis: { tooltip: true } },
    { title: '调用', key: 'calls', width: 90 },
    { title: '错误', key: 'errors', width: 80 },
    { title: '平均', key: 'avg_us', width: 100, render: r => fmtDurUs(Number(r.avg_us ?? 0)) },
    { title: 'P95', key: 'p95_us', width: 100, render: r => fmtDurUs(Number(r.p95_us ?? 0)) },
    { title: '最大', key: 'max_us', width: 100, render: r => fmtDurUs(Number(r.max_us ?? 0)) },
    {
      title: '操作',
      key: 'ops',
      width: 80,
      render: r => {
        const parts = String(r.req || '').split(' ');
        const m = parts[0] || '';
        const p = parts.slice(1).join(' ');
        return h(NButton, { size: 'tiny', secondary: true, onClick: () => onDiagnose(m, p) }, () => '诊断');
      }
    }
  ];
}

export function createHistoryRouteColumns(
  onDiagnose: (method: string, path: string) => void
): DataTableColumns<MonitorRow> {
  return [
    { title: '方法', key: 'method', width: 80 },
    { title: '路径', key: 'path', ellipsis: { tooltip: true } },
    { title: '调用', key: 'calls', width: 90 },
    { title: '占比', key: 'share', width: 80 },
    { title: '错误', key: 'errors', width: 80 },
    { title: '平均', key: 'avg', width: 95 },
    { title: 'P95', key: 'p95', width: 95 },
    { title: '总耗时', key: 'total', width: 105 },
    {
      title: '操作',
      key: 'ops',
      width: 80,
      render: r =>
        h(
          NButton,
          { size: 'tiny', secondary: true, onClick: () => onDiagnose(String(r.method || ''), String(r.path || '')) },
          () => '诊断'
        )
    }
  ];
}

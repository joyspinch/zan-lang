type UnknownRecord = Record<string, unknown>;

export interface KpiCardItem {
  key: string;
  label: string;
  value: string | number;
  suffix?: string;
  trend?: string;
  subText: string;
  badgeText?: string;
  icon: string;
  path?: string;
  tone?: 'default' | 'primary' | 'info' | 'success' | 'warning' | 'error';
}

export interface QuickLinkItem {
  label: string;
  desc: string;
  icon: string;
  color: string;
  bg: string;
  path: string;
}

export function fmtDurUs(us: number): string {
  const n = Number(us || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 µs';
  if (n < 1000) return `${Math.round(n)} µs`;
  if (n < 1000000) return `${(n / 1000).toFixed(1)} ms`;
  return `${(n / 1000000).toFixed(2)} s`;
}

export function fmtUptimeMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const hNum = Math.floor((totalSec % 86400) / 3600);
  const mNum = Math.floor((totalSec % 3600) / 60);
  const sNum = totalSec % 60;
  const hms = `${String(hNum).padStart(2, '0')}:${String(mNum).padStart(2, '0')}:${String(sNum).padStart(2, '0')}`;
  return d > 0 ? `${d}天 ${hms}` : hms;
}

export function fmtCount(n: unknown): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return String(n ?? '0');
  return v.toLocaleString('zh-CN');
}

export function fmtTimeShort(tsSec: number): string {
  if (!tsSec) return '';
  const d = new Date(tsSec * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function makeTickFormatter(total: number, maxTicks = 7) {
  const step = Math.max(1, Math.ceil(total / maxTicks));
  return (label: string, idx: number) => {
    if (total <= maxTicks) return label;
    if (idx === 0 || idx === total - 1 || idx % step === 0) return label;
    return '';
  };
}

export function computeSuccessRatePct(requests: unknown, errors: unknown): number {
  const total = Number(requests ?? 0);
  const errs = Number(errors ?? 0);
  if (total <= 0) return 100;
  return Number((((total - errs) / total) * 100).toFixed(2));
}

export function computeLatencyGrade(avgUs: unknown): string {
  const us = Number(avgUs ?? 0);
  if (us <= 0) return '空闲待命';
  if (us < 20000) return '响应极快';
  if (us < 100000) return '运行流畅';
  return '建议排查慢接口';
}

export function buildLiveSeriesRows(series: UnknownRecord[], nowSec = Math.floor(Date.now() / 1000)) {
  return series.map(pt => {
    const rawT = Number(pt.t);
    let label = '';
    if (Number.isFinite(rawT)) {
      if (rawT > 1_000_000_000) {
        label = fmtTimeShort(rawT);
      } else if (rawT <= 0) {
        label = fmtTimeShort(nowSec + rawT);
      } else {
        label = `${rawT}s`;
      }
    }
    return {
      label,
      rps: Number(pt.req ?? pt.rps ?? pt.requests ?? pt.calls ?? 0),
      avgMs: Number((Number(pt.avg_us ?? 0) / 1000).toFixed(2))
    };
  });
}

// Older summary providers supply a label and a value only.
function businessIcon(label: string) {
  if (/审批/.test(label)) return 'mdi:clipboard-check-outline';
  if (/任务/.test(label)) return 'mdi:format-list-checks';
  if (/报销|工资/.test(label)) return 'mdi:wallet-outline';
  if (/合同/.test(label)) return 'mdi:file-document-outline';
  if (/员工|账号/.test(label)) return 'mdi:account-outline';
  return 'mdi:chart-bar';
}

// Backward compatibility with DashboardSummary providers that only send labels and counts.
// Each destination opens the corresponding module, without implying a prefiltered result.
const legacyMetricPaths = new Map<string, string>([
  ['待我审批', '/admin/flow/tasks'],
  ['全企业活跃任务', '/admin/collab/tasks'], ['部门活跃任务', '/admin/collab/tasks'], ['我的协作任务', '/admin/collab/tasks'],
  ['企业待打款报销', '/admin/fin/expenses'], ['部门待打款报销', '/admin/fin/expenses'], ['我的待打款报销', '/admin/fin/expenses'],
  ['企业履约中合同', '/admin/adm/contracts'], ['部门履约中合同', '/admin/adm/contracts'], ['我负责的履约合同', '/admin/adm/contracts'],
  ['企业在职员工', '/admin/hr/employees'], ['部门在职员工', '/admin/hr/employees'],
  ['待确认工资条', '/admin/hr/payroll/myslips']
]);

export function buildBusinessKpis(stats: unknown): KpiCardItem[] {
  if (!Array.isArray(stats)) return [];
  return stats.map((rawSt, idx) => {
    const st = rawSt && typeof rawSt === 'object' ? (rawSt as UnknownRecord) : {};
    const label = String(st.label || '业务指标');
    return {
      key: `stat-${idx}-${String(st.label || idx)}`,
      label,
      value: typeof st.value === 'string' || typeof st.value === 'number' ? st.value : String(st.value ?? '0'),
      subText: String(st.description || ''),
      path: String(st.path ?? legacyMetricPaths.get(label) ?? '').trim(),
      icon: String(st.icon || businessIcon(label)),
      tone: st.tone as KpiCardItem['tone']
    };
  });
}

export function buildOverviewKpis(
  overviewData: UnknownRecord,
  liveUptimeMs: number,
  sseConnected: boolean,
  successRatePct: number,
  latencyGrade: string,
  showGlobalMetrics = true
): KpiCardItem[] {
  const showUsers = overviewData.showUsersCard !== false;
  const scopeDesc = overviewData.scopeLabel
    ? `${String(overviewData.scopeLabel)} · 可管理账号`
    : '当前权限范围可管理账号';
  const userCard: KpiCardItem = {
    key: 'users',
    path: '/admin/system/users',
    label: '系统用户',
    value:
      typeof overviewData.users === 'string' || typeof overviewData.users === 'number'
        ? overviewData.users
        : '—',
    subText: showGlobalMetrics
      ? overviewData.dbDown
        ? '数据库未就绪'
        : '数据库连接健康'
      : scopeDesc,
    badgeText: '账号',
    icon: 'mdi:account-group-outline'
  };
  if (!showGlobalMetrics) {
    const cards: KpiCardItem[] = [];
    if (showUsers) cards.push(userCard);
    cards.push(...buildBusinessKpis(overviewData.stats));
    return cards;
  }
  const errs = Number(overviewData.errors ?? 0);
  const uptimeDisplay = liveUptimeMs > 0 ? fmtUptimeMs(liveUptimeMs) : String(overviewData.uptime || '00:00:00');
  return [
    {
      key: 'requests',
      label: '累计请求',
      value: fmtCount(overviewData.requests ?? 0),
      subText: sseConnected ? 'SSE 实时流采集' : '当前实例总吞吐',
      badgeText: '流量',
      icon: 'mdi:chart-areaspline'
    },
    {
      key: 'errors',
      label: '错误请求',
      value: fmtCount(errs),
      subText: `错误率 ${String(overviewData.errorRate || '0.0%')} · 成功率 ${successRatePct}%`,
      badgeText: errs === 0 ? '零异常' : '需关注',
      icon: errs === 0 ? 'mdi:shield-check-outline' : 'mdi:alert-circle-outline',
      tone: errs === 0 ? 'success' : 'error'
    },
    {
      key: 'avg',
      label: '平均响应',
      value: String(overviewData.avg || '0 µs'),
      subText: latencyGrade,
      badgeText: '延迟',
      icon: 'mdi:lightning-bolt-outline'
    },
    {
      key: 'uptime',
      label: '运行时长',
      value: uptimeDisplay,
      subText: '服务进程持续在线',
      badgeText: '在线',
      icon: 'mdi:clock-outline'
    },
    userCard
  ];
}

export function buildMonitorKpis(todayData: UnknownRecord): KpiCardItem[] {
  const errs = Number(todayData.errors ?? 0);
  return [
    {
      key: 'today_calls',
      label: `${String(todayData.day || '当日')} 请求量`,
      value: fmtCount(todayData.calls ?? 0),
      subText: '当日累计处理请求数',
      badgeText: '吞吐',
      icon: 'mdi:chart-areaspline'
    },
    {
      key: 'today_errors',
      label: '当日错误',
      value: fmtCount(errs),
      subText: errs === 0 ? '无 5xx / 异常错误' : '建议查看错误日志',
      badgeText: errs === 0 ? '健康' : '告警',
      icon: errs === 0 ? 'mdi:shield-check-outline' : 'mdi:alert-circle-outline',
      tone: errs === 0 ? 'success' : 'error'
    },
    {
      key: 'today_avg',
      label: '当日平均耗时',
      value: fmtDurUs(Number(todayData.avg_us ?? 0)),
      subText: '所有路由加权均值',
      badgeText: '均值',
      icon: 'mdi:lightning-bolt-outline'
    },
    {
      key: 'today_max',
      label: '当日峰值耗时',
      value: fmtDurUs(Number(todayData.max_us ?? 0)),
      subText: '单请求最大耗时峰值',
      badgeText: '峰值',
      icon: 'mdi:speedometer'
    }
  ];
}

export function buildHistoryKpis(historyData: UnknownRecord): KpiCardItem[] {
  const errs = Number(historyData.errors ?? 0);
  return [
    {
      key: 'win',
      label: '统计窗口',
      value: String(historyData.window || '24 小时'),
      subText: '当前聚合时间范围',
      icon: 'mdi:calendar-clock'
    },
    {
      key: 'calls',
      label: '总调用量',
      value: fmtCount(historyData.calls ?? 0),
      subText: '窗口内总请求次数',
      icon: 'mdi:chart-bar'
    },
    {
      key: 'errs',
      label: '错误数',
      value: fmtCount(errs),
      subText: errs === 0 ? '零异常记录' : '窗口内累计错误',
      icon: errs === 0 ? 'mdi:shield-check-outline' : 'mdi:alert-circle-outline',
      tone: errs === 0 ? 'success' : 'error'
    },
    {
      key: 'avg_qps',
      label: '平均 QPS',
      value: String(historyData.avgQps || '0.0'),
      subText: '每秒平均吞吐量',
      icon: 'mdi:pulse'
    },
    {
      key: 'peak_qps',
      label: '峰值 QPS',
      value: String(historyData.peakQps || '0.0'),
      subText: '时间桶内最高峰值',
      icon: 'mdi:flash-outline'
    }
  ];
}

/** Limit dashboard drill-down to configured application routes, preserving their filters. */
export function metricTarget(path: string | undefined, allowed: ReadonlySet<string>) {
  if (!path || !path.startsWith('/') || path.startsWith('//')) return undefined;
  const [route] = path.split(/[?#]/);
  return allowed.has(route) ? path : undefined;
}

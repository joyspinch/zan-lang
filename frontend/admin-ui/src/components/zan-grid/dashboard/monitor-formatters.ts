export interface KpiCardItem {
  key: string;
  label: string;
  value: string | number;
  subText: string;
  badgeText?: string;
  icon: string;
  gradient: string;
  accent: string;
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

export function fmtCount(n: any): string {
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

export function buildLiveSeriesRows(series: Array<Record<string, any>>, nowSec = Math.floor(Date.now() / 1000)) {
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

const BUSINESS_KPI_STYLES = [
  { icon: 'mdi:clipboard-check-outline', gradient: 'linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)', accent: '#3b82f6' },
  { icon: 'mdi:checkbox-marked-circle-outline', gradient: 'linear-gradient(135deg, #0891b2 0%, #06b6d4 100%)', accent: '#06b6d4' },
  { icon: 'mdi:cash-multiple', gradient: 'linear-gradient(135deg, #059669 0%, #10b981 100%)', accent: '#10b981' },
  { icon: 'mdi:file-document-check-outline', gradient: 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)', accent: '#f59e0b' },
  { icon: 'mdi:account-tie-outline', gradient: 'linear-gradient(135deg, #db2777 0%, #ec4899 100%)', accent: '#ec4899' }
];

export function buildOverviewKpis(
  overviewData: Record<string, any>,
  liveUptimeMs: number,
  sseConnected: boolean,
  successRatePct: number,
  latencyGrade: string,
  showGlobalMetrics = true
): KpiCardItem[] {
  const showUsers = overviewData.showUsersCard !== false;
  const scopeDesc = overviewData.scopeLabel ? `${overviewData.scopeLabel} · 可管理账号` : '当前权限范围可管理账号';
  const userCard: KpiCardItem = {
    key: 'users',
    label: '系统用户',
    value: overviewData.users ?? '—',
    subText: showGlobalMetrics
      ? overviewData.dbDown
        ? '数据库未就绪'
        : '数据库连接健康'
      : scopeDesc,
    badgeText: '账号',
    icon: 'mdi:account-group-outline',
    gradient: 'linear-gradient(135deg, #7c3aed 0%, #a855f7 100%)',
    accent: '#8b5cf6'
  };
  if (!showGlobalMetrics) {
    const cards: KpiCardItem[] = [];
    if (showUsers) cards.push(userCard);
    const stats = Array.isArray(overviewData.stats) ? overviewData.stats : [];
    const subHint = overviewData.scopeLabel ? `数据视角：${overviewData.scopeLabel}` : '当前权限范围统计';
    stats.forEach((st: any, idx: number) => {
      const style = BUSINESS_KPI_STYLES[idx % BUSINESS_KPI_STYLES.length];
      cards.push({
        key: `stat-${idx}-${String(st?.label || idx)}`,
        label: String(st?.label || '业务指标'),
        value: st?.value ?? '0',
        subText: subHint,
        badgeText: '业务',
        icon: style.icon,
        gradient: style.gradient,
        accent: style.accent
      });
    });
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
      icon: 'mdi:chart-areaspline',
      gradient: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)',
      accent: '#2563eb'
    },
    {
      key: 'errors',
      label: '错误请求',
      value: fmtCount(errs),
      subText: `错误率 ${overviewData.errorRate || '0.0%'} · 成功率 ${successRatePct}%`,
      badgeText: errs === 0 ? '零异常' : '需关注',
      icon: errs === 0 ? 'mdi:shield-check-outline' : 'mdi:alert-circle-outline',
      gradient:
        errs === 0
          ? 'linear-gradient(135deg, #059669 0%, #10b981 100%)'
          : 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
      accent: errs === 0 ? '#10b981' : '#f43f5e'
    },
    {
      key: 'avg',
      label: '平均响应',
      value: String(overviewData.avg || '0 µs'),
      subText: latencyGrade,
      badgeText: '延迟',
      icon: 'mdi:lightning-bolt-outline',
      gradient: 'linear-gradient(135deg, #0284c7 0%, #0ea5e9 100%)',
      accent: '#0ea5e9'
    },
    {
      key: 'uptime',
      label: '运行时长',
      value: uptimeDisplay,
      subText: '服务进程持续在线',
      badgeText: '在线',
      icon: 'mdi:clock-outline',
      gradient: 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)',
      accent: '#f59e0b'
    },
    userCard
  ];
}

export function buildMonitorKpis(todayData: Record<string, any>): KpiCardItem[] {
  const errs = Number(todayData.errors ?? 0);
  return [
    {
      key: 'today_calls',
      label: `${todayData.day || '当日'} 请求量`,
      value: fmtCount(todayData.calls ?? 0),
      subText: '当日累计处理请求数',
      badgeText: '吞吐',
      icon: 'mdi:chart-areaspline',
      gradient: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)',
      accent: '#2563eb'
    },
    {
      key: 'today_errors',
      label: '当日错误',
      value: fmtCount(errs),
      subText: errs === 0 ? '无 5xx / 异常错误' : '建议查看错误日志',
      badgeText: errs === 0 ? '健康' : '告警',
      icon: errs === 0 ? 'mdi:shield-check-outline' : 'mdi:alert-circle-outline',
      gradient:
        errs === 0
          ? 'linear-gradient(135deg, #059669 0%, #10b981 100%)'
          : 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
      accent: errs === 0 ? '#10b981' : '#f43f5e'
    },
    {
      key: 'today_avg',
      label: '当日平均耗时',
      value: fmtDurUs(todayData.avg_us),
      subText: '所有路由加权均值',
      badgeText: '均值',
      icon: 'mdi:lightning-bolt-outline',
      gradient: 'linear-gradient(135deg, #0284c7 0%, #0ea5e9 100%)',
      accent: '#0ea5e9'
    },
    {
      key: 'today_max',
      label: '当日峰值耗时',
      value: fmtDurUs(todayData.max_us),
      subText: '单请求最大耗时峰值',
      badgeText: '峰值',
      icon: 'mdi:speedometer',
      gradient: 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)',
      accent: '#f59e0b'
    }
  ];
}

export function buildHistoryKpis(historyData: Record<string, any>): KpiCardItem[] {
  const errs = Number(historyData.errors ?? 0);
  return [
    {
      key: 'win',
      label: '统计窗口',
      value: String(historyData.window || '24 小时'),
      subText: '当前聚合时间范围',
      icon: 'mdi:calendar-clock',
      gradient: 'linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)',
      accent: '#2563eb'
    },
    {
      key: 'calls',
      label: '总调用量',
      value: fmtCount(historyData.calls ?? 0),
      subText: '窗口内总请求次数',
      icon: 'mdi:chart-bar',
      gradient: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
      accent: '#0ea5e9'
    },
    {
      key: 'errs',
      label: '错误数',
      value: fmtCount(errs),
      subText: errs === 0 ? '零异常记录' : '窗口内累计错误',
      icon: errs === 0 ? 'mdi:shield-check-outline' : 'mdi:alert-circle-outline',
      gradient:
        errs === 0
          ? 'linear-gradient(135deg, #059669 0%, #34d399 100%)'
          : 'linear-gradient(135deg, #e11d48 0%, #fb7185 100%)',
      accent: errs === 0 ? '#10b981' : '#f43f5e'
    },
    {
      key: 'avg_qps',
      label: '平均 QPS',
      value: String(historyData.avgQps || '0.0'),
      subText: '每秒平均吞吐量',
      icon: 'mdi:pulse',
      gradient: 'linear-gradient(135deg, #7c3aed 0%, #a78bfa 100%)',
      accent: '#8b5cf6'
    },
    {
      key: 'peak_qps',
      label: '峰值 QPS',
      value: String(historyData.peakQps || '0.0'),
      subText: '时间桶内最高峰值',
      icon: 'mdi:flash-outline',
      gradient: 'linear-gradient(135deg, #d97706 0%, #fbbf24 100%)',
      accent: '#f59e0b'
    }
  ];
}

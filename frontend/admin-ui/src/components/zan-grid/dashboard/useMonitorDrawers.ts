import { reactive } from 'vue';
import { resolveCrudActionUrl } from '@/service/protocol';

export interface UseMonitorDrawersOptions {
  getApiObj: () => string;
  getConf: () => Record<string, any>;
  getMeta: () => Record<string, any>;
}

async function safeParseJson(resp: Response): Promise<any> {
  try {
    return await resp.json();
  } catch {
    return null;
  }
}

export function useMonitorDrawers(options: UseMonitorDrawersOptions) {
  const tracesDrawer = reactive({
    visible: false,
    loading: false,
    items: [] as Array<Record<string, any>>,
    nextBefore: 0,
    error: ''
  });

  const diagDrawer = reactive({
    visible: false,
    loading: false,
    method: '',
    route: '',
    hours: 1,
    data: null as Record<string, any> | null,
    error: ''
  });

  let tracesAbortController: AbortController | null = null;
  let tracesSeq = 0;
  let diagAbortController: AbortController | null = null;
  let diagSeq = 0;

  async function openTraces(reset = true) {
    tracesDrawer.visible = true;
    tracesDrawer.error = '';
    if (reset) {
      tracesDrawer.items = [];
      tracesDrawer.nextBefore = 0;
    }
    if (options.getMeta().requestProfileEnabled === false) {
      tracesDrawer.loading = false;
      tracesDrawer.error =
        '当前服务未开启单请求耗时追踪（可通过环境变量 ZAN_REQUEST_PROFILE_CAPACITY=256 开启后查看）。';
      return;
    }
    tracesAbortController?.abort();
    const controller = new AbortController();
    tracesAbortController = controller;
    const reqId = ++tracesSeq;
    const timer = setTimeout(() => controller.abort(), 15000);
    tracesDrawer.loading = true;
    try {
      const rawBase = String(options.getConf()?.tracesUrl || '').trim();
      if (!rawBase) {
        tracesDrawer.error = '当前监控屏未配置请求追踪接口地址';
        return;
      }
      const base = resolveCrudActionUrl(options.getApiObj(), rawBase);
      const qs = new URLSearchParams({ limit: '50' });
      if (!reset && tracesDrawer.nextBefore > 0) qs.set('before', String(tracesDrawer.nextBefore));
      const resp = await fetch(`${base}?${qs.toString()}`, { credentials: 'include', signal: controller.signal });
      const json = await safeParseJson(resp);
      if (reqId !== tracesSeq) return;
      if (!resp.ok) {
        tracesDrawer.error =
          resp.status === 503
            ? '当前服务未开启单请求耗时追踪（可通过环境变量 ZAN_REQUEST_PROFILE_CAPACITY=256 开启后查看）。'
            : json?.msg || `请求追踪加载失败（HTTP ${resp.status}）`;
        return;
      }
      const list = Array.isArray(json?.items) ? json.items : Array.isArray(json?.traces) ? json.traces : [];
      tracesDrawer.items = reset ? list : [...tracesDrawer.items, ...list];
      tracesDrawer.nextBefore = Number(json?.next_before || 0);
    } catch (err: any) {
      if (reqId !== tracesSeq || err?.name === 'AbortError') return;
      tracesDrawer.error = err?.message || '加载请求追踪失败';
    } finally {
      clearTimeout(timer);
      if (reqId === tracesSeq) {
        tracesDrawer.loading = false;
      }
    }
  }

  async function openDiagnostics(method: string, route: string) {
    diagDrawer.visible = true;
    diagDrawer.method = method;
    diagDrawer.route = route;
    diagDrawer.error = '';
    diagDrawer.data = null;
    diagAbortController?.abort();
    const controller = new AbortController();
    diagAbortController = controller;
    const reqId = ++diagSeq;
    const timer = setTimeout(() => controller.abort(), 15000);
    diagDrawer.loading = true;
    try {
      const rawBase = String(options.getConf()?.diagnosticsUrl || '').trim();
      if (!rawBase) {
        diagDrawer.error = '当前监控屏未配置路由诊断接口地址';
        return;
      }
      const base = resolveCrudActionUrl(options.getApiObj(), rawBase);
      const qs = new URLSearchParams({ hours: String(diagDrawer.hours), method, route });
      const resp = await fetch(`${base}?${qs.toString()}`, { credentials: 'include', signal: controller.signal });
      const json = await safeParseJson(resp);
      if (reqId !== diagSeq) return;
      if (!resp.ok) {
        diagDrawer.error = json?.msg || `路由诊断加载失败（HTTP ${resp.status}）`;
        return;
      }
      diagDrawer.data = json;
    } catch (err: any) {
      if (reqId !== diagSeq || err?.name === 'AbortError') return;
      diagDrawer.error = err?.message || '路由诊断加载失败';
    } finally {
      clearTimeout(timer);
      if (reqId === diagSeq) {
        diagDrawer.loading = false;
      }
    }
  }

  function cancelDrawerRequests() {
    tracesSeq += 1;
    tracesAbortController?.abort();
    tracesAbortController = null;
    tracesDrawer.loading = false;
    diagSeq += 1;
    diagAbortController?.abort();
    diagAbortController = null;
    diagDrawer.loading = false;
  }

  return {
    tracesDrawer,
    diagDrawer,
    openTraces,
    openDiagnostics,
    cancelDrawerRequests
  };
}

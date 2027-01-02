import {
  type ApiEndpoint,
  type ParamItem,
  buildBodyExample,
  deriveBlock,
  deriveSection,
  extractOpenApiParams,
  extractOpenApiResponses,
  isApiEndpoint,
  parseTextParams,
  sectionSortRank
} from './api-docs-parser';

type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

export interface ApiDocsGroup {
  block: string;
  items: ApiEndpoint[];
}

export interface ApiDocsSectionTab {
  value: string;
  label: string;
  count: number;
}

export interface ApiDocsFilterState {
  keyword: string;
  section: string;
  method: string;
  auth: string;
}

const MAJOR_SECTION_SET = new Set(['/api', '/admin']);

export function mergeApiDocsEndpoints(listRows: UnknownRecord[], specRes: UnknownRecord | null): ApiEndpoint[] {
  const opMap = new Map<string, UnknownRecord>();
  if (specRes?.paths && typeof specRes.paths === 'object') {
    for (const [p, methodsObj] of Object.entries(specRes.paths as UnknownRecord)) {
      if (!methodsObj || typeof methodsObj !== 'object') continue;
      for (const [m, op] of Object.entries(methodsObj as UnknownRecord)) {
        opMap.set(`${m.toUpperCase()} ${p}`, toRecord(op));
      }
    }
  }

  const merged: ApiEndpoint[] = [];
  const seen = new Set<string>();

  for (const row of listRows) {
    const method = String(row.method || 'GET').toUpperCase();
    const path = String(row.path || '');
    if (!isApiEndpoint(method, path)) continue;
    const key = `${method} ${path}`;
    seen.add(key);

    const op = opMap.get(key);
    let params: ParamItem[] = [];
    if (Array.isArray(row.paramItems) && row.paramItems.length > 0) {
      params = row.paramItems.map(rawParam => {
        const p = toRecord(rawParam);
        return {
          name: String(p.name || ''),
          in: String(p.in || 'query'),
          type: String(p.type || 'string'),
          required: Boolean(p.required),
          defaultVal: String(p.default || ''),
          description: String(p.description || '')
        };
      });
    } else if (op) {
      params = extractOpenApiParams(op);
    } else {
      params = [
        ...parseTextParams(String(row.params || ''), 'query'),
        ...parseTextParams(String(row.requestBody || ''), 'body')
      ];
    }

    const placeholderMatches = path.match(/\{([^}]+)\}/g) || [];
    for (const ph of placeholderMatches) {
      const name = ph.slice(1, -1);
      if (!params.some(p => p.name === name && p.in === 'path')) {
        params.unshift({
          name,
          in: 'path',
          type: 'string',
          required: true,
          defaultVal: '',
          description: '路径参数'
        });
      }
    }

    merged.push({
      key,
      method,
      path,
      title: String(row.title && row.title !== '—' ? row.title : op?.summary || '未填写接口说明'),
      authText: String(row.authText || (op?.['x-auth'] ? '需要权限' : op?.['x-login'] ? '需要登录' : '公开')),
      section: String(row.section || deriveSection(path)),
      block: String(row.block || deriveBlock(path)),
      action: String(row.action || op?.operationId || ''),
      params,
      bodyExample: buildBodyExample(params),
      responses: extractOpenApiResponses(op, String(row.responses || ''), String(row.sample || '')),
      responsesText: String(row.responses || ''),
      sample: String(row.sample || '')
    });
  }

  for (const [key, op] of opMap.entries()) {
    if (seen.has(key)) continue;
    const spaceIdx = key.indexOf(' ');
    const method = key.slice(0, spaceIdx);
    const path = key.slice(spaceIdx + 1);
    if (!isApiEndpoint(method, path)) continue;
    const params = extractOpenApiParams(op);
    merged.push({
      key,
      method,
      path,
      title: String(op?.summary || '未填写接口说明'),
      authText: op?.['x-auth'] ? '需要权限' : op?.['x-login'] ? '需要登录' : '公开',
      section: deriveSection(path),
      block: deriveBlock(path),
      action: String(op?.operationId || ''),
      params,
      bodyExample: buildBodyExample(params),
      responses: extractOpenApiResponses(op, '', ''),
      responsesText: '',
      sample: ''
    });
  }

  merged.sort((a, b) => {
    const ra = sectionSortRank(a.section);
    const rb = sectionSortRank(b.section);
    if (ra !== rb) return ra - rb;
    return a.path.localeCompare(b.path) || a.method.localeCompare(b.method);
  });

  return merged;
}

export function buildApiDocsSectionTabs(endpoints: ApiEndpoint[]): ApiDocsSectionTab[] {
  const apiCount = endpoints.filter(e => e.section === '/api').length;
  const adminCount = endpoints.filter(e => e.section === '/admin').length;
  const otherCount = endpoints.length - apiCount - adminCount;

  const list: ApiDocsSectionTab[] = [{ value: '', label: '全部接口', count: endpoints.length }];
  if (apiCount > 0) list.push({ value: '/api', label: '/api 开放与壳接口', count: apiCount });
  if (adminCount > 0) list.push({ value: '/admin', label: '/admin 管理后台接口', count: adminCount });
  if (otherCount > 0) list.push({ value: '__other__', label: '认证与健康探针', count: otherCount });
  return list;
}

export function filterApiDocsEndpoints(endpoints: ApiEndpoint[], filters: ApiDocsFilterState): ApiEndpoint[] {
  const kw = filters.keyword.trim().toLowerCase();
  return endpoints.filter(ep => {
    if (filters.section === '__other__') {
      if (MAJOR_SECTION_SET.has(ep.section)) return false;
    } else if (filters.section && ep.section !== filters.section) {
      return false;
    }
    if (filters.method !== 'ALL' && ep.method !== filters.method) return false;
    if (filters.auth !== 'ALL' && ep.authText !== filters.auth) return false;
    if (kw) {
      const hay = `${ep.method} ${ep.path} ${ep.title} ${ep.block} ${ep.action} ${ep.params.map(p => p.name).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

export function groupApiDocsEndpoints(endpoints: ApiEndpoint[]): ApiDocsGroup[] {
  const map = new Map<string, ApiEndpoint[]>();
  for (const ep of endpoints) {
    const arr = map.get(ep.block) || [];
    arr.push(ep);
    map.set(ep.block, arr);
  }
  return Array.from(map.entries()).map(([block, items]) => ({ block, items }));
}

export function extractApiDocsListRows(listRes: unknown): UnknownRecord[] {
  const root = toRecord(listRes);
  const data = root.data;
  if (Array.isArray(data)) return data as UnknownRecord[];
  const nested = toRecord(data).data;
  if (Array.isArray(nested)) return nested as UnknownRecord[];
  return [];
}

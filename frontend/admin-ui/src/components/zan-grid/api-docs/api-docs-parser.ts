export interface ParamItem {
  name: string;
  in: string;
  type: string;
  required: boolean;
  defaultVal: string;
  description: string;
}

export interface ResponseItem {
  status: string;
  description: string;
  contentType: string;
  example: string;
  schema: string;
}

export interface ApiEndpoint {
  key: string;
  method: string;
  path: string;
  title: string;
  authText: string;
  section: string;
  block: string;
  action: string;
  params: ParamItem[];
  bodyExample: string;
  responses: ResponseItem[];
  responsesText: string;
  sample: string;
}

export function methodTagType(method: string): 'success' | 'info' | 'warning' | 'error' | 'default' {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'success';
    case 'POST':
      return 'info';
    case 'PUT':
    case 'PATCH':
      return 'warning';
    case 'DELETE':
      return 'error';
    default:
      return 'default';
  }
}

export function authTagType(auth: string): 'success' | 'warning' | 'info' | 'default' {
  if (auth === '公开') return 'success';
  if (auth === '需要权限') return 'warning';
  if (auth === '需要登录') return 'info';
  return 'default';
}

export function deriveSection(path: string): string {
  const s = path.startsWith('/') ? path.slice(1) : path;
  const idx = s.indexOf('/');
  const head = idx > 0 ? s.slice(0, idx) : s;
  return head ? `/${head}` : '/';
}

export function deriveBlock(path: string): string {
  const s = path.startsWith('/') ? path.slice(1) : path;
  const parts = s.split('/').filter(Boolean);
  if (parts.length === 0) return '/';
  if (parts.length === 1 || parts[1].startsWith('{')) return `/${parts[0]}`;
  return `/${parts[0]}/${parts[1]}`;
}

export function isApiEndpoint(method: string, path: string): boolean {
  const p = String(path || '').trim();
  const m = String(method || '').toUpperCase();
  if (!p || p === '/') return false;
  if (p.startsWith('/.well-known/')) return false;
  if (/\.(txt|xml|ico|html|css|js|map|png|jpg|svg|webp)$/i.test(p)) return false;
  if (m === 'GET' && ['/login', '/login/index', '/register', '/register/index', '/forgot', '/forgot/index'].includes(p)) {
    return false;
  }
  return true;
}

export function sectionSortRank(section: string): number {
  if (section === '/api') return 0;
  if (section === '/admin') return 1;
  return 2;
}

export function parseTextParams(text: string, defaultLoc: string): ParamItem[] {
  const trimmed = String(text || '').trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') return [];
  return trimmed
    .split(/\s{2,}/)
    .map(chunk => chunk.trim())
    .filter(Boolean)
    .map(chunk => {
      const colonIdx = chunk.indexOf(':');
      const name = colonIdx > 0 ? chunk.slice(0, colonIdx).trim() : chunk;
      let rest = colonIdx > 0 ? chunk.slice(colonIdx + 1).trim() : 'string';
      let required = false;
      let defaultVal = '';
      const eqIdx = rest.indexOf('=');
      if (eqIdx >= 0) {
        defaultVal = rest.slice(eqIdx + 1).trim();
        rest = rest.slice(0, eqIdx).trim();
      }
      if (rest.endsWith('*')) {
        required = true;
        rest = rest.slice(0, -1).trim();
      }
      return {
        name,
        in: defaultLoc,
        type: rest || 'string',
        required,
        defaultVal,
        description: ''
      };
    });
}

type UnknownRecord = Record<string, unknown>;

function toRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

export function buildBodyExample(params: ParamItem[]): string {
  const bodyParams = params.filter(p => p.in === 'body');
  if (bodyParams.length === 0) return '{}';
  const obj: UnknownRecord = {};
  bodyParams.forEach(p => {
    if (p.defaultVal) {
      if (p.type === 'integer' || p.type === 'number') {
        const n = Number(p.defaultVal);
        obj[p.name] = Number.isFinite(n) ? n : 0;
      } else if (p.type === 'boolean') {
        obj[p.name] = p.defaultVal === 'true' || p.defaultVal === '1';
      } else {
        obj[p.name] = p.defaultVal;
      }
    } else if (p.type === 'integer' || p.type === 'number') {
      obj[p.name] = 0;
    } else if (p.type === 'boolean') {
      obj[p.name] = false;
    } else {
      obj[p.name] = '';
    }
  });
  return JSON.stringify(obj, null, 2);
}

export function extractOpenApiParams(op: unknown): ParamItem[] {
  const opRecord = toRecord(op);
  const list: ParamItem[] = [];
  if (Array.isArray(opRecord.parameters)) {
    for (const rawParam of opRecord.parameters) {
      const p = toRecord(rawParam);
      const schema = toRecord(p.schema);
      list.push({
        name: String(p.name || ''),
        in: String(p.in || 'query'),
        type: String(schema.type || 'string'),
        required: Boolean(p.required),
        defaultVal: schema.default !== undefined ? String(schema.default) : '',
        description: String(p.description || '')
      });
    }
  }
  const reqBody = toRecord(opRecord.requestBody);
  const content = toRecord(reqBody.content);
  const bodySchema = toRecord(
    toRecord(content['application/json']).schema ||
      toRecord(content['application/x-www-form-urlencoded']).schema
  );
  if (bodySchema.properties && typeof bodySchema.properties === 'object') {
    const reqSet = new Set<string>(
      Array.isArray(bodySchema.required) ? bodySchema.required.map(String) : []
    );
    for (const [k, rawProp] of Object.entries(bodySchema.properties as UnknownRecord)) {
      const prop = toRecord(rawProp);
      list.push({
        name: k,
        in: 'body',
        type: String(prop.type || 'string'),
        required: reqSet.has(k),
        defaultVal: prop.default !== undefined ? String(prop.default) : '',
        description: String(prop.description || '')
      });
    }
  }
  return list;
}

export function extractOpenApiResponses(op: unknown, fallbackText: string, fallbackSample: string): ResponseItem[] {
  const opRecord = toRecord(op);
  const items: ResponseItem[] = [];
  if (opRecord.responses && typeof opRecord.responses === 'object') {
    for (const [status, rawSpec] of Object.entries(opRecord.responses as UnknownRecord)) {
      const spec = toRecord(rawSpec);
      const contentObj = spec.content && typeof spec.content === 'object' ? (spec.content as UnknownRecord) : {};
      const contentType = Object.keys(contentObj)[0] || 'application/json';
      const media = toRecord(contentObj[contentType]);
      const example =
        media.example !== undefined
          ? typeof media.example === 'string'
            ? media.example
            : JSON.stringify(media.example, null, 2)
          : '';
      const schema = media.schema ? JSON.stringify(media.schema, null, 2) : '';
      items.push({
        status,
        description: String(spec.description || ''),
        contentType,
        example,
        schema
      });
    }
  }
  if (items.length === 0 && (fallbackText || fallbackSample)) {
    items.push({
      status: '200',
      description: fallbackText || '成功',
      contentType: fallbackSample.trim().startsWith('{') ? 'application/json' : 'text/plain',
      example: fallbackSample,
      schema: ''
    });
  }
  return items;
}

export function buildCurlPreview(endpoint: ApiEndpoint | null, origin = 'http://127.0.0.1:8099'): string {
  if (!endpoint) return '';
  const queryParams = endpoint.params.filter(p => p.in === 'query');
  let url = `${origin}${endpoint.path}`;
  if (queryParams.length > 0) {
    const qs = queryParams
      .map(p => `${encodeURIComponent(p.name)}=${encodeURIComponent(p.defaultVal || '')}`)
      .join('&');
    url += `?${qs}`;
  }
  const lines = [`curl -X ${endpoint.method} "${url}"`];
  if (endpoint.authText !== '公开') {
    lines.push('  -H "Cookie: zan_sid=<your_session>"');
  }
  if (endpoint.method !== 'GET' && endpoint.method !== 'HEAD') {
    lines.push('  -H "Content-Type: application/json"');
    lines.push(`  -d '${endpoint.bodyExample.replace(/\n/g, ' ')}'`);
  }
  return lines.join(' \\\n');
}

/**
 * Zan.Mvc 通用壳前端唯一协议契约层（Single Protocol Contract）
 *
 * 集中管理壳层端点、CRUD 动作路径与核心协议 DTO 类型，
 * 避免 URL 字符串和松散 `any` 散落在 store / API / 弹窗组件中。
 */

export interface ShellProtocolEndpoints {
  login: string;
  forgotCode: string;
  forgotReset: string;
  logout: string;
  refreshToken: string;
  userInfo: string;
  userConfig: string;
  menu: string;
  dict: string;
  routeExist: string;
  meta: string;
}

export type ProtocolRecord = Record<string, unknown>;

export interface ThemeSettingsPayload {
  Theme: string;
  Config: string;
}

export interface ListConfResponse extends ProtocolRecord {
  PageType?: string;
  pageType?: string;
  Title?: string;
  title?: string;
}

export interface ListQueryResponse<TRow = ProtocolRecord> extends ProtocolRecord {
  list?: TRow[];
  rows?: TRow[];
  items?: TRow[];
  total?: number;
  count?: number;
}

export type DictMapResponse = ProtocolRecord;
export type ShellMetaResponse = ProtocolRecord;
export type OptionsResponse = ProtocolRecord | unknown[];

export interface FieldEditPayload extends ProtocolRecord {
  id?: string | number;
  field?: string;
  value?: unknown;
}

export interface DeletePayload extends ProtocolRecord {
  id?: string | number;
}

export interface BatchDeletePayload extends ProtocolRecord {
  ids?: Array<string | number>;
}

export const shellEndpoints: ShellProtocolEndpoints = {
  login: '/api/shell/login',
  forgotCode: '/api/shell/forgot/code',
  forgotReset: '/api/shell/forgot/reset',
  logout: '/api/shell/logout',
  refreshToken: '/api/shell/refresh',
  userInfo: '/api/shell/me',
  userConfig: '/api/shell/prefs',
  menu: '/api/shell/menu',
  dict: '/api/shell/dict',
  routeExist: '/api/shell/route-exists',
  meta: '/api/shell/meta'
};

/** 去除 query 与 hash 并标准化前导斜杠，作为 CRUD 接口根路径。 */
export function cleanApiBasePath(apiObj: string): string {
  const normalized = String(apiObj || '').trim();
  if (!normalized) return '';
  const [withoutHash] = normalized.split('#');
  const [withoutQuery] = withoutHash.split('?');
  const clean = withoutQuery.trim().replace(/\/+$/, '');
  if (!clean) return '';
  return clean.startsWith('/') ? clean : `/${clean}`;
}

/** 拼接 CRUD 子动作路径；若 action 已是绝对路径（/ 开头），直接返回。 */
export function resolveCrudActionUrl(apiObj: string, action: string): string {
  const act = String(action || '').trim();
  if (!act) return cleanApiBasePath(apiObj);
  if (act.startsWith('/')) return act;
  const base = cleanApiBasePath(apiObj);
  if (!base) return `/${act.replace(/^\/+/, '')}`;
  return `${base}/${act.replace(/^\/+/, '')}`;
}

/** 结合 VITE_BASE_URL 生成 SPA 内路径（如 /ui/ + /login → /ui/login），防止子路径部署跳出应用。 */
export function joinAppBaseUrl(routePath: string): string {
  const base = String(import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  const cleanPath = routePath.startsWith('/') ? routePath : `/${routePath}`;
  return base ? `${base}${cleanPath}` : cleanPath;
}

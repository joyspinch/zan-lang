import { request } from '../request';
import {
  cleanApiBasePath,
  shellEndpoints,
  type BatchDeletePayload,
  type DeletePayload,
  type DictMapResponse,
  type FieldEditPayload,
  type ListConfResponse,
  type ListQueryResponse,
  type OptionsResponse,
  type ProtocolRecord,
  type ShellMetaResponse,
  type ThemeSettingsPayload
} from '../protocol';

function getBaseUrl(apiObj: string): string {
  return cleanApiBasePath(apiObj);
}

export function getDictAsync() {
  return request<DictMapResponse>({ url: shellEndpoints.dict });
}

export function getShellMetaAsync(company?: string) {
  const c = String(company || '').trim();
  return request<ShellMetaResponse>({
    url: shellEndpoints.meta,
    params: c ? { company: c } : undefined,
    headers: c ? { 'X-Company-Code': c } : undefined
  });
}

export function saveThemeSettingsAsync(themeSettings: App.Theme.ThemeSetting) {
  return request<ProtocolRecord>({
    url: shellEndpoints.userConfig,
    method: 'post',
    data: { value: JSON.stringify(themeSettings), field: 'Theme' }
  });
}

export function getThemeSettingsAsync() {
  return request<ThemeSettingsPayload>({
    url: shellEndpoints.userConfig,
    method: 'get'
  });
}

export function listConfAsync<T extends ListConfResponse = ListConfResponse>(
  apiObj: string,
  conf?: ProtocolRecord,
  signal?: AbortSignal
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<T>({
    url: baseUrl.endsWith('conf') ? baseUrl : `${baseUrl}/conf`,
    method: 'put',
    data: conf,
    signal
  });
}

export function getListAsync<TRow = ProtocolRecord>(
  _local: boolean,
  apiObj: string,
  conf?: ProtocolRecord,
  signal?: AbortSignal
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<ListQueryResponse<TRow>>({
    url: `${baseUrl}/list`,
    method: 'post',
    data: conf,
    signal
  });
}

export function editDataAsync<TResp = ProtocolRecord>(
  _local: boolean,
  apiObj: string,
  conf?: ProtocolRecord
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<TResp>({
    url: `${baseUrl}/edit`,
    method: 'post',
    data: conf
  });
}

export function fieldAsync<TResp = ProtocolRecord>(
  _local: boolean,
  apiObj: string,
  conf?: FieldEditPayload
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<TResp>({
    url: `${baseUrl}/field`,
    method: 'post',
    data: conf
  });
}

export function deleteAsync<TResp = ProtocolRecord>(
  _local: boolean,
  apiObj: string,
  conf?: DeletePayload
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<TResp>({
    url: `${baseUrl}/delete`,
    method: 'post',
    data: conf
  });
}

export function batchDeleteAsync<TResp = ProtocolRecord>(
  _local: boolean,
  apiObj: string,
  conf?: BatchDeletePayload
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<TResp>({
    url: `${baseUrl}/batchdelete`,
    method: 'post',
    data: conf
  });
}

export function optionsAsync<TResp = OptionsResponse>(
  _local: boolean,
  apiObj: string,
  conf?: ProtocolRecord,
  signal?: AbortSignal
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<TResp>({
    url: `${baseUrl}/options`,
    method: 'get',
    params: conf,
    signal
  });
}

export function postDataAsync<TResp = ProtocolRecord>(
  _local: boolean,
  apiObj: string,
  conf?: ProtocolRecord | FormData,
  signal?: AbortSignal
) {
  const baseUrl = getBaseUrl(apiObj);
  return request<TResp>({
    url: baseUrl,
    method: 'post',
    data: conf,
    signal
  });
}

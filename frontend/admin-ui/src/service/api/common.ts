import { request } from '../request';
import { cleanApiBasePath, shellEndpoints } from '../protocol';

function getBaseUrl(apiObj: string): string {
  return cleanApiBasePath(apiObj);
}

export function getDictAsync() {
  return request<Api.Common.Response<any>>({ url: shellEndpoints.dict });
}

export function getShellMetaAsync(company?: string) {
  const c = String(company || '').trim();
  return request<Api.Common.Response<any>>({
    url: shellEndpoints.meta,
    params: c ? { company: c } : undefined,
    headers: c ? { 'X-Company-Code': c } : undefined
  });
}

export function saveThemeSettingsAsync(themeSettings: App.Theme.ThemeSetting) {
  return request<Api.Common.Response<any>>({
    url: shellEndpoints.userConfig,
    method: 'post',
    data: { value: JSON.stringify(themeSettings), field: 'Theme' }
  });
}

export function getThemeSettingsAsync() {
  return request<Api.Common.Response<{ Theme: string; Config: string }>>({
    url: shellEndpoints.userConfig,
    method: 'get'
  });
}

export function listConfAsync(apiObj: string, conf: any, signal?: AbortSignal) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: baseUrl.endsWith('conf') ? baseUrl : `${baseUrl}/conf`,
    method: 'put',
    data: conf,
    signal
  } as any);
}

export function getListAsync(_local: boolean, apiObj: string, conf: any, signal?: AbortSignal) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: `${baseUrl}/list`,
    method: 'post',
    data: conf,
    signal
  } as any);
}

export function editDataAsync(_local: boolean, apiObj: string, conf: any) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: `${baseUrl}/edit`,
    method: 'post',
    data: conf
  } as any);
}

export function fieldAsync(_local: boolean, apiObj: string, conf: any) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: `${baseUrl}/field`,
    method: 'post',
    data: conf
  } as any);
}

export function deleteAsync(_local: boolean, apiObj: string, conf: any) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: `${baseUrl}/delete`,
    method: 'post',
    data: conf
  } as any);
}

export function batchDeleteAsync(_local: boolean, apiObj: string, conf: any) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: `${baseUrl}/batchdelete`,
    method: 'post',
    data: conf
  } as any);
}

export function optionsAsync(_local: boolean, apiObj: string, conf: any, signal?: AbortSignal) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: `${baseUrl}/options`,
    method: 'get',
    params: conf,
    signal
  } as any);
}

export function postDataAsync(_local: boolean, apiObj: string, conf: any, signal?: AbortSignal) {
  const baseUrl = getBaseUrl(apiObj);
  return request<Api.Common.Response<any>>({
    url: baseUrl,
    method: 'post',
    data: conf,
    signal
  } as any);
}

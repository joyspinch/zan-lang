import type { CreateAxiosDefaults } from 'axios';
import type { IAxiosRetryConfig } from 'axios-retry';
import { isHttpSuccess } from './shared';
import type { RequestOption } from './type';

/**
 * Lightweight bracket-notation query serializer replacing `qs` (~85KB with transitive deps).
 * Matches `qs.stringify` default output for primitives, arrays (`a[0]=1`), nested objects (`a[b]=1`), and Dates.
 */
export function serializeQueryParams(params: unknown): string {
  if (!params || typeof params !== 'object') return '';
  const pairs: string[] = [];

  const append = (prefix: string, value: unknown) => {
    if (value === undefined) return;
    if (value === null) {
      pairs.push(`${encodeURIComponent(prefix)}=`);
      return;
    }
    if (value instanceof Date) {
      pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(value.toISOString())}`);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        append(`${prefix}[${index}]`, item);
      });
      return;
    }
    if (typeof value === 'object') {
      Object.keys(value as Record<string, unknown>).forEach(key => {
        append(`${prefix}[${key}]`, (value as Record<string, unknown>)[key]);
      });
      return;
    }
    pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
  };

  Object.keys(params as Record<string, unknown>).forEach(key => {
    append(key, (params as Record<string, unknown>)[key]);
  });

  return pairs.join('&');
}

export function createDefaultOptions<
  ResponseData,
  ApiData = ResponseData,
  State extends Record<string, unknown> = Record<string, unknown>
>(options?: Partial<RequestOption<ResponseData, ApiData, State>>) {
  const opts: RequestOption<ResponseData, ApiData, State> = {
    defaultState: {} as State,
    transform: async response => response.data as unknown as ApiData,
    transformBackendResponse: async response => response.data as unknown as ApiData,
    onRequest: async config => config,
    isBackendSuccess: _response => true,
    onBackendFail: async () => {},
    onError: async () => {}
  };

  if (options?.transform) {
    opts.transform = options.transform;
  } else {
    opts.transform = options?.transformBackendResponse || opts.transform;
  }

  Object.assign(opts, options);

  return opts;
}

export function createRetryOptions(config?: Partial<CreateAxiosDefaults>) {
  const retryConfig: IAxiosRetryConfig = {
    retries: 0
  };

  Object.assign(retryConfig, config);

  return retryConfig;
}

export function createAxiosConfig(config?: Partial<CreateAxiosDefaults>) {
  const TEN_SECONDS = 180 * 1000;

  const axiosConfig: CreateAxiosDefaults = {
    timeout: TEN_SECONDS,
    headers: {
      'Content-Type': 'application/json'
    },
    validateStatus: isHttpSuccess,
    paramsSerializer: params => {
      return serializeQueryParams(params);
    }
  };

  Object.assign(axiosConfig, config);

  return axiosConfig;
}

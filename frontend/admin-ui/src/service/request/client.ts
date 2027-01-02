import axios, { AxiosError } from 'axios';
import type { AxiosRequestConfig, AxiosResponse, CreateAxiosDefaults, InternalAxiosRequestConfig } from 'axios';
import type {
  CustomAxiosRequestConfig,
  FlatRequestInstance,
  MappedType,
  RequestOption,
  ResponseType
} from './type';

export const REQUEST_ID_KEY = 'X-Request-Id';
export const BACKEND_ERROR_CODE = 'BACKEND_ERROR';

let nextRequestSeq = 0;

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  nextRequestSeq += 1;
  return `zan-req-${Date.now().toString(36)}-${nextRequestSeq.toString(36)}`;
}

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

function isHttpSuccess(status: number): boolean {
  return (status >= 200 && status < 300) || status === 304;
}

async function decodeBinaryJsonErrorIfNeeded(response: AxiosResponse): Promise<void> {
  const responseType: ResponseType = (response.config?.responseType as ResponseType) || 'json';
  if (responseType === 'json') return;
  const isJson = response.headers?.['content-type']?.includes('application/json');
  if (!isJson) return;

  try {
    const data = response.data;
    if (typeof data === 'string') {
      response.data = JSON.parse(data);
      return;
    }
    if (responseType === 'blob' && Object.prototype.toString.call(data) === '[object Blob]') {
      response.data = JSON.parse(await data.text());
      return;
    }
    if (
      (responseType === 'arrayBuffer' || responseType === 'arraybuffer') &&
      Object.prototype.toString.call(data) === '[object ArrayBuffer]'
    ) {
      response.data = JSON.parse(new TextDecoder().decode(data));
    }
  } catch {
    // preserve raw payload if JSON parse fails
  }
}

export function createFlatRequest<
  ResponseData = unknown,
  ApiData = unknown,
  State extends Record<string, unknown> = Record<string, unknown>
>(axiosConfig?: CreateAxiosDefaults, options?: RequestOption<ResponseData, ApiData, State>) {
  const transformFn =
    options?.transform ??
    options?.transformBackendResponse ??
    (async (response: AxiosResponse<ResponseData>) => response.data as unknown as ApiData);

  const onRequest = options?.onRequest ?? (async config => config);
  const isBackendSuccess = options?.isBackendSuccess ?? (() => true);
  const onBackendFail = options?.onBackendFail ?? (async () => {});
  const onError = options?.onError ?? (async () => {});
  const state = (options?.defaultState ?? {}) as State;

  const instance = axios.create({
    timeout: 180 * 1000,
    headers: {
      'Content-Type': 'application/json'
    },
    validateStatus: isHttpSuccess,
    paramsSerializer: params => serializeQueryParams(params),
    ...axiosConfig
  });

  const abortControllerMap = new Map<string, AbortController>();

  function cleanupAbortController(config?: InternalAxiosRequestConfig | CustomAxiosRequestConfig) {
    if (!config?.headers) return;
    const headers = config.headers as unknown as { get?: (key: string) => unknown } & Record<string, unknown>;
    const requestId = typeof headers.get === 'function' ? headers.get(REQUEST_ID_KEY) : headers[REQUEST_ID_KEY];
    if (requestId) {
      abortControllerMap.delete(String(requestId));
    }
  }

  instance.interceptors.request.use(async conf => {
    const config: InternalAxiosRequestConfig = { ...conf };
    const requestId = createRequestId();
    config.headers.set(REQUEST_ID_KEY, requestId);

    if (!config.signal) {
      const abortController = new AbortController();
      config.signal = abortController.signal;
      abortControllerMap.set(requestId, abortController);
    }

    try {
      return (await onRequest(config)) || config;
    } catch (err) {
      abortControllerMap.delete(requestId);
      throw err;
    }
  });

  instance.interceptors.response.use(
    async response => {
      cleanupAbortController(response.config);
      const responseType: ResponseType = (response.config?.responseType as ResponseType) || 'json';
      await decodeBinaryJsonErrorIfNeeded(response);

      if (responseType !== 'json' || isBackendSuccess(response)) {
        return response;
      }

      const fail = await onBackendFail(response, instance);
      if (fail) {
        return fail;
      }

      const backendError = new AxiosError<ResponseData>(
        'the backend request error',
        BACKEND_ERROR_CODE,
        response.config,
        response.request,
        response
      );
      await onError(backendError);
      return Promise.reject(backendError);
    },
    async (error: AxiosError<ResponseData>) => {
      cleanupAbortController(error.config);
      if (options?.onHttpError) {
        const recovered = await options.onHttpError(error, instance);
        if (recovered) {
          return recovered;
        }
      }
      await onError(error);
      return Promise.reject(error);
    }
  );

  function cancelAllRequest() {
    abortControllerMap.forEach(controller => controller.abort());
    abortControllerMap.clear();
  }

  const flatRequest: FlatRequestInstance<ResponseData, ApiData, State> = async function flatRequest<
    T extends ApiData = ApiData,
    R extends ResponseType = 'json'
  >(config: CustomAxiosRequestConfig<R>) {
    try {
      const normalizedConfig = {
        ...config,
        responseType: config.responseType === 'arrayBuffer' ? 'arraybuffer' : config.responseType
      };
      const response: AxiosResponse<ResponseData> = await instance(normalizedConfig as AxiosRequestConfig);
      const responseType = response.config?.responseType || 'json';
      const data = responseType === 'json' ? await transformFn(response) : response.data;
      return {
        data: data as MappedType<R, T>,
        error: null,
        response
      };
    } catch (error) {
      return {
        data: null,
        error,
        response: (error as AxiosError<ResponseData>).response
      };
    }
  } as FlatRequestInstance<ResponseData, ApiData, State>;

  flatRequest.cancelAllRequest = cancelAllRequest;
  flatRequest.state = state;

  return flatRequest;
}

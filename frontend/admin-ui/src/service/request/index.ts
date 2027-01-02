import axios from 'axios';
import type { AxiosError, AxiosHeaders, AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '@/store/modules/auth';
import { getRefreshToken, setRefreshToken, setToken } from '@/store/modules/auth/shared';
import { useShellStore } from '@/store/modules/shell';
import { useTaskStore } from '@/store/modules/task';
import { getServiceBaseURL } from '@/utils/service';
import { notifyContainerUnauthorized } from '@/utils/auth/external-auth';
import { $t } from '@/locales';
import { joinAppBaseUrl, shellEndpoints } from '../protocol';
import { BACKEND_ERROR_CODE, createFlatRequest } from './client';
import { getAuthorization, showErrorMsg } from './shared';
import type { RequestInstanceState } from './type';

const isHttpProxy = import.meta.env.DEV && import.meta.env.VITE_HTTP_PROXY === 'Y';
const { baseURL } = getServiceBaseURL(import.meta.env, isHttpProxy);

const xsrf = { xsrfCookieName: 'csrf_token', xsrfHeaderName: 'X-CSRF-Token' };

type UnknownRecord = Record<string, unknown>;
type RetriableRequestConfig = InternalAxiosRequestConfig & { _authRetried?: boolean };

interface BackendEnvelope {
  resp_code?: string | number;
  code?: string | number;
  msg?: string;
  error?: string;
  data?: unknown;
}

function asEnvelope(value: unknown): BackendEnvelope {
  return value && typeof value === 'object' ? (value as BackendEnvelope) : {};
}

function asRecord(value: unknown): UnknownRecord | undefined {
  return value && typeof value === 'object' ? (value as UnknownRecord) : undefined;
}

let logoutResetPromise: Promise<void> | null = null;
let refreshTokenPromise: Promise<string | null> | null = null;

function triggerSingleFlightLogout(): Promise<void> {
  if (logoutResetPromise) return logoutResetPromise;
  notifyContainerUnauthorized();
  const authStore = useAuthStore();
  logoutResetPromise = authStore
    .resetStore()
    .catch(error => {
      console.error('Logout error:', error);
      window.location.href = joinAppBaseUrl('/login');
    })
    .finally(() => {
      logoutResetPromise = null;
    });
  return logoutResetPromise;
}

function isAuthEndpointUrl(url: string): boolean {
  return /\/(?:login|logout|refresh)(?:\?|$)/i.test(url);
}

/**
 * Single-flight silent token refresh on HTTP 401 when a refreshToken is available.
 * Concurrent 401 responses await the same refresh request and replay seamlessly.
 */
async function trySingleFlightRefresh(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  if (refreshTokenPromise) return refreshTokenPromise;

  const refreshUrl = String(import.meta.env.VITE_SERVICE_REFRESH_TOKEN_URL || shellEndpoints.refreshToken);
  refreshTokenPromise = axios
    .post(
      refreshUrl,
      { refreshToken },
      {
        baseURL,
        ...xsrf,
        timeout: 15_000,
        withCredentials: true
      }
    )
    .then(resp => {
      const root = asRecord(resp.data);
      const payload = asRecord(root?.data) ?? root;
      const nextAccess = String(payload?.AccessToken || payload?.accessToken || payload?.token || '').trim();
      if (!nextAccess) return null;
      setToken(nextAccess);
      const nextRefresh = String(payload?.RefreshToken || payload?.refreshToken || '').trim();
      if (nextRefresh) {
        setRefreshToken(nextRefresh);
      }
      try {
        useAuthStore().token = nextAccess;
      } catch {
        // store may not be mounted yet
      }
      return nextAccess;
    })
    .catch(() => null)
    .finally(() => {
      refreshTokenPromise = null;
    });

  return refreshTokenPromise;
}

async function handleUnauthorizedReplay(
  error: AxiosError<App.Service.Response<unknown>>,
  instance: AxiosInstance
): Promise<AxiosResponse | null> {
  const httpStatus = Number(error.response?.status || 0);
  const config = error.config as RetriableRequestConfig | undefined;
  const reqUrl = String(config?.url || '');
  if (httpStatus !== 401 || !config || config._authRetried || isAuthEndpointUrl(reqUrl)) {
    return null;
  }

  const nextToken = await trySingleFlightRefresh();
  if (!nextToken) {
    return null;
  }

  config._authRetried = true;
  if (config.headers && typeof config.headers.set === 'function') {
    config.headers.set('Authorization', `Bearer ${nextToken}`);
  } else {
    config.headers = Object.assign({}, config.headers, { Authorization: `Bearer ${nextToken}` }) as AxiosHeaders;
  }
  return instance(config);
}

export const request = createFlatRequest(
  {
    baseURL,
    ...xsrf,
    timeout: 60 * 1000
  },
  {
    defaultState: {
      errMsgStack: []
    } as RequestInstanceState,
    transform(response: AxiosResponse<App.Service.Response<unknown>>) {
      const payload = response.data?.data;
      if (payload && typeof payload === 'object' && ('task' in payload || 'taskId' in payload)) {
        try {
          useTaskStore().attachTaskFromResponse(payload);
        } catch {
          // ignore if store not yet active
        }
      }
      return payload;
    },
    async onRequest(config) {
      const Authorization = getAuthorization();
      Object.assign(config.headers, { Authorization });
      return config;
    },
    isBackendSuccess(response) {
      const data = asEnvelope(response.data);
      const code = data.resp_code ?? data.code;
      return String(code) === import.meta.env.VITE_SERVICE_SUCCESS_CODE || code === 0;
    },
    async onBackendFail(response) {
      const rawData = asEnvelope(response.data);
      const responseCode = String(rawData.resp_code ?? rawData.code ?? '');

      function handleLogout() {
        void triggerSingleFlightLogout();
      }

      let cleaned = false;
      function logoutAndCleanup() {
        if (cleaned) return;
        cleaned = true;
        window.removeEventListener('beforeunload', handleLogout);
        handleLogout();
        request.state.errMsgStack = request.state.errMsgStack.filter(msg => msg !== response.data.msg);
      }

      const logoutCodes = import.meta.env.VITE_SERVICE_LOGOUT_CODES?.split(',') || [];
      if (logoutCodes.includes(responseCode)) {
        handleLogout();
        return null;
      }

      if (useShellStore().triggerBlockingCode(responseCode, rawData.msg, asRecord(rawData.data) ?? asRecord(rawData))) {
        return null;
      }

      const modalLogoutCodes = import.meta.env.VITE_SERVICE_MODAL_LOGOUT_CODES?.split(',') || [];
      if (modalLogoutCodes.includes(responseCode) && !request.state.errMsgStack?.includes(response.data.msg)) {
        if (!window.$dialog) {
          handleLogout();
          return null;
        }

        request.state.errMsgStack = [...(request.state.errMsgStack || []), response.data.msg];
        window.addEventListener('beforeunload', handleLogout);

        window.$dialog.error({
          title: $t('common.error'),
          content: response.data.msg,
          positiveText: $t('common.confirm'),
          maskClosable: false,
          closeOnEsc: false,
          onPositiveClick() {
            logoutAndCleanup();
          },
          onClose() {
            logoutAndCleanup();
          },
          onAfterLeave() {
            window.removeEventListener('beforeunload', handleLogout);
          }
        });

        return null;
      }

      return null;
    },
    onHttpError(error, instance) {
      return handleUnauthorizedReplay(error, instance);
    },
    onError(error) {
      if (error.code === 'ERR_CANCELED') {
        return;
      }

      let message = error.message;
      let backendErrorCode = '';
      const rawData = asEnvelope(error.response?.data);
      const responseCode = String(rawData.resp_code ?? rawData.code ?? '');

      if (error.code === BACKEND_ERROR_CODE) {
        message = rawData.msg || message;
        backendErrorCode = responseCode;
      }
      message = rawData.error || rawData.msg || message;

      const httpStatus = Number(error.response?.status || 0);
      const reqUrl = String(error.config?.url || '');
      if (httpStatus === 401 && !isAuthEndpointUrl(reqUrl)) {
        void triggerSingleFlightLogout();
      }

      const blockingCode = backendErrorCode || responseCode;
      if (blockingCode && useShellStore().triggerBlockingCode(blockingCode, message, asRecord(rawData.data) ?? asRecord(rawData))) {
        return;
      }

      const modalLogoutCodes = import.meta.env.VITE_SERVICE_MODAL_LOGOUT_CODES?.split(',') || [];
      if (modalLogoutCodes.includes(blockingCode)) {
        return;
      }

      showErrorMsg(request.state, message);
    }
  }
);

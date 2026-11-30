import type { AxiosResponse } from 'axios';
import { BACKEND_ERROR_CODE, createFlatRequest } from '@sa/axios';
import { useAuthStore } from '@/store/modules/auth';
import { useShellStore } from '@/store/modules/shell';
import { useTaskStore } from '@/store/modules/task';
import { getServiceBaseURL } from '@/utils/service';
import { notifyContainerUnauthorized } from '@/utils/external-auth';
import { $t } from '@/locales';
import { joinAppBaseUrl } from '../protocol';
import { getAuthorization, showErrorMsg } from './shared';
import type { RequestInstanceState } from './type';

const isHttpProxy = import.meta.env.DEV && import.meta.env.VITE_HTTP_PROXY === 'Y';
const { baseURL } = getServiceBaseURL(import.meta.env, isHttpProxy);

let logoutResetPromise: Promise<void> | null = null;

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

export const request = createFlatRequest(
  {
    baseURL,
    timeout: 60 * 1000
  },
  {
    defaultState: {
      errMsgStack: []
    } as RequestInstanceState,
    transform(response: AxiosResponse<App.Service.Response<any>>) {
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
      // 兼容 Zan.Mvc 壳信封 resp_code === "0000" 以及标准 ApiController code === 0
      const data = response.data as any;
      const code = data?.resp_code ?? data?.code;
      return String(code) === import.meta.env.VITE_SERVICE_SUCCESS_CODE || code === 0;
    },
    async onBackendFail(response, _instance) {
      const rawData = response.data as any;
      const responseCode = String(rawData?.resp_code ?? rawData?.code ?? '');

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

      if (useShellStore().triggerBlockingCode(responseCode, rawData?.msg, rawData?.data || rawData)) {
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
    onError(error) {
      if (error.code === 'ERR_CANCELED') {
        return;
      }

      let message = error.message;
      let backendErrorCode = '';
      const rawData = error.response?.data as any;
      const responseCode = String(rawData?.resp_code ?? rawData?.code ?? '');

      if (error.code === BACKEND_ERROR_CODE) {
        message = rawData?.msg || message;
        backendErrorCode = responseCode;
      }
      message = rawData?.error || rawData?.msg || message;

      const httpStatus = Number(error.response?.status || 0);
      const reqUrl = String(error.config?.url || '');
      if (httpStatus === 401 && !/\/login(?:\?|$)/.test(reqUrl)) {
        void triggerSingleFlightLogout();
      }

      const blockingCode = backendErrorCode || responseCode;
      if (blockingCode && useShellStore().triggerBlockingCode(blockingCode, message, rawData?.data || rawData)) {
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

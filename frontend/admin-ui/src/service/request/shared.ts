import { getToken } from '@/store/modules/auth/shared';
import type { RequestInstanceState } from './type';

export function getAuthorization() {
  const token = getToken();
  return token ? `Bearer ${token}` : null;
}

let errMsgClearTimer: ReturnType<typeof setTimeout> | null = null;

export function showErrorMsg(state: RequestInstanceState, message: string) {
  if (!state.errMsgStack?.length) {
    state.errMsgStack = [];
  }

  const isExist = state.errMsgStack.includes(message);

  if (!isExist) {
    if (!window.$message) {
      return;
    }

    state.errMsgStack.push(message);

    window.$message.error(message, {
      onLeave: () => {
        state.errMsgStack = state.errMsgStack.filter(msg => msg !== message);

        if (errMsgClearTimer) {
          clearTimeout(errMsgClearTimer);
        }
        errMsgClearTimer = setTimeout(() => {
          errMsgClearTimer = null;
          state.errMsgStack = [];
        }, 5000);
      }
    });
  }
}

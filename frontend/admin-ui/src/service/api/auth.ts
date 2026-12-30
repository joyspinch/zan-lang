import { request } from '../request';
import { shellEndpoints } from '../protocol';

/**
 * Login
 *
 * @param userName User name
 * @param password Password
 */
export function fetchLogin(userName: string, password: string, company?: string) {
  const c = String(company || '').trim();
  return request<Api.Auth.LoginToken>({
    url: shellEndpoints.login,
    method: 'post',
    data: {
      userName,
      password,
      ...(c ? { company: c } : {})
    },
    headers: c ? { 'X-Company-Code': c } : undefined
  });
}

export function requestPasswordCode(email: string, company: string) {
  return request({
    url: shellEndpoints.forgotCode,
    method: 'post',
    data: { email },
    headers: company ? { 'X-Company-Code': company } : undefined
  });
}

export function resetPassword(email: string, code: string, newPassword: string, company: string) {
  return request({
    url: shellEndpoints.forgotReset,
    method: 'post',
    data: { email, code, newPassword },
    headers: company ? { 'X-Company-Code': company } : undefined
  });
}

/** Logout and revoke server session cookie */
export function fetchLogout() {
  return request({
    url: shellEndpoints.logout,
    method: 'post'
  });
}

/** Get user info */
export function fetchGetUserInfo() {
  return request<Api.Auth.UserInfo>({ url: shellEndpoints.userInfo });
}

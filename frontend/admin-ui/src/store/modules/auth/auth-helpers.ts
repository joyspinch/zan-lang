export interface ExternalLoginTokenPayload {
  UserID: number;
  RoleID: number;
  NickName: string;
  UserName: string;
  CreateAt: string;
  AccessToken: string;
  Expires: number;
}

export function extractRefreshToken(
  loginToken: { RefreshToken?: string; refreshToken?: string } | null | undefined
): string {
  return String(loginToken?.RefreshToken || loginToken?.refreshToken || '').trim();
}

export function buildExternalLoginToken(payload: Record<string, unknown>, accessToken: string): ExternalLoginTokenPayload {
  return {
    UserID: Number(payload.UserID || 0),
    RoleID: Number(payload.RoleID || 0),
    NickName: String(payload.NickName || ''),
    UserName: String(payload.UserName || ''),
    CreateAt: String(payload.CreateAt || ''),
    AccessToken: accessToken,
    Expires: Number(payload.Expires || 0)
  };
}

export function shouldClearWorkspaceTabs(
  lastLoginUserId: string | null | undefined,
  currentUserId: number | string | null | undefined
): boolean {
  if (!currentUserId) return false;
  return !lastLoginUserId || lastLoginUserId !== String(currentUserId);
}

export function shouldRedirectAfterAuth(requestedRedirect: boolean, tabsCleared: boolean): boolean {
  return tabsCleared ? false : requestedRedirect;
}

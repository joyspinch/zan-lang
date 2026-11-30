declare namespace Api {
  /**
   * namespace Auth
   *
   * backend api module: "auth"
   */
  namespace Auth {
    interface LoginToken {
      UserID: number;
      RoleID: number;
      NickName: string;
      UserName: string;
      CreateAt: string;
      AccessToken: string;
      Expires: number;
    }

    interface UserInfo {
      UserID: number;
      RoleID: number;
      NickName: string;
      UserName: string;
      CreateAt: string;
    }
  }
}

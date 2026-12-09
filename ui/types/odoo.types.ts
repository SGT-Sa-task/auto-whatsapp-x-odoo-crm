export interface OdooAuthentication {
  serverUrl: string;
  database: string;
  email: string;
}

export interface AuthUserInfo {
  uid: number;
  name: string;
  login: string;
}

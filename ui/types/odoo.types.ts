export interface AuthUserInfo {
  uid: number;
  name: string;
  login: string;
}

export interface OdooLoginPayload {
  login: string;
  password: string;
}

export type AuthStatus =
  | "checking"
  | "authenticated"
  | "unauthenticated"
  | "network_error";

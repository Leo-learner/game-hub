export declare const DEFAULT_AUTH_URL: string;

export interface DkzAuthUser {
  id: string;
  username: string;
  name: string | null;
  email?: string | null;
  authTime?: number;
}

export interface DkzBootOptions {
  authUrl?: string;
  requireSignIn?: boolean;
  redirectTo?: string;
  syncCookie?: boolean;
}

export interface DkzAuthClient {
  signedIn: boolean;
  user: DkzAuthUser | null;
  authUrl: string;
  getToken(force?: boolean): Promise<string | null>;
  signIn(returnTo?: string): void;
  reauth(returnTo?: string): void;
  signOut(returnTo?: string): Promise<void>;
  openAccount(returnTo?: string): void;
}

export declare function bootDkzAuth(options?: DkzBootOptions): Promise<DkzAuthClient>;

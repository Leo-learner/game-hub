// Shared local RS256 session verification for all dkz12345.com sites.
// Zero external dependencies: uses only Node's built-in `node:crypto`.
// Sites only hold the public key (PEM) — no network calls and no secret key.
import { createPublicKey, verify as cryptoVerify, type KeyObject } from 'node:crypto';
import { ownerSessionAcceptable, type OwnerSite } from './owner-policy.js';

export const AUTH_ISSUER = 'https://accounts.dkz12345.com';
export const ACCOUNTS_URL = 'https://accounts.dkz12345.com';
export const SESSION_COOKIE = '__dkz_session';

export interface AuthSessionClaims {
  iss: string;
  sub: string;
  sid: string;
  azp: string;
  iat: number;
  nbf: number;
  exp: number;
  auth_time: number;
  username: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  [key: string]: unknown;
}

export interface AuthUser {
  id: string;
  sessionId: string;
  username: string;
  name: string | null;
  email: string | null;
  image: string | null;
  authTime: number;
}

export type TokenSource = 'bearer' | 'cookie';

export type AuthResult =
  | { ok: true; user: AuthUser; claims: AuthSessionClaims; source: TokenSource }
  | { ok: false; reason: 'missing' | 'invalid' };

export type OwnerGateResult =
  | { ok: true; user: AuthUser; claims: AuthSessionClaims; source: TokenSource }
  | { ok: false; status: 401; reason: 'unauthenticated' }
  | { ok: false; status: 403; reason: 'not-owner' | 'stale-session'; user: AuthUser };

export interface AuthGateOptions {
  /** SPKI PEM public key from dkz-auth (single-line or with literal \n escapes). */
  jwtKey: string;
  /** Exact origin of this site, e.g. 'https://games.dkz12345.com'. Refuses tokens for other sites. */
  siteOrigin: string;
  /** Expected JWT issuer. Defaults to AUTH_ISSUER. */
  issuer?: string;
  /** Accounts portal base URL for redirects. Defaults to ACCOUNTS_URL. */
  accountsUrl?: string;
  /** Clock skew tolerance in seconds. Defaults to 10. */
  clockToleranceSec?: number;
}

export interface HeadersLike {
  authorization?: string | string[] | undefined;
  cookie?: string | string[] | undefined;
}

export interface AuthGate {
  verify(token: string): AuthSessionClaims | null;
  authenticate(headers: HeadersLike): AuthResult;
  requireOwner(
    headers: HeadersLike,
    options: { ownerUserId: string; site: OwnerSite; bearerOnly?: boolean },
  ): OwnerGateResult;
  accountUrls: {
    signIn(redirectUrl: string): string;
    reauth(redirectUrl: string): string;
    account(redirectUrl?: string): string;
  };
}

function normalizePem(pem: string): string {
  return pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
}

function headerString(val: string | string[] | undefined): string {
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'string') return val[0];
  return '';
}

function parseBearer(headers: HeadersLike): string | null {
  const auth = headerString(headers.authorization).trim();
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

function parseCookie(headers: HeadersLike, name: string): string | null {
  const raw = headerString(headers.cookie);
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      const value = part.slice(idx + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function toAuthUser(claims: AuthSessionClaims): AuthUser {
  return {
    id: claims.sub,
    sessionId: claims.sid,
    username: claims.username,
    name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : null,
    email: typeof claims.email === 'string' && claims.email.trim() ? claims.email.trim() : null,
    image: typeof claims.image === 'string' && claims.image.trim() ? claims.image.trim() : null,
    authTime: claims.auth_time,
  };
}

export function createAuthGate(options: AuthGateOptions): AuthGate {
  const issuer = options.issuer ?? AUTH_ISSUER;
  const accountsUrl = (options.accountsUrl ?? ACCOUNTS_URL).replace(/\/+$/, '');
  const siteOrigin = options.siteOrigin.replace(/\/+$/, '');
  const clockTolerance = options.clockToleranceSec ?? 10;

  let publicKey: KeyObject;
  try {
    publicKey = createPublicKey(normalizePem(options.jwtKey));
  } catch (err) {
    throw new Error(`Invalid jwtKey PEM: ${err instanceof Error ? err.message : String(err)}`);
  }

  function verify(token: string): AuthSessionClaims | null {
    if (typeof token !== 'string' || token.length === 0) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headB64, payloadB64, sigB64] = parts;
    if (!headB64 || !payloadB64 || !sigB64) return null;

    const header = decodeBase64UrlJson(headB64);
    if (!header || header.alg !== 'RS256') return null;

    let sigBuf: Buffer;
    try {
      sigBuf = Buffer.from(sigB64, 'base64url');
    } catch {
      return null;
    }

    const signingInput = Buffer.from(`${headB64}.${payloadB64}`, 'utf8');
    const sigOk = cryptoVerify('RSA-SHA256', signingInput, publicKey, sigBuf);
    if (!sigOk) return null;

    const payload = decodeBase64UrlJson(payloadB64);
    if (!payload) return null;

    const now = Math.floor(Date.now() / 1000);
    if (payload.iss !== issuer) return null;
    if (payload.azp !== siteOrigin) return null;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null;
    if (typeof payload.sid !== 'string' || payload.sid.length === 0) return null;
    if (typeof payload.username !== 'string' || payload.username.length === 0) return null;
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return null;
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf)) return null;
    if (typeof payload.auth_time !== 'number' || !Number.isSafeInteger(payload.auth_time)) return null;

    if (now > payload.exp + clockTolerance) return null;
    if (now < payload.nbf - clockTolerance) return null;

    return payload as AuthSessionClaims;
  }

  function authenticate(headers: HeadersLike): AuthResult {
    const bearer = parseBearer(headers);
    if (bearer) {
      const claims = verify(bearer);
      if (!claims) return { ok: false, reason: 'invalid' };
      return { ok: true, user: toAuthUser(claims), claims, source: 'bearer' };
    }
    const cookie = parseCookie(headers, SESSION_COOKIE);
    if (cookie) {
      const claims = verify(cookie);
      if (!claims) return { ok: false, reason: 'invalid' };
      return { ok: true, user: toAuthUser(claims), claims, source: 'cookie' };
    }
    return { ok: false, reason: 'missing' };
  }

  function requireOwner(
    headers: HeadersLike,
    opts: { ownerUserId: string; site: OwnerSite; bearerOnly?: boolean },
  ): OwnerGateResult {
    const result = authenticate(headers);
    if (!result.ok) return { ok: false, status: 401, reason: 'unauthenticated' };
    if (opts.bearerOnly && result.source !== 'bearer') {
      return { ok: false, status: 401, reason: 'unauthenticated' };
    }
    if (!opts.ownerUserId || result.user.id !== opts.ownerUserId) {
      return { ok: false, status: 403, reason: 'not-owner', user: result.user };
    }
    if (!ownerSessionAcceptable(result.claims, opts.site)) {
      return { ok: false, status: 403, reason: 'stale-session', user: result.user };
    }
    return result;
  }

  return {
    verify,
    authenticate,
    requireOwner,
    accountUrls: {
      signIn: (redirectUrl: string) =>
        `${accountsUrl}/login?redirect_url=${encodeURIComponent(redirectUrl)}`,
      reauth: (redirectUrl: string) =>
        `${accountsUrl}/reauth?redirect_url=${encodeURIComponent(redirectUrl)}`,
      account: (redirectUrl?: string) =>
        redirectUrl
          ? `${accountsUrl}/account?redirect_url=${encodeURIComponent(redirectUrl)}`
          : `${accountsUrl}/account`,
    },
  };
}

export { ownerSessionAcceptable, type OwnerSite } from './owner-policy.js';

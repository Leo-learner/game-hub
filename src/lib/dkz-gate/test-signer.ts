// Test helper: mints dkz-auth RS256 session tokens with a throwaway RSA key,
// so every site can test its auth paths offline without a running auth server.
import { generateKeyPairSync, sign } from 'node:crypto';
import { AUTH_ISSUER, type AuthSessionClaims } from './dkz-gate.js';

export interface TestSigner {
  /** SPKI PEM public key to pass as jwtKey. */
  jwtKey: string;
  /** Mint a signed RS256 token; `null` removes a claim from the payload. */
  token(
    claims?: Partial<Record<keyof AuthSessionClaims, unknown>>,
    header?: Record<string, unknown>,
  ): string;
}

const base64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

export function createTestSigner(defaults: Partial<AuthSessionClaims> = {}): TestSigner {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwtKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();

  return {
    jwtKey,
    token(claims = {}, header = {}) {
      const now = Math.floor(Date.now() / 1000);
      const payload: Record<string, unknown> = {
        iss: AUTH_ISSUER,
        sub: 'usr_test',
        sid: 'sess_test',
        azp: 'https://site.dkz12345.com',
        iat: now,
        nbf: now - 5,
        exp: now + 300,
        auth_time: now,
        username: 'testuser',
        name: 'Test User',
        email: null,
        image: null,
        ...defaults,
        ...claims,
      };
      for (const key of Object.keys(payload)) {
        if (payload[key] === null && key in claims) delete payload[key];
      }
      const head = { alg: 'RS256', typ: 'JWT', kid: 'dkz_test', ...header };
      const signingInput = `${base64url(JSON.stringify(head))}.${base64url(JSON.stringify(payload))}`;
      const signature = sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
      return `${signingInput}.${base64url(signature)}`;
    },
  };
}

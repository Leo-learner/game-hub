// Owner session freshness policy for owner-only dkz12345.com sites.
//
// requireOwner() has already verified the RS256 signature, issuer, expiry,
// azp (this site's origin), and that claims.sub matches OWNER_USER_ID.
// This function checks whether the owner's password authentication is fresh.
import type { AuthSessionClaims } from './dkz-gate.js';

export type OwnerSite = 'nbd' | 'clawdrop' | 'plos' | 'unfortunately';

// Maximum age (in minutes) since the owner last verified their password.
// NBD holds private journal entries (60m); other owner sites allow 12 hours.
export const MAX_AUTH_AGE_MINUTES: Record<OwnerSite, number> = {
  nbd: 60,
  clawdrop: 12 * 60,
  plos: 12 * 60,
  unfortunately: 12 * 60,
};

/**
 * Return true if this owner session is fresh enough for `site`,
 * false to answer 403 "stale-session" (prompting password re-auth at accounts.dkz12345.com).
 *
 * Missing/malformed auth_time or an unknown site fail closed.
 */
export function ownerSessionAcceptable(
  claims: AuthSessionClaims,
  site: OwnerSite,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!Object.hasOwn(MAX_AUTH_AGE_MINUTES, site)) return false;
  const authTime = claims.auth_time;
  if (typeof authTime !== 'number' || !Number.isSafeInteger(authTime) || authTime <= 0) {
    return false;
  }
  const maxAgeSeconds = MAX_AUTH_AGE_MINUTES[site] * 60;
  const ageSeconds = nowSeconds - authTime;
  // Allow up to 60s of clock skew in the future; reject at or past maxAgeSeconds.
  return ageSeconds >= -60 && ageSeconds < maxAgeSeconds;
}

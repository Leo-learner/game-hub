// Self-hosted browser SSO client for dkz12345.com sites.
export const DEFAULT_AUTH_URL = 'https://accounts.dkz12345.com';

export async function bootDkzAuth(options = {}) {
  const authUrl = (options.authUrl || DEFAULT_AUTH_URL).replace(/\/+$/, '');
  let cachedToken = null;
  let expiresAtMs = 0;
  let currentUser = null;
  let inflight = null;

  async function requestSession(force = false) {
    const now = Date.now();
    if (!force && cachedToken && now < expiresAtMs - 30000) return cachedToken;
    if (inflight) return inflight;

    inflight = fetch(`${authUrl}/api/token`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) {
          cachedToken = null;
          expiresAtMs = 0;
          currentUser = null;
          return null;
        }
        const data = await res.json();
        cachedToken = typeof data.token === 'string' ? data.token : null;
        const ttlSec = typeof data.expiresIn === 'number' ? data.expiresIn : 300;
        expiresAtMs = Date.now() + ttlSec * 1000;
        currentUser = data.user || null;
        return cachedToken;
      })
      .catch(() => null)
      .finally(() => {
        inflight = null;
      });

    return inflight;
  }

  function portalUrl(route, returnTo) {
    const target = returnTo || options.redirectTo || globalThis.location.href;
    return `${authUrl}${route}?redirect_url=${encodeURIComponent(target)}`;
  }

  const signIn = (returnTo) => {
    globalThis.location.assign(portalUrl('/login', returnTo));
  };

  const reauth = (returnTo) => {
    globalThis.location.assign(portalUrl('/reauth', returnTo));
  };

  const openAccount = (returnTo) => {
    globalThis.location.assign(portalUrl('/account', returnTo));
  };

  const signOut = async (returnTo) => {
    try {
      await fetch(`${authUrl}/api/logout`, { method: 'POST', credentials: 'include' });
    } catch {
      // ignore
    }
    cachedToken = null;
    expiresAtMs = 0;
    currentUser = null;
    if (returnTo) {
      globalThis.location.assign(returnTo);
    } else {
      globalThis.location.reload();
    }
  };

  const token = await requestSession(true);
  if (!token && options.requireSignIn) signIn();

  return {
    signedIn: Boolean(token && currentUser),
    user: currentUser,
    authUrl,
    getToken: (force = false) => requestSession(force),
    signIn,
    reauth,
    signOut,
    openAccount,
  };
}

import {
  createAuthServer,
  handleAuthProxyRequest,
  NEON_AUTH_SESSION_COOKIE_NAME,
  NEON_AUTH_SESSION_DATA_COOKIE_NAME,
  parseCookieValue,
} from '@neondatabase/auth/server';
import {
  getRequestHeader,
  getRequestUrl,
  setCookie,
} from '@tanstack/react-start/server';

import { env } from '@/env';
import { ownCookies } from '@/lib/auth-core';
import { SignedOutError } from '@/lib/public-error';

// The preview runs inside our editor's iframe, on another site than the editor.
const PREVIEW = import.meta.env.DEV;

export function signInReady() {
  return Boolean(
    env.STARTY_NEON_AUTH_BASE_URL && env.STARTY_NEON_AUTH_COOKIE_SECRET
  );
}

function settings() {
  if (!env.STARTY_NEON_AUTH_BASE_URL || !env.STARTY_NEON_AUTH_COOKIE_SECRET) {
    throw new Error('This app has no sign-in yet: it comes with the database.');
  }
  return {
    baseUrl: env.STARTY_NEON_AUTH_BASE_URL,
    cookieSecret: env.STARTY_NEON_AUTH_COOKIE_SECRET,
    // Lax cookies are dropped in the editor's iframe.
    sameSite: PREVIEW ? ('none' as const) : ('lax' as const),
  };
}

export async function authProxy(request: Request, path: string) {
  return withOwnCookies(
    await handleAuthProxyRequest({ request, path, ...settings() })
  );
}

function withOwnCookies(response: Response): Response {
  const cookies = response.headers.getSetCookie();
  if (!cookies.length) return response;
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  for (const cookie of ownCookies(cookies, PREVIEW))
    headers.append('set-cookie', cookie);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function currentUser({ fresh = false } = {}) {
  const config = settings();
  const cookies = getRequestHeader('cookie') ?? '';
  // Neon's library asks its server even without a session cookie, which every signed-out visitor would wait for.
  if (!parseCookieValue(cookies, NEON_AUTH_SESSION_COOKIE_NAME)) return null;
  const auth = createAuthServer({
    ...config,
    context: () => ({
      getCookies: () => cookies,
      // Kept to this app's own address and Partitioned in the preview, as ownCookies does for the proxy.
      setCookie: (name, value, options) =>
        setCookie(name, value, {
          ...options,
          domain: undefined,
          partitioned: PREVIEW,
        }),
      getHeader: (name) => getRequestHeader(name) ?? null,
      getOrigin: () => getRequestHeader('origin') ?? getRequestUrl().origin,
      getFramework: () => 'tanstack-start',
    }),
  });
  const { data, error } = await auth.getSession(
    fresh ? { query: { disableCookieCache: 'true' } } : undefined
  );
  // A session Neon no longer knows (after Undo or a new database) would keep the browser half signed in.
  if (!error && !data) forgetSession(config.sameSite);
  const user = data?.user ?? null;
  // Some sign-in settings give a session before the emailed code: nobody is signed in until it's entered.
  return user?.emailVerified ? user : null;
}

function forgetSession(sameSite: 'none' | 'lax') {
  // Google's challenge cookie stays: /auth/callback needs it to finish, also right after an Undo.
  for (const name of [
    NEON_AUTH_SESSION_COOKIE_NAME,
    NEON_AUTH_SESSION_DATA_COOKIE_NAME,
  ]) {
    setCookie(name, '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      secure: true,
      sameSite,
      partitioned: PREVIEW,
    });
  }
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) throw new SignedOutError();
  return user;
}

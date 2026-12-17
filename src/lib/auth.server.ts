import {
  createAuthServer,
  handleAuthProxyRequest,
  NEON_AUTH_SESSION_COOKIE_NAME,
  NEON_AUTH_SESSION_DATA_COOKIE_NAME,
  parseCookieValue,
} from '@neondatabase/auth/server';
import {
  getCookie,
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
  const response = withOwnCookies(
    await handleAuthProxyRequest({ request, path, ...settings() })
  );
  if (!response.ok) return response;

  const cookie = (name: string, value: string, age: number) => {
    const headers = new Headers(response.headers);
    const flags = `Path=/; HttpOnly; Secure; ${PREVIEW ? 'SameSite=None; Partitioned' : 'SameSite=Lax'}`;
    headers.append('Set-Cookie', `${name}=${value}; Max-Age=${age}; ${flags}`);
    if (name === 'lumi_last_sign_in')
      headers.append('Set-Cookie', `lumi_google_started=; Max-Age=0; ${flags}`);
    return new Response(response.body, { status: response.status, headers });
  };
  if (path === 'sign-in/social' && request.method === 'POST')
    return cookie('lumi_google_started', String(Date.now()), 600);

  const email = path === 'sign-in/email' || path === 'email-otp/verify-email';
  const googleStarted =
    path === 'get-session' ? Number(getCookie('lumi_google_started')) : 0;
  if (!email && !googleStarted) return response;

  // Remember successful sign-ins, not button clicks or failed requests.
  const data = await response
    .clone()
    .json<{
      user?: { emailVerified?: boolean };
      session?: { createdAt?: string };
    } | null>()
    .catch(() => null);
  if (!data?.user?.emailVerified) return response;
  if (email) return cookie('lumi_last_sign_in', 'email', 60 * 60 * 24 * 180);
  if (Date.parse(data.session?.createdAt ?? '') >= googleStarted - 1000)
    return cookie('lumi_last_sign_in', 'google', 60 * 60 * 24 * 180);
  return response;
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

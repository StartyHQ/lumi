import {
  getCookie,
  getRequestHeader,
  setCookie,
} from '@tanstack/react-start/server';

import { env } from '@/env';
import { currentUser, signInReady } from '@/lib/auth.server';

const VISITOR_COOKIE = 'starty_support_visitor';
const VISITOR_DAYS = 365;
const VISITOR = /^v_[0-9a-f]{32}$/;
const ID = '[0-9a-f-]{36}';
const SIGNATURE_WINDOW_S = 300;
const MAX_CONTEXT_ASK_BYTES = 10_000;

// The chat's routes, and nothing else, reach support.
const ROUTES: Array<[string, RegExp]> = [
  ['POST', /^messages$/],
  ['GET', /^tickets\/current$/],
  ['GET', new RegExp(`^tickets/${ID}/stream$`)],
  ['POST', new RegExp(`^tickets/${ID}/seen$`)],
  ['POST', /^uploads$/],
  ['GET', new RegExp(`^attachments/${ID}$`)],
];
const PASSED_HEADERS = [
  'content-type',
  'content-disposition',
  'cache-control',
  'retry-after',
  'x-content-type-options',
];

export function supportReady() {
  return Boolean(env.STARTY_SUPPORT_URL && env.STARTY_SUPPORT_TOKEN);
}

function failed(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

// The visitor is the server's own cookie: a browser can never speak for someone else's chat.
function visitor() {
  const found = getCookie(VISITOR_COOKIE);
  if (found && VISITOR.test(found)) return found;
  const made = `v_${crypto.randomUUID().replaceAll('-', '')}`;
  setCookie(VISITOR_COOKIE, made, {
    httpOnly: true,
    secure: true,
    sameSite: import.meta.env.DEV ? 'none' : 'lax',
    path: '/',
    maxAge: VISITOR_DAYS * 86_400,
  });
  return made;
}

async function signedIn() {
  if (!signInReady()) return null;
  try {
    return await currentUser();
  } catch {
    return null;
  }
}

async function messageBody(
  request: Request,
  visitorId: string,
  user: Awaited<ReturnType<typeof signedIn>>
) {
  const sent = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!sent || typeof sent !== 'object') return null;
  const message: Record<string, unknown> = {
    visitor: visitorId,
    text: sent.text,
    attachments: Array.isArray(sent.attachments) ? sent.attachments : [],
    page: typeof sent.page === 'string' ? sent.page : undefined,
    language: typeof sent.language === 'string' ? sent.language : undefined,
  };
  // Who is signed in comes from the session only, never from the browser.
  if (user) message.user = { id: user.id, name: user.name, email: user.email };
  else if (sent.contact && typeof sent.contact === 'object')
    message.contact = sent.contact;
  return JSON.stringify(message);
}

export async function supportRelay(request: Request, path: string) {
  if (!supportReady())
    return failed(503, 'SUPPORT_OFF', 'Support is not set up yet.');
  if (
    !ROUTES.some(
      ([method, route]) => method === request.method && route.test(path)
    )
  ) {
    return failed(404, 'NOT_FOUND', 'No such support route.');
  }
  const visitorId = visitor();
  const user = await signedIn();
  const url = new URL(`${env.STARTY_SUPPORT_URL!.replace(/\/+$/, '')}/${path}`);
  url.searchParams.set('visitor', visitorId);
  if (user) url.searchParams.set('user', user.id);

  const headers = new Headers({
    Authorization: `Bearer ${env.STARTY_SUPPORT_TOKEN}`,
  });
  const ip = getRequestHeader('cf-connecting-ip');
  // Starty's own header: the pass-through only sees this server's address.
  if (ip) headers.set('X-Starty-Customer-IP', ip);

  let body: BodyInit | undefined;
  if (path === 'messages') {
    const message = await messageBody(request, visitorId, user);
    if (!message)
      return failed(400, 'BAD_REQUEST', 'Send the message as JSON.');
    body = message;
    headers.set('Content-Type', 'application/json');
  } else if (path === 'uploads') {
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File))
      return failed(400, 'BAD_REQUEST', 'Send one file as "file".');
    const out = new FormData();
    out.set('file', file);
    out.set('visitor', visitorId);
    body = out;
  } else if (request.method === 'POST') {
    body = await request.text();
    headers.set('Content-Type', 'application/json');
  }

  const upstream = await fetch(url, {
    method: request.method,
    headers,
    body,
    signal: request.signal,
  });
  const passed = new Headers();
  for (const name of PASSED_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) passed.set(name, value);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: passed,
  });
}

export type SupportAsk = {
  user_id: string;
  kind: 'profile' | 'records' | 'record';
  record_kind?: string | null;
  id?: string | null;
  limit?: number;
};

function hex(bytes: ArrayBuffer) {
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Support signs every context call with this site's secret: anything else is refused.
export async function verifiedSupportAsk(
  request: Request
): Promise<SupportAsk | Response> {
  if (!env.STARTY_SUPPORT_SECRET)
    return failed(503, 'SUPPORT_OFF', 'Support is not set up yet.');
  const header = request.headers.get('x-starty-signature') ?? '';
  const parts = Object.fromEntries(
    header.split(',').map((part) => part.split('=', 2))
  );
  const at = Number(parts.t);
  const raw = await request.text();
  if (!parts.v1 || !Number.isFinite(at) || raw.length > MAX_CONTEXT_ASK_BYTES) {
    return failed(401, 'UNAUTHORIZED', 'Not signed by support.');
  }
  if (Math.abs(Date.now() / 1000 - at) > SIGNATURE_WINDOW_S) {
    return failed(401, 'UNAUTHORIZED', 'Not signed by support.');
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.STARTY_SUPPORT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expected = hex(
    await crypto.subtle.sign('HMAC', key, encoder.encode(`${at}.${raw}`))
  );
  if (!same(expected, String(parts.v1)))
    return failed(401, 'UNAUTHORIZED', 'Not signed by support.');
  const ask = JSON.parse(raw) as SupportAsk;
  if (!ask.user_id || !['profile', 'records', 'record'].includes(ask.kind)) {
    return failed(400, 'BAD_REQUEST', 'Unknown context request.');
  }
  return ask;
}

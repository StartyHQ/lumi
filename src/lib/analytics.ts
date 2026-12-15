import type {
  BrowserSignInEvent,
  EventFrom,
  Props,
  PropsOf,
} from '@/lib/analytics-events';
import {
  CHOICE_COOKIE,
  CHOICE_DAYS,
  choiceIn,
  counted,
  type Choice,
} from '@/lib/privacy';
import { uuidv7, uuidv7Time } from '@/lib/uuidv7';

// Ad blockers block paths with "analytics" in them.
const ENDPOINT = '/api/a';
const STORE = 'app-analytics';
const MAX_BATCH = 100;
const MAX_QUEUE = 1000;
const FLUSH_MS = 2000;
const MAX_RETRIES = 5;
const SESSION_IDLE_MS = 30 * 60_000;
// The analytics service refuses a session id over a day older than its event.
const SESSION_MAX_MS = 23 * 3_600_000;
// What a browser lets a page send while it closes.
const BEACON_BYTES = 60_000;

interface Event {
  event: string;
  distinct_id: string;
  uuid: string;
  timestamp: string;
  properties: Props;
}

interface Saved {
  anon: string;
  user?: string;
  session?: { id: string; last: number };
}

let queue: Event[] = [];
let off = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let draining: Promise<void> | undefined;
let started = false;
// Until startAnalytics says otherwise: apps made before the privacy choice never ask.
let askFirst = false;
const choiceListeners = new Set<() => void>();
// For this page when the browser refuses the cookie (a preview in Safari).
let chosen: Choice | null = null;

export function track<Name extends EventFrom<'browser'>>(
  event: Name,
  props?: PropsOf<Name>
) {
  // Lists (server events' items) are dropped by /api/a: a browser event keeps only plain values.
  enqueue(event, (props ?? {}) as Props);
}

export function trackSignIn(event: BrowserSignInEvent) {
  enqueue(event, {});
}

export function pageview() {
  enqueue('$pageview', {});
}

// Ties this browser's earlier visits to the person who just signed in.
export function identify(userId: string) {
  safely(() => {
    if (!allowed()) return;
    const saved = load();
    if (saved.user === userId) return;
    enqueue('$identify', { $anon_distinct_id: saved.anon }, userId);
    save({ ...saved, user: userId });
  });
}

export function visitorId() {
  try {
    if (!allowed()) return null;
    const saved = load();
    return saved.user ?? saved.anon;
  } catch {
    return null;
  }
}

// The page a sign-up happens on, for the server that counts it (syncContact).
export function pageContext() {
  return safely(() => (allowed() ? page(load(), Date.now()) : undefined));
}

export function forget() {
  safely(() => {
    if (allowed()) save({ anon: uuidv7() });
  });
}

// The visitor's own answer, kept in a cookie so the server counts its events the same way.
export function choice(): Choice | null {
  return safely(() => choiceIn(document.cookie)) ?? chosen;
}

export function onChoice(listener: () => void) {
  choiceListeners.add(listener);
  return () => {
    choiceListeners.delete(listener);
  };
}

export function choose(answer: Choice) {
  safely(() => {
    chosen = answer;
    // The preview runs inside Starty's page, where only a SameSite=None cookie is kept.
    const site = import.meta.env.DEV
      ? 'None; Secure'
      : `Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
    document.cookie = `${CHOICE_COOKIE}=${answer}; Path=/; Max-Age=${CHOICE_DAYS * 86_400}; SameSite=${site}`;
    choiceListeners.forEach((listener) => listener());
    if (answer === 'no') {
      queue = [];
      localStorage.removeItem(STORE);
    } else if (started) pageview();
  });
}

// Waits at most `maxMs`: signing out must not hang on a slow analytics service.
export async function flush(maxMs = 800) {
  await Promise.race([drain(), sleep(maxMs)]);
}

export function startAnalytics(options: { askFirst?: boolean } = {}) {
  askFirst = options.askFirst ?? false;
  safely(() => {
    if (started) return;
    started = true;
    addEventListener('pagehide', sendOnExit);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') sendOnExit();
    });
  });
}

function enqueue(event: string, properties: Props, distinctId?: string) {
  safely(() => {
    if (off || typeof window === 'undefined' || navigator.webdriver) return;
    if (!allowed()) return;
    const now = Date.now();
    const saved = load();
    queue.push({
      event,
      distinct_id: distinctId ?? saved.user ?? saved.anon,
      uuid: uuidv7(now),
      timestamp: new Date(now).toISOString(),
      properties: { ...page(saved, now), ...properties },
    });
    queue.splice(0, queue.length - MAX_QUEUE);
    if (queue.length >= MAX_BATCH) void drain();
    else timer ??= setTimeout(() => void drain(), FLUSH_MS);
  });
}

function allowed() {
  return counted(choiceIn(document.cookie) ?? chosen, askFirst);
}

function drain(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  draining ??= send()
    .catch((error: unknown) => console.warn('[analytics]', error))
    .finally(() => (draining = undefined));
  return draining;
}

async function send() {
  while (queue.length > 0 && !off) {
    const batch = queue.splice(0, MAX_BATCH);
    for (let attempt = 0; ; attempt++) {
      const answer = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body(batch),
      }).catch(() => null);
      const status = answer?.status ?? 0;
      // The app has no analytics: stop for this page.
      if (status === 204) {
        off = true;
        queue = [];
        return;
      }
      if (answer?.ok) break;
      if (status !== 0 && status !== 429 && status < 500) break;
      if (attempt >= MAX_RETRIES) {
        queue.unshift(...batch);
        queue.splice(0, queue.length - MAX_QUEUE);
        return;
      }
      await sleep(
        retryAfter(answer) ??
          Math.min(1000 * 2 ** attempt, 30_000) * (0.8 + Math.random() * 0.4)
      );
    }
  }
}

function sendOnExit() {
  safely(() => {
    while (queue.length > 0 && !off) {
      let size = 0;
      const batch: Event[] = [];
      while (queue.length > 0) {
        size += JSON.stringify(queue[0]).length;
        if (batch.length > 0 && size > BEACON_BYTES) break;
        batch.push(queue.shift()!);
      }
      // Refused (too much in flight): kept, in case the page comes back.
      if (!navigator.sendBeacon(ENDPOINT, body(batch))) {
        queue.unshift(...batch);
        return;
      }
    }
  });
}

// Stamped at each attempt: the analytics service corrects this browser's clock with it.
function body(batch: Event[]) {
  return JSON.stringify({ sent_at: new Date().toISOString(), batch });
}

function page(saved: Saved, now: number): Props {
  return {
    $session_id: session(saved, now),
    $current_url: cleanUrl(location.href),
    $pathname: location.pathname,
    $referrer: cleanUrl(document.referrer) || '$direct',
    $screen_width: screen.width,
  };
}

function session(saved: Saved, now: number) {
  const current = saved.session;
  const keep =
    current &&
    now - current.last <= SESSION_IDLE_MS &&
    now >= uuidv7Time(current.id) &&
    now - uuidv7Time(current.id) <= SESSION_MAX_MS;
  const id = keep ? current.id : uuidv7(now);
  save({ ...saved, session: { id, last: now } });
  return id;
}

function load(): Saved {
  try {
    const saved = JSON.parse(
      localStorage.getItem(STORE) ?? 'null'
    ) as Saved | null;
    if (saved?.anon) return saved;
  } catch {
    // Unreadable or blocked storage: start again with a new visitor id.
  }
  const fresh = { anon: uuidv7() };
  save(fresh);
  return fresh;
}

function save(saved: Saved) {
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Private browsing: ids live for this page only.
  }
}

// Origin, path and utm_* only: other query values can hold tokens or emails.
function cleanUrl(raw: string) {
  try {
    const url = new URL(raw);
    const kept = new URLSearchParams();
    url.searchParams.forEach((value, key) => {
      if (key.startsWith('utm_')) kept.append(key, value);
    });
    const query = kept.toString();
    return url.origin + url.pathname + (query ? `?${query}` : '');
  } catch {
    return '';
  }
}

function retryAfter(answer: Response | null) {
  const seconds = Number(answer?.headers.get('Retry-After'));
  return seconds > 0 ? Math.min(seconds, 60) * 1000 : null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safely<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch (error) {
    console.warn('[analytics]', error);
    return undefined;
  }
}

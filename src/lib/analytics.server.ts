import { getRequestHeader } from '@tanstack/react-start/server';

import { env } from '@/env';
import {
  appEvents,
  BROWSER_SIGN_IN_EVENTS,
  type AppEvent,
  type EventFrom,
  type Props,
  type PropsOf,
  type ServerProps,
} from '@/lib/analytics-events';
import { kept, pageProps, sentAt, stamped } from '@/lib/analytics-props';
import { currentUser, signInReady } from '@/lib/auth.server';
import { countedHere } from '@/lib/privacy.server';
import { firstName, withinMs } from '@/lib/contacts-core';
import { upsertContact } from '@/lib/contacts.server';
import { uuidv7 } from '@/lib/uuidv7';

const MAX_BODY_BYTES = 1_000_000;
const MAX_EVENTS = 100;
const MAX_ID_LENGTH = 200;
const SEND_MS = 10_000;
// Alongside the count, so a sale waits for the slower of the two, never both.
const PURCHASE_MS = 5_000;
// An ingest's refusal is small JSON; anything bigger isn't read.
const MAX_REFUSAL_BYTES = 4_096;
// A dead key refuses every event: said at most once a minute per answer, per isolate.
const REFUSED_EVERY_MS = 60_000;

// A browser never sends server events (sign-ups, purchases).
const BROWSER_EVENTS = new Set<string>([
  '$pageview',
  '$identify',
  ...BROWSER_SIGN_IN_EVENTS,
  ...Object.entries(appEvents as Record<string, AppEvent>)
    .filter(([, info]) => info.from === 'browser')
    .map(([name]) => name),
]);
// Only an anonymous (UUIDv7) id is merged, never another signed-in person.
const VISITOR_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface Event {
  event: string;
  distinct_id: string;
  uuid: string;
  timestamp: string;
  properties: ServerProps;
  $set?: Props;
}

interface Visitor {
  ip?: string;
  agent?: string;
}

type User = Awaited<ReturnType<typeof currentUser>>;

// Who signed up, for their sign-up's $identify: the confirmed account's own address and name.
export interface SignedUp {
  email?: string | null;
  name?: string | null;
}

export function analyticsReady() {
  return Boolean(env.STARTY_ANALYTICS_INGEST_URL && env.STARTY_ANALYTICS_KEY);
}

let saidMissing = false;
const saidRefused = new Map<string, number>();

// The published app always has its key: without one it counts nothing, so its log says so, once
// per isolate. A local run has none on purpose and stays quiet. Never the values, only the names.
function ready() {
  if (analyticsReady()) return true;
  if (!import.meta.env.DEV && !saidMissing) {
    saidMissing = true;
    const missing = [
      env.STARTY_ANALYTICS_INGEST_URL ? null : 'STARTY_ANALYTICS_INGEST_URL',
      env.STARTY_ANALYTICS_KEY ? null : 'STARTY_ANALYTICS_KEY',
    ].filter(Boolean);
    console.error('[analytics] counting nothing: not set', missing.join(', '));
  }
  return false;
}

// POST /api/a: the browser's events, checked, then sent with the app's key.
export async function relay(request: Request) {
  // 204 tells the browser this app has no analytics, so it stops sending.
  if (!ready()) return new Response(null, { status: 204 });
  if (!countedHere(request)) return new Response(null, { status: 200 });
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  const sent = parse(body);
  if (!sent) return new Response(null, { status: 400 });
  const visitor = visitorOf((name) => request.headers.get(name) ?? undefined);
  let user: Promise<User> | undefined;
  const signedIn = () =>
    (user ??= signInReady()
      ? currentUser().catch(() => null)
      : Promise.resolve(null));
  const events: Event[] = [];
  for (const raw of sent.batch) {
    const event = checked(raw, visitor);
    if (event?.event === '$identify' && !(await isSignedIn(event, signedIn)))
      continue;
    if (event) events.push(event);
  }
  if (events.length === 0) return new Response(null, { status: 200 });
  // The browser's send time, so the analytics service can correct the browser's clock.
  const answer = await send(events, sent.sentAt);
  const retry = answer.headers.get('Retry-After');
  return new Response(null, {
    status: answer.status,
    headers: retry ? { 'Retry-After': retry } : {},
  });
}

// Never throws: a lost event must not fail a sale. A purchase event of the signed-in buyer
// also records the purchase on their contact, even when the app has no analytics.
export async function trackServer<Name extends EventFrom<'server'>>(
  who: string,
  event: Name,
  props?: PropsOf<Name>,
  { fromVisitor = true }: { fromVisitor?: boolean } = {}
) {
  const purchase = withinMs(
    recordPurchase(who, event, props ?? {}, fromVisitor),
    PURCHASE_MS
  );
  const counted = ready()
    ? countServerEvent(who, event, props ?? {}, fromVisitor)
    : Promise.resolve();
  await Promise.allSettled([purchase, counted]);
}

// A confirmed sign-up (syncContact), with its page: no ad blocker drops it, emails start from it.
// Its $identify carries who they are, so someone the app's Users meet only through analytics has
// their address and name too.
export async function trackSignUp(
  userId: string,
  page: unknown,
  person: SignedUp = {}
) {
  if (ready())
    await countServerEvent(userId, 'signed_up', pageProps(page), true, {
      identify: personProps(person),
    });
}

async function countServerEvent(
  who: string,
  event: string,
  props: Record<string, unknown>,
  fromVisitor: boolean,
  { identify }: { identify?: Props } = {}
) {
  try {
    if (!who || who.length > MAX_ID_LENGTH)
      throw new Error('no one to count it for');
    // A visitor who said no, or wasn't asked yet where they must be, isn't counted.
    if (fromVisitor && !countedHere()) return;
    const now = Date.now();
    const visitor = fromVisitor ? visitorOf(getRequestHeader) : {};
    const counted: Event = {
      event,
      distinct_id: who,
      uuid: uuidv7(now),
      timestamp: new Date(now).toISOString(),
      properties: stamped(
        withVisitor(kept(props, { items: true }), visitor),
        'server'
      ),
    };
    // First, in the same batch: emails kept to signed-in people (the default) check it on arrival.
    const identified: Event | null = identify
      ? {
          ...counted,
          event: '$identify',
          uuid: uuidv7(now),
          ...(Object.keys(identify).length > 0 && { $set: identify }),
        }
      : null;
    // A refusal is logged by send, with its status.
    await send(identified ? [identified, counted] : [counted]);
  } catch (error) {
    console.warn('[analytics] not counted', event, errorName(error));
  }
}

// Only what the account has: an empty address or name is left out, never sent as "".
function personProps({ email, name }: SignedUp): Props {
  const props: Props = {};
  if (typeof email === 'string' && email.trim()) props.email = email.trim();
  if (typeof name === 'string' && name.trim()) props.name = name.trim();
  return props;
}

// Never throws. Guests and webhooks have no session here: the payments kit records the orders
// Stripe confirms.
async function recordPurchase(
  who: string,
  event: string,
  props: Record<string, unknown>,
  fromVisitor: boolean
): Promise<void> {
  try {
    const info = (appEvents as Record<string, AppEvent>)[event];
    if (info?.purchase !== true || !fromVisitor || !signInReady()) return;
    const order = props.order_id;
    if (typeof order !== 'string' && typeof order !== 'number') return;
    const ref = String(order);
    if (ref.length === 0 || ref.length > MAX_ID_LENGTH) return;
    const user = await currentUser().catch(() => null);
    // Checked here too: apps made before 2026-11-06 return people who never entered their code.
    if (!user || user.id !== who || user.emailVerified !== true) return;
    await upsertContact(
      {
        external_id: user.id,
        address: user.email,
        first_name: firstName(user.name),
        source: 'purchase',
        purchase: { ref, at: new Date().toISOString() },
      },
      { retry: false }
    );
  } catch (error) {
    console.warn('[analytics] purchase not recorded', event, errorName(error));
  }
}

// Browsers from before the send time was added send only the batch: the server's time, then.
function parse(body: string): { batch: unknown[]; sentAt: string } | null {
  try {
    const { batch, sent_at: sent } = JSON.parse(body) as {
      batch?: unknown;
      sent_at?: unknown;
    };
    return Array.isArray(batch) &&
      batch.length > 0 &&
      batch.length <= MAX_EVENTS
      ? { batch, sentAt: sentAt(sent, Date.now()) }
      : null;
  } catch {
    return null;
  }
}

function checked(raw: unknown, visitor: Visitor): Event | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { event, distinct_id, uuid, timestamp, properties } = raw as Record<
    string,
    unknown
  >;
  if (
    typeof event !== 'string' ||
    !BROWSER_EVENTS.has(event) ||
    typeof distinct_id !== 'string' ||
    distinct_id.length === 0 ||
    distinct_id.length > MAX_ID_LENGTH ||
    typeof uuid !== 'string' ||
    typeof timestamp !== 'string'
  ) {
    return null;
  }
  const props =
    typeof properties === 'object' && properties !== null ? properties : {};
  return {
    event,
    distinct_id,
    uuid,
    timestamp,
    properties: stamped(
      withVisitor(
        kept(props as Record<string, unknown>, { items: false }),
        visitor
      ),
      'browser'
    ),
  };
}

// Who someone is comes from the session, never from the browser.
async function isSignedIn(event: Event, signedIn: () => Promise<User>) {
  const user = await signedIn();
  const merged = event.properties.$anon_distinct_id;
  if (!user || user.id !== event.distinct_id) return false;
  if (typeof merged !== 'string' || !VISITOR_ID.test(merged)) return false;
  event.$set = { email: user.email, name: user.name };
  return true;
}

function visitorOf(header: (name: string) => string | undefined): Visitor {
  return { ip: header('cf-connecting-ip'), agent: header('user-agent') };
}

// The secret key makes the analytics service trust these.
function withVisitor(props: ServerProps, visitor: Visitor): ServerProps {
  return {
    ...props,
    ...(visitor.ip && { $ip: visitor.ip }),
    ...(visitor.agent && { $raw_user_agent: visitor.agent }),
  };
}

async function send(events: Event[], sentTime = new Date().toISOString()) {
  let answer: Response;
  try {
    answer = await fetch(
      new URL('/v1/batch', env.STARTY_ANALYTICS_INGEST_URL),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.STARTY_ANALYTICS_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sent_at: sentTime, batch: events }),
        signal: AbortSignal.timeout(SEND_MS),
      }
    );
  } catch (error) {
    sayRefused('unreachable', errorName(error));
    return new Response(null, { status: 502 });
  }
  if (!answer.ok) sayRefused(String(answer.status), await refusalCode(answer));
  return answer;
}

// A key revoked or a project gone shows in the app's log: the status and analytics' own code,
// never the key, the address or the body.
function sayRefused(status: string, code: string | null) {
  const said = `${status} ${code ?? ''}`;
  const now = Date.now();
  if (now - (saidRefused.get(said) ?? -Infinity) < REFUSED_EVERY_MS) return;
  saidRefused.set(said, now);
  if (code) console.warn('[analytics] ingest refused', status, code);
  else console.warn('[analytics] ingest refused', status);
}

// Analytics answers {"code": 1201, "error": "…"}: only a short code is kept.
async function refusalCode(answer: Response): Promise<string | null> {
  try {
    const size = Number(answer.headers.get('Content-Length') ?? '0');
    if (!(size <= MAX_REFUSAL_BYTES)) return null;
    const text = await answer.text();
    if (text.length > MAX_REFUSAL_BYTES) return null;
    const { code } = JSON.parse(text) as { code?: unknown };
    if (typeof code === 'number' && Number.isInteger(code)) return String(code);
    return typeof code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(code)
      ? code
      : null;
  } catch {
    return null;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'error';
}

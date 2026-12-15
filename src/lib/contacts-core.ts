// The app's marketing contacts, without the app: the client of the project's contacts API, the
// signed sync route Starty calls, and the identity rules. Pure on purpose (no runtime imports,
// Web APIs only) so it is tested on its own; contacts.server.ts binds it to env, fetch and the
// database. Nothing here logs an address, a name, a token or a body.

export const HELPER_VERSION = 1;
export const MAX_CONTACTS = 100;
export const CALL_MS = 5_000; // per attempt
export const OFF_MS = 600_000; // lists off: ask again after 10 minutes
export const SETTINGS_MS = 60_000;
export const RETRY_DEFAULT_MS = 1_000; // when Retry-After is absent
export const RETRY_MAX_MS = 2_000;
export const SYNC_WINDOW_S = 300;
export const SYNC_BODY_BYTES = 16_384;
export const SYNC_LABEL = 'starty/contacts-sync/v1';
export const IMPORT_LIMIT = 'EMAIL_CONTACT_IMPORT_LIMIT';
export const CONTACTS_PATH = '/v1/email/contacts';
export const UNSUBSCRIBE_PATH = '/v1/email/contacts/unsubscribe';
export const ERASE_PATH = '/v1/email/contacts/erase';
export const MARKETING_PATH = '/v1/email/marketing';
export const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const MAX_TIMEZONE = 64;
// A browser's anonymous id (uuidv7.ts), as the analytics relay checks before a merge. A guest
// can't claim any other id: an account's id is its contact's too, and would re-address it.
export const VISITOR_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// A sign-up's marketing choice, kept in its tab across Google's redirect (marketing-choice.ts).
export const KEPT_CHOICE_KEY = 'starty:sign-up-marketing';
export const KEPT_CHOICE_MS = 1_800_000;
export const KEPT_CHOICE_SKEW_MS = 60_000; // a clock set back since it was kept

export type ContactSource =
  'signup' | 'signin' | 'checkout' | 'form' | 'purchase' | 'backfill';
// The shape of MarketingChoice (marketing-choice.ts), which this module can't import.
export type KeptChoice = { optedIn: boolean; textVersion: string | null };
export type ContactConsent = {
  status: 'opted_in' | 'none';
  at: string;
  evidence: { ip?: string; text_version: string };
};
export type ContactInput = {
  external_id: string;
  address: string;
  first_name?: string;
  locale?: string;
  timezone?: string;
  source: ContactSource;
  consent?: ContactConsent;
  purchase?: { ref: string; at: string };
};
export type ContactStatus =
  'none' | 'pending' | 'eligible' | 'unsubscribed' | 'suppressed';
export type ContactOutcome =
  | { ok: true; status: string }
  | { ok: false; reason: 'off' | 'preview' | 'unavailable' | 'refused' };
export type ContactResult = {
  external_id: string;
  result?: 'created' | 'updated' | 'unchanged';
  contact_status?: ContactStatus;
  confirmation?: string; // sent | not_needed | already_pending | deferred_cap | deferred
  error?: { code: string };
};
export type PutAnswer =
  | { ok: true; results: ContactResult[] }
  | {
      ok: false;
      reason: 'off' | 'preview' | 'unavailable' | 'refused';
      code: string | null;
    };
export type MarketingSettings = {
  consent_text: string;
  consent_text_version: string;
  consent_mode: string;
};
export interface CallOptions {
  retry?: boolean;
  cache?: boolean;
} // both default true
export interface ContactsConfig {
  url?: string;
  token?: string;
}
export interface ContactsDeps {
  config(): ContactsConfig;
  fetch: typeof fetch;
  now(): number; // ms
  sleep(ms: number): Promise<void>;
  warn(message: string, ...details: (string | number | null)[]): void;
  callMs?: number; // per-attempt timeout; default CALL_MS
}
export interface ContactsClient {
  put(inputs: ContactInput[], options?: CallOptions): Promise<PutAnswer>;
  upsertContact(
    input: ContactInput,
    options?: CallOptions
  ): Promise<ContactOutcome>;
  upsertContacts(
    inputs: ContactInput[],
    options?: CallOptions
  ): Promise<ContactOutcome[]>;
  marketingSettings(): Promise<MarketingSettings | null>;
  unsubscribeContact(externalId: string): Promise<boolean>;
  eraseContacts(externalIds: string[]): Promise<number | null>;
  clearOff(): void;
}

type Reason = 'off' | 'preview' | 'unavailable' | 'refused';
type Reply =
  | { ok: true; status: number; body: unknown }
  | { ok: false; reason: Reason; code: string | null };
type Call = {
  method: 'GET' | 'PUT' | 'POST';
  path: string;
  body?: unknown;
  retry: boolean;
  cache: boolean;
  // The marketing settings are readable with the preview token, so the box shows in previews.
  previewAllowed?: boolean;
  // An unsubscribe or an erasure is sent even while lists are off: Hephaestus takes them whatever
  // the lists' status (its docs/project-email-marketing.md §3.5), and one dropped here is never
  // retried.
  ignoreOff?: boolean;
};
// One attempt: its reply, and for a failure what to log and how long to wait before the retry.
type Attempt = {
  reply: Reply;
  retryable: boolean;
  waitMs: number;
  seen: string | number; // the HTTP status, or the error's name when nothing answered
};

// Same rule as TEXT_VERSION in marketing-choice.ts (this module imports nothing).
const TEXT_VERSION = /^v[1-9][0-9]{0,8}$/;
const MAX_EXTERNAL_ID_BYTES = 200;
const MAX_ADDRESS = 254;
const MAX_FIRST_NAME = 100;
const LISTS_DISABLED = 'EMAIL_LISTS_DISABLED';
const PREVIEW_ENVIRONMENT = 'EMAIL_PREVIEW_ENVIRONMENT';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

// One per isolate: "off" (lists disabled, for OFF_MS) and "preview" (the preview token, for the
// process) are remembered so a sign-in doesn't wait on a call that can only be refused.
export function contactsClient(deps: ContactsDeps): ContactsClient {
  let offUntil = 0;
  let preview = false;
  let settings: { value: MarketingSettings | null; until: number } | null =
    null;
  const callMs = deps.callMs ?? CALL_MS;

  async function attempt(
    url: string,
    token: string,
    call: Call
  ): Promise<Attempt> {
    let response: Response;
    let body: unknown;
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (call.body !== undefined) headers['Content-Type'] = 'application/json';
      response = await deps.fetch(new URL(call.path, url), {
        method: call.method,
        headers,
        body: call.body === undefined ? undefined : JSON.stringify(call.body),
        signal: AbortSignal.timeout(callMs),
      });
      body = parsed(await response.text());
    } catch (error) {
      // A timeout, a network error, or a body cut off.
      return {
        reply: { ok: false, reason: 'unavailable', code: null },
        retryable: true,
        waitMs: RETRY_DEFAULT_MS,
        seen: errorName(error),
      };
    }
    const status = response.status;
    const failed = (
      reason: Reason,
      code: string | null,
      retryable = false
    ) => ({
      reply: { ok: false as const, reason, code },
      retryable,
      waitMs: retryAfterMs(response.headers.get('Retry-After')),
      seen: status,
    });
    if (status >= 200 && status < 300) {
      offUntil = 0;
      return {
        reply: { ok: true, status, body },
        retryable: false,
        waitMs: 0,
        seen: status,
      };
    }
    const code = errorCode(body);
    if (status === 403 && code === LISTS_DISABLED) {
      offUntil = deps.now() + OFF_MS;
      return failed('off', code);
    }
    if (status === 403 && code === PREVIEW_ENVIRONMENT) {
      if (!preview) deps.warn('contacts are saved only by the published site');
      preview = true;
      return failed('preview', code);
    }
    if (status === 429 || status >= 500) {
      return failed('unavailable', code, true);
    }
    return failed('refused', code);
  }

  async function send(call: Call): Promise<Reply> {
    const { url, token } = deps.config();
    if (!url || !token) return { ok: false, reason: 'off', code: null };
    if (call.cache) {
      if (!call.ignoreOff && deps.now() < offUntil) {
        return { ok: false, reason: 'off', code: null };
      }
      if (preview && !call.previewAllowed) {
        return { ok: false, reason: 'preview', code: null };
      }
    }
    try {
      let last = await attempt(url, token, call);
      if (last.retryable && call.retry) {
        await deps.sleep(last.waitMs);
        last = await attempt(url, token, call);
      }
      const { reply } = last;
      if (
        !reply.ok &&
        (reply.reason === 'unavailable' || reply.reason === 'refused')
      ) {
        deps.warn(
          `not done (${reply.reason})`,
          call.path,
          last.seen,
          reply.code
        );
      }
      return reply;
    } catch (error) {
      // A bad URL, or a sleep that failed: the helper never throws into the app.
      deps.warn('not done (unavailable)', call.path, errorName(error), null);
      return { ok: false, reason: 'unavailable', code: null };
    }
  }

  async function put(
    inputs: ContactInput[],
    options: CallOptions = {}
  ): Promise<PutAnswer> {
    if (inputs.length > MAX_CONTACTS) {
      deps.warn('too many contacts in one call', inputs.length, MAX_CONTACTS);
      return { ok: false, reason: 'refused', code: null };
    }
    // Each id once, the last input winning: Hephaestus answers one result per contact, matched
    // by id.
    const byId = new Map<string, ContactInput>();
    let dropped = 0;
    for (const input of inputs) {
      if (usableInput(input)) byId.set(input.external_id, input);
      else dropped++;
    }
    if (dropped > 0) {
      deps.warn('contacts without a usable id or address left out', dropped);
    }
    if (byId.size === 0) return { ok: true, results: [] };
    const reply = await send({
      method: 'PUT',
      path: CONTACTS_PATH,
      body: { contacts: [...byId.values()].map(wireContact) },
      retry: options.retry !== false,
      cache: options.cache !== false,
    });
    if (!reply.ok) return reply;
    const results = resultsOf(reply.body);
    if (!results) {
      deps.warn(
        'not done (unreadable answer)',
        CONTACTS_PATH,
        reply.status,
        null
      );
      return { ok: false, reason: 'unavailable', code: null };
    }
    return { ok: true, results };
  }

  async function upsertContacts(
    inputs: ContactInput[],
    options: CallOptions = {}
  ): Promise<ContactOutcome[]> {
    if (inputs.length === 0) return [];
    const answer = await put(inputs, options);
    const byId = new Map<string, ContactResult>();
    if (answer.ok) {
      for (const result of answer.results) {
        if (!byId.has(result.external_id)) byId.set(result.external_id, result);
      }
    }
    return inputs.map((input): ContactOutcome => {
      if (!usableInput(input)) return { ok: false, reason: 'refused' };
      if (!answer.ok) return { ok: false, reason: answer.reason };
      const result = byId.get(input.external_id);
      return result?.contact_status && !result.error
        ? { ok: true, status: result.contact_status }
        : { ok: false, reason: 'refused' };
    });
  }

  async function upsertContact(
    input: ContactInput,
    options: CallOptions = {}
  ): Promise<ContactOutcome> {
    const [outcome] = await upsertContacts([input], options);
    return outcome ?? { ok: false, reason: 'refused' };
  }

  async function marketingSettings(): Promise<MarketingSettings | null> {
    if (settings && deps.now() < settings.until) return settings.value;
    // On a page's way: no retry; an error is not remembered, so the next look asks again.
    const reply = await send({
      method: 'GET',
      path: MARKETING_PATH,
      retry: false,
      cache: true,
      previewAllowed: true,
    });
    if (!reply.ok) return null;
    const value = settingsOf(reply.body);
    settings = { value, until: deps.now() + SETTINGS_MS };
    return value;
  }

  async function unsubscribeContact(externalId: string): Promise<boolean> {
    if (!validExternalId(externalId)) return false;
    const reply = await send({
      method: 'POST',
      path: UNSUBSCRIBE_PATH,
      body: { external_id: externalId },
      retry: true,
      cache: true,
      ignoreOff: true,
    });
    return reply.ok && reply.status === 200;
  }

  async function eraseContacts(externalIds: string[]): Promise<number | null> {
    if (
      externalIds.length === 0 ||
      externalIds.length > MAX_CONTACTS ||
      !externalIds.every(validExternalId)
    ) {
      return null;
    }
    const reply = await send({
      method: 'POST',
      path: ERASE_PATH,
      body: { external_ids: externalIds },
      retry: true,
      cache: true,
      ignoreOff: true,
    });
    if (!reply.ok || reply.status !== 200 || !isRecord(reply.body)) return null;
    const erased = reply.body.erased;
    return typeof erased === 'number' && Number.isInteger(erased)
      ? erased
      : null;
  }

  return {
    put,
    upsertContact,
    upsertContacts,
    marketingSettings,
    unsubscribeContact,
    eraseContacts,
    clearOff: () => {
      offUntil = 0;
    },
  };
}

export function firstName(name: string | null | undefined): string | undefined {
  const word = name?.trim().split(/\s+/)[0];
  if (!word) return undefined;
  return Array.from(word).slice(0, MAX_FIRST_NAME).join('');
}

// Starty signs every sync call with a key derived from the site token (the same token the
// published app holds as STARTY_EMAIL_TOKEN).
export async function syncSignature(
  token: string,
  timestamp: string,
  nonce: string,
  body: Uint8Array
): Promise<string> {
  const signature = await crypto.subtle.sign(
    'HMAC',
    await syncKey(token, 'sign'),
    syncMessage(timestamp, nonce, body)
  );
  return hex(new Uint8Array(signature));
}

export async function verifySync(
  headers: Headers,
  body: Uint8Array,
  token: string,
  nowMs: number
): Promise<'ok' | 'invalid_signature' | 'stale'> {
  const timestamp = headers.get('x-starty-timestamp') ?? '';
  const nonce = headers.get('x-starty-nonce') ?? '';
  if (!/^[0-9]{1,12}$/.test(timestamp) || !/^[0-9a-f]{32}$/.test(nonce)) {
    return 'invalid_signature';
  }
  // One v1= per valid site token: the current one, and the previous one during a rotation.
  const candidates = (headers.get('x-starty-signature') ?? '')
    .split(',')
    .map((part) => /^v1=([0-9a-f]{64})$/.exec(part.trim())?.[1])
    .filter((value): value is string => value !== undefined)
    .slice(0, 4);
  if (candidates.length === 0) return 'invalid_signature';
  const key = await syncKey(token, 'verify');
  const message = syncMessage(timestamp, nonce, body);
  let matched = false;
  for (const candidate of candidates) {
    // verify compares in constant time; every candidate is checked either way.
    if (await crypto.subtle.verify('HMAC', key, unhex(candidate), message)) {
      matched = true;
    }
  }
  if (!matched) return 'invalid_signature';
  return Math.abs(nowMs / 1000 - Number(timestamp)) > SYNC_WINDOW_S
    ? 'stale'
    : 'ok';
}

// Who a checkout or form contact is. null: record nothing.
export interface SessionUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name?: string | null;
}

// A signed-in person is always their own account, and only once its address is verified: an
// address typed into a form never becomes theirs. A guest is their anonymous visitor id and what
// they typed; any other id the browser sends is nobody.
export function formIdentity(
  user: SessionUser | null,
  typed: {
    email: string | null | undefined;
    visitorId: string | null | undefined;
  }
): { external_id: string; address: string } | null {
  if (user) {
    return user.emailVerified === true &&
      validExternalId(user.id) &&
      usableAddress(user.email)
      ? { external_id: user.id, address: user.email }
      : null;
  }
  const address = typeof typed.email === 'string' ? typed.email.trim() : '';
  const visitorId = typed.visitorId;
  return typeof visitorId === 'string' &&
    VISITOR_ID.test(visitorId) &&
    usableAddress(address)
    ? { external_id: visitorId, address }
    : null;
}

// saveFormContact's writes, in order, one call each (Hephaestus takes one element per contact in
// a call). A signed-in person's account goes first as a sign-in writes it, with no consent: it
// moves an address their account changed since (Hephaestus' docs/project-email-marketing.md
// §3.2), which a form's element never may for a contact an account wrote, so their tick is then
// kept. A guest is the form's element alone. null: nobody.
export async function saveFormContactWith(
  client: Pick<ContactsClient, 'upsertContact'>,
  user: SessionUser | null,
  form: {
    source: 'checkout' | 'form';
    email: string | null | undefined;
    visitorId: string | null | undefined;
    first_name?: string;
    locale?: string;
    timezone?: string;
    consent?: ContactConsent;
  }
): Promise<ContactOutcome | null> {
  const who = formIdentity(user, form);
  if (!who) return null;
  const contact = {
    ...who,
    first_name: form.first_name,
    locale: form.locale,
    timezone: form.timezone,
  };
  if (user) {
    const account = await client.upsertContact({
      ...contact,
      source: 'signin',
    });
    // Lists off, a preview, or Starty unreachable: the element would get the same answer.
    if (!account.ok && account.reason !== 'refused') return account;
  }
  return client.upsertContact({
    ...contact,
    source: form.source,
    consent: form.consent,
  });
}

export function localeFrom(
  acceptLanguage: string | null | undefined
): string | undefined {
  const first = acceptLanguage?.split(',')[0]?.split(';')[0]?.trim();
  return first && LOCALE.test(first) ? first : undefined;
}

export function cleanTimezone(
  timezone: string | null | undefined
): string | undefined {
  if (
    typeof timezone !== 'string' ||
    timezone.length === 0 ||
    timezone.length > MAX_TIMEZONE
  ) {
    return undefined;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return timezone;
  } catch {
    return undefined;
  }
}

// The record a sign-up keeps in its tab's session storage (KEPT_CHOICE_KEY) while Google's sign-in
// leaves the page: what the person chose in <MarketingConsent />, and when. Kept as they left it,
// unticked too, so an earlier tick never stands in for it.
export function keptChoiceRecord(choice: KeptChoice, nowMs: number): string {
  const version = choice.textVersion;
  return JSON.stringify({
    optedIn: choice.optedIn === true,
    textVersion:
      typeof version === 'string' && TEXT_VERSION.test(version)
        ? version
        : null,
    at: nowMs,
  });
}

// The choice in a kept record, or undefined when there is none, it isn't one, or it is older
// than KEPT_CHOICE_MS: a sign-up left at Google's page carries nothing to a later one.
export function readKeptChoice(
  raw: string | null | undefined,
  nowMs: number
): KeptChoice | undefined {
  if (!raw) return undefined;
  const record = parsed(raw);
  if (!isRecord(record)) return undefined;
  const { optedIn, textVersion, at } = record;
  if (typeof optedIn !== 'boolean' || typeof at !== 'number') return undefined;
  if (!(nowMs - at <= KEPT_CHOICE_MS && at - nowMs <= KEPT_CHOICE_SKEW_MS)) {
    return undefined;
  }
  if (
    textVersion !== null &&
    (typeof textVersion !== 'string' || !TEXT_VERSION.test(textVersion))
  ) {
    return undefined;
  }
  return { optedIn, textVersion };
}

// work's value, or undefined once ms have passed or if it fails. Never rejects.
export function withinMs<T>(
  work: Promise<T>,
  ms: number
): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(undefined);
      }
    );
  });
}

export interface SyncUser {
  id: string;
  name: string | null;
  email: string | null;
  verified: boolean;
}
export interface SyncPurchase {
  ref: string;
  at: string;
}
export interface SyncDeps {
  config(): ContactsConfig;
  now(): number;
  users(after: string | null, limit: number): Promise<SyncUser[] | null>; // null: the app has no sign-in
  purchases(userIds: string[]): Promise<Map<string, SyncPurchase>>;
  put(contacts: ContactInput[]): Promise<PutAnswer>;
  probed(): void; // a valid signed call arrived: forget a cached "off"
}

// POST /api/starty/contacts/sync: Starty asks, signed with the site token, whether the helper is
// here (probe) or for the next page of the app's users (page). A page goes to the contacts API as
// one write: verified accounts only, nobody with consent, buyers with their latest purchase.
export async function handleSync(
  request: Request,
  deps: SyncDeps
): Promise<Response> {
  try {
    const { url, token } = deps.config();
    if (!url || !token) return answer(503, { error: 'email_not_configured' });
    const body = await readBody(request);
    if (!body) return answer(400, { error: 'bad_request' });
    const verdict = await verifySync(request.headers, body, token, deps.now());
    if (verdict !== 'ok') return answer(401, { error: verdict });
    deps.probed();
    const sync = syncRequest(body);
    if (!sync) return answer(400, { error: 'bad_request' });
    if (sync.mode === 'probe') {
      return answer(200, { helper_version: HELPER_VERSION, ok: true });
    }
    const users = await deps.users(sync.cursor, sync.limit);
    if (!users) return answer(200, page(0, 0, null, true));
    const read = users.slice(0, sync.limit);
    const eligible = read.filter(
      (user): user is SyncUser & { email: string } =>
        user.verified === true &&
        typeof user.email === 'string' &&
        usableAddress(user.email)
    );
    let written = 0;
    if (eligible.length > 0) {
      const bought = await deps.purchases(eligible.map((user) => user.id));
      const saved = await deps.put(
        eligible.map((user): ContactInput => ({
          external_id: user.id,
          address: user.email,
          first_name: firstName(user.name),
          source: 'backfill',
          purchase: bought.get(user.id),
        }))
      );
      if (!saved.ok) {
        return answer(502, {
          error: 'contacts_refused',
          code: saved.code ?? 'UNAVAILABLE',
        });
      }
      // Over today's import cap: Starty asks for the same page after midnight UTC (contacts
      // already written answer "unchanged" then), so the cursor does not move.
      if (saved.results.some((result) => result.error?.code === IMPORT_LIMIT)) {
        return answer(502, { error: 'contacts_refused', code: IMPORT_LIMIT });
      }
      written = saved.results.filter((result) => result.contact_status).length;
    }
    const last = read[read.length - 1];
    const done = read.length < sync.limit || !last;
    return answer(
      200,
      page(written, read.length - written, done ? null : last.id, done)
    );
  } catch {
    // The users table or the contacts call failed: Starty asks for the same page again later.
    return answer(500, { error: 'internal' });
  }
}

function page(
  written: number,
  skipped: number,
  nextCursor: string | null,
  done: boolean
) {
  return {
    helper_version: HELPER_VERSION,
    written,
    skipped,
    next_cursor: nextCursor,
    done,
  };
}

function answer(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

// The body as bytes (the signature covers them exactly), never more than SYNC_BODY_BYTES.
async function readBody(request: Request): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length')) > SYNC_BODY_BYTES) {
    return null;
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > SYNC_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  return joined(chunks);
}

function syncRequest(
  body: Uint8Array
): { mode: 'probe' | 'page'; cursor: string | null; limit: number } | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { backfill_id, mode, cursor, limit } = value;
  if (typeof backfill_id !== 'string' || !UUID.test(backfill_id)) return null;
  if (mode !== 'probe' && mode !== 'page') return null;
  if (cursor !== null && (typeof cursor !== 'string' || !UUID.test(cursor))) {
    return null;
  }
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_CONTACTS
  ) {
    return null;
  }
  return { mode, cursor, limit };
}

// key = HMAC-SHA256(key = the site token, message = SYNC_LABEL)
async function syncKey(token: string, use: 'sign' | 'verify') {
  const tokenKey = await hmacKey(encoder.encode(token), 'sign');
  const derived = await crypto.subtle.sign(
    'HMAC',
    tokenKey,
    encoder.encode(SYNC_LABEL)
  );
  return hmacKey(new Uint8Array(derived), use);
}

function hmacKey(raw: Uint8Array, use: 'sign' | 'verify') {
  return crypto.subtle.importKey(
    'raw',
    joined([raw]),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [use]
  );
}

// timestamp + "." + nonce + "." + the body's bytes
function syncMessage(timestamp: string, nonce: string, body: Uint8Array) {
  return joined([encoder.encode(`${timestamp}.${nonce}.`), body]);
}

// A fresh copy on its own ArrayBuffer, as WebCrypto's types ask.
function joined(chunks: Uint8Array[]) {
  const out = new Uint8Array(
    chunks.reduce((size, chunk) => size + chunk.byteLength, 0)
  );
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    ''
  );
}

function unhex(value: string) {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

// JSON leaves out undefined values: an input without consent sends no consent key.
function wireContact(input: ContactInput): ContactInput {
  return {
    external_id: input.external_id,
    address: input.address,
    first_name: input.first_name,
    locale: input.locale,
    timezone: input.timezone,
    source: input.source,
    consent: input.consent,
    purchase: input.purchase,
  };
}

function usableInput(input: ContactInput): boolean {
  return (
    isRecord(input) &&
    validExternalId(input.external_id) &&
    usableAddress(input.address)
  );
}

function validExternalId(id: unknown): boolean {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    encoder.encode(id).byteLength <= MAX_EXTERNAL_ID_BYTES
  );
}

function usableAddress(address: unknown): boolean {
  return (
    typeof address === 'string' &&
    address.length > 0 &&
    address.length <= MAX_ADDRESS &&
    address.includes('@')
  );
}

function resultsOf(body: unknown): ContactResult[] | null {
  if (!isRecord(body) || !Array.isArray(body.results)) return null;
  return body.results.filter(
    (result): result is ContactResult =>
      isRecord(result) && typeof result.external_id === 'string'
  );
}

function settingsOf(body: unknown): MarketingSettings | null {
  if (!isRecord(body) || body.lists_enabled !== true) return null;
  const marketing = body.marketing;
  if (!isRecord(marketing) || marketing.enabled !== true) return null;
  const text = marketing.consent_text;
  const version = marketing.consent_text_version;
  if (typeof text !== 'string' || text.trim().length === 0) return null;
  if (typeof version !== 'string' || !TEXT_VERSION.test(version)) return null;
  return {
    consent_text: text,
    consent_text_version: version,
    consent_mode:
      typeof marketing.consent_mode === 'string' ? marketing.consent_mode : '',
  };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function errorCode(body: unknown): string | null {
  if (!isRecord(body) || !isRecord(body.error)) return null;
  return typeof body.error.code === 'string' ? body.error.code : null;
}

function retryAfterMs(header: string | null): number {
  const seconds = Number(header);
  return header !== null && Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds * 1000, RETRY_MAX_MS)
    : RETRY_DEFAULT_MS;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'error';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

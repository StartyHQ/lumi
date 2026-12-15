// The app's people in Starty's Users and CRM, without the app: who signed up and who signed in,
// written by the published site's server (Hephaestus' docs/project-crm.md §13). Pure on purpose
// (no runtime imports, Web APIs only) so it is tested on its own; crm.server.ts binds it to env
// and fetch. Best effort: nothing here throws or waits long, and nothing logs a token, an
// address, a name or a body.

export const CRM_CALL_MS = 3_000; // per attempt
export const CRM_RETRY_MAX_MS = 1_000; // a longer Retry-After is not waited for
export const CRM_REFUSED_MS = 600_000; // a refused token: ask again after 10 minutes
export const MAX_CLOCK_AHEAD_MS = 60_000;
const MAX_EXTERNAL_ID = 200; // characters, as the CRM counts them
const MAX_NAME = 256;
const MIN_EMAIL = 3;
const MAX_EMAIL = 320;
// Control characters: the CRM's one-line fields refuse them.
const NOT_PLAIN = /\p{Cc}/u;
// An ISO 3166-1 alpha-2 code, as the CRM takes it. Cloudflare's XX (unknown) and T1 (Tor) aren't
// countries.
const COUNTRY = /^[A-Z]{2}$/;
const NOT_A_COUNTRY = new Set(['XX', 'T1']);

export interface CrmConfig {
  url?: string;
  token?: string;
}
export interface CrmDeps {
  config(): CrmConfig;
  fetch: typeof fetch;
  now(): number; // ms
  sleep(ms: number): Promise<void>;
  warn(message: string, ...details: (string | number | null)[]): void;
  callMs?: number; // per-attempt timeout; default CRM_CALL_MS
}
// The signed-in account, as the auth server gives it.
export type CrmUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  createdAt?: Date | string | null;
};
export type CrmChange = 'signup' | 'signin';
export type CrmPerson = {
  external_id: string;
  email?: string;
  name?: string;
  country?: string;
  source?: 'signup';
  signed_up_at?: string;
};
export interface CrmClient {
  // A confirmed sign-up or a sign-in, with the country it came from (Cloudflare's cf-ipcountry)
  // when known, which only a sign-up sends. true once the CRM has it; false when it isn't set up here (only the published
  // site is) or the write didn't go through.
  savePerson(
    user: CrmUser,
    change: CrmChange,
    country?: string | null
  ): Promise<boolean>;
  // The person deleted their account. true once the CRM has no one under that id.
  erasePerson(externalId: string): Promise<boolean>;
}

type Outcome = { status: number } | { status: null; seen: string };

export function crmClient(deps: CrmDeps): CrmClient {
  let refusedUntil = 0;
  const callMs = deps.callMs ?? CRM_CALL_MS;

  async function attempt(
    url: string,
    token: string,
    method: 'PUT' | 'DELETE',
    path: string,
    body: unknown
  ): Promise<Outcome & { waitMs: number }> {
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await deps.fetch(`${url.replace(/\/+$/, '')}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(callMs),
      });
      // Read to the end, so the connection is free; the answer itself isn't needed.
      await response.text();
      return {
        status: response.status,
        waitMs: retryAfterMs(response.headers.get('Retry-After')),
      };
    } catch (error) {
      // A timeout, a network error, a bad URL.
      return { status: null, seen: errorName(error), waitMs: 0 };
    }
  }

  // The answer's status, or null when nothing answered or the CRM isn't set up here.
  async function send(
    method: 'PUT' | 'DELETE',
    path: string,
    label: string,
    body?: unknown
  ): Promise<number | null> {
    const { url, token } = deps.config();
    if (!url || !token || deps.now() < refusedUntil) return null;
    try {
      let last = await attempt(url, token, method, path, body);
      // Busy (8 of this token's calls at once, a rebuild of the project's CRM): once more, soon.
      if (
        (last.status === 429 || last.status === 503) &&
        last.waitMs <= CRM_RETRY_MAX_MS
      ) {
        await deps.sleep(last.waitMs);
        last = await attempt(url, token, method, path, body);
      }
      if (last.status === null) {
        deps.warn('not saved', label, last.seen);
        return null;
      }
      if (last.status === 401) {
        // Every token problem is one 401, and a new token comes only with a publish: the calls
        // until then would be refused too.
        deps.warn('token refused', label, 401);
        refusedUntil = deps.now() + CRM_REFUSED_MS;
      } else if (
        last.status >= 300 &&
        !(method === 'DELETE' && last.status === 404)
      ) {
        deps.warn('not saved', label, last.status);
      }
      return last.status;
    } catch (error) {
      // A sleep that failed: the helper never throws into the app.
      deps.warn('not saved', label, errorName(error));
      return null;
    }
  }

  async function savePerson(
    user: CrmUser,
    change: CrmChange,
    country?: string | null
  ): Promise<boolean> {
    const person = personOf(user, change, deps.now(), country);
    if (!person) return false;
    const status = await send('PUT', '/people', 'PUT /people', {
      people: [person],
    });
    return status !== null && status >= 200 && status < 300;
  }

  async function erasePerson(externalId: string): Promise<boolean> {
    if (!validExternalId(externalId)) return false;
    const path = `/people/${encodeURIComponent(externalId)}`;
    const status = await send('DELETE', path, 'DELETE /people');
    // 404: the CRM never had them, which is what was asked.
    return status === 204 || status === 404;
  }

  return { savePerson, erasePerson };
}

// One person of PUT /people: the account's id, its address and name when the CRM can take them
// (a field it would refuse is left out, never the whole write), and when the account was made.
// A sign-up also names the country it came from: a sent country replaces the CRM's, so a sign-in
// never sends one, or it would move the person to wherever they signed in last and undo the
// owner's own edit. A sign-in names no source: the CRM keeps the first write's, and someone it
// first meets at a sign-in signed up too. Both carry signed_up_at, of which the CRM keeps the
// earliest.
export function personOf(
  user: CrmUser,
  change: CrmChange,
  nowMs: number,
  country?: string | null
): CrmPerson | null {
  if (!validExternalId(user.id)) return null;
  const person: CrmPerson = { external_id: user.id };
  const email = user.email?.trim();
  if (email && validEmail(email)) person.email = email;
  const name = user.name?.trim();
  if (name && Array.from(name).length <= MAX_NAME && !NOT_PLAIN.test(name)) {
    person.name = name;
  }
  if (change === 'signup') {
    person.source = 'signup';
    const code = countryCode(country);
    if (code) person.country = code;
  }
  const created = user.createdAt ? new Date(user.createdAt).getTime() : NaN;
  if (Number.isFinite(created) && created <= nowMs + MAX_CLOCK_AHEAD_MS) {
    person.signed_up_at = new Date(created).toISOString();
  }
  return person;
}

// Cloudflare's country of the request, as the CRM takes it, or null.
export function countryCode(header: string | null | undefined): string | null {
  const code = header?.trim().toUpperCase() ?? '';
  return COUNTRY.test(code) && !NOT_A_COUNTRY.has(code) ? code : null;
}

function validExternalId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.trim() !== '' &&
    Array.from(id).length <= MAX_EXTERNAL_ID &&
    !NOT_PLAIN.test(id)
  );
}

// The CRM's own check on an address: no spaces or control characters, an @ inside.
function validEmail(email: string): boolean {
  const length = Array.from(email).length;
  if (length < MIN_EMAIL || length > MAX_EMAIL) return false;
  if (NOT_PLAIN.test(email) || /\s/u.test(email)) return false;
  const at = email.lastIndexOf('@');
  return at >= 1 && at < email.length - 1;
}

function retryAfterMs(header: string | null): number {
  const seconds = Number(header ?? '');
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 0;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'error';
}

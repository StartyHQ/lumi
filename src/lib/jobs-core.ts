// The app's scheduled jobs, without the app: Starty's signed call, one step's answer, once and mapLimit. Pure (Web APIs only), tested on its own.

export const JOB_WINDOW_S = 300;
// A 4096-character cursor is up to 24 KB as JSON.
export const JOB_BODY_BYTES = 32_768;
export const MAX_CURSOR = 4_096;
export const MAX_SUMMARY = 300;
export const MAX_KEY = 200;
// A claim still running after this died with its step (a step has 2 minutes): a later run takes it.
export const ONCE_STALE_MS = 10 * 60_000;

const MAX_ERROR = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

/** One step of a run: Starty calls again with the cursor of each `more` until the job answers `done`. */
export type JobStep = {
  runId: string;
  slot: Date;
  step: number;
  cursor: string | null;
};
export type JobAnswer =
  { more: true; cursor: string } | { done: true; summary: string };
export type Job = {
  name: string;
  run: (step: JobStep) => Promise<JobAnswer>;
};

/** One scheduled job, named as in jobs.json; list it in appJobs (src/lib/app-jobs.server.ts). */
export function defineJob(name: string, run: Job['run']): Job {
  return { name, run };
}

/** Call again with this cursor (1 to 4096 characters, no \u0000): what this step got to. */
export function more(cursor: string): JobAnswer {
  return { more: true, cursor };
}

/** The run is done; the summary (at most 300 characters) is what the owner reads. */
export function done(summary: string): JobAnswer {
  return { done: true, summary };
}

/** The user id a job asks an AI agent with for this person: its runs stay out of their chats and memory. */
export function jobUser(personId: string): string {
  return `job-${personId}`;
}

// won: the key is new, or its running claim was last touched before staleBefore.
export type OnceClaim = 'won' | 'done' | 'busy';

export interface OnceRows {
  claim(key: string, staleBefore: Date): Promise<OnceClaim>;
  finish(key: string): Promise<void>;
  release(key: string): Promise<void>;
}

/** work once per key, across steps, retries and runs: true once it is done (now or in an earlier run), false when it answered false or another step holds the key. A step that died mid-work leaves a claim a run takes again after ONCE_STALE_MS, so work gets the key to pass on as its idempotency key. */
export async function onceWith(
  rows: OnceRows,
  key: string,
  work: (key: string) => Promise<unknown>,
  nowMs: number
): Promise<boolean> {
  if (key.length === 0 || key.length > MAX_KEY) {
    throw new Error(`once: a key is 1 to ${MAX_KEY} characters`);
  }
  const claim = await rows.claim(key, new Date(nowMs - ONCE_STALE_MS));
  if (claim !== 'won') return claim === 'done';
  let did: unknown;
  try {
    did = await work(key);
  } catch (error) {
    await rows.release(key).catch(() => undefined);
    throw error;
  }
  if (did === false) {
    await rows.release(key);
    return false;
  }
  await rows.finish(key);
  return true;
}

/** fn over items, at most `limit` at a time, results in order. A failure starts nothing new and throws once the rest end. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error('mapLimit: the limit is a whole number from 1');
  }
  const results: R[] = [];
  const failures: unknown[] = [];
  let next = 0;
  async function worker() {
    while (failures.length === 0 && next < items.length) {
      const at = next++;
      try {
        results[at] = await fn(items[at] as T, at);
      } catch (error) {
        failures.push(error);
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
  if (failures.length > 0) throw failures[0];
  return results;
}

export interface JobDeps {
  secret(): string | undefined;
  now(): number; // ms
  warn(message: string, error: unknown): void;
}

// POST /api/starty/jobs/$name: Starty's timer, signed with STARTY_JOBS_SECRET, asks for one step.
export async function handleJob(
  request: Request,
  name: string,
  jobs: readonly Job[],
  deps: JobDeps
): Promise<Response> {
  const secret = deps.secret();
  if (!secret) return answer(503, { error: 'jobs_not_configured' });
  const body = await readBody(request);
  if (!body) return answer(400, { error: 'bad_request' });
  const verdict = await verifyJob(request.headers, body, secret, deps.now());
  if (verdict !== 'ok') return answer(401, { error: verdict });
  const job = jobs.find((each) => each.name === name);
  if (!job) return answer(404, { error: 'no_such_job' });
  const step = jobStep(body, name);
  if (!step) return answer(400, { error: 'bad_request' });
  let said: Partial<Record<'more' | 'cursor' | 'done' | 'summary', unknown>>;
  try {
    said = (await job.run(step)) ?? {};
  } catch (error) {
    deps.warn(`job ${name} failed at step ${step.step}`, error);
    return answer(500, { error: cut(errorText(error), MAX_ERROR) });
  }
  if (said.more === true) {
    const cursor = typeof said.cursor === 'string' ? said.cursor : '';
    const length = chars(cursor);
    if (length === 0 || length > MAX_CURSOR) {
      return answer(500, {
        error: `the cursor is ${length} characters: 1 to ${MAX_CURSOR}`,
      });
    }
    // Postgres can't store it, so Starty couldn't save the step.
    if (cursor.includes('\u0000')) {
      return answer(500, { error: 'the cursor holds \\u0000' });
    }
    return answer(200, { more: true, cursor });
  }
  if (said.done === true) {
    const summary = typeof said.summary === 'string' ? said.summary : '';
    return answer(200, {
      done: true,
      summary: cut(summary.replaceAll('\u0000', ''), MAX_SUMMARY),
    });
  }
  return answer(500, { error: 'a job answers more(cursor) or done(summary)' });
}

async function verifyJob(
  headers: Headers,
  body: Uint8Array,
  secret: string,
  nowMs: number
): Promise<'ok' | 'invalid_signature' | 'stale'> {
  const timestamp = headers.get('x-starty-timestamp') ?? '';
  const nonce = headers.get('x-starty-nonce') ?? '';
  if (!/^[0-9]{1,12}$/.test(timestamp) || !/^[0-9a-f]{32}$/.test(nonce)) {
    return 'invalid_signature';
  }
  const candidates = (headers.get('x-starty-signature') ?? '')
    .split(',')
    .map((part) => /^v1=([0-9a-f]{64})$/.exec(part.trim())?.[1])
    .filter((value): value is string => value !== undefined)
    .slice(0, 4);
  if (candidates.length === 0) return 'invalid_signature';
  const key = await jobKey(secret);
  const message = signed(timestamp, nonce, body);
  let matched = false;
  for (const candidate of candidates) {
    // verify compares in constant time; every candidate is checked either way.
    if (await crypto.subtle.verify('HMAC', key, unhex(candidate), message)) {
      matched = true;
    }
  }
  if (!matched) return 'invalid_signature';
  return Math.abs(nowMs / 1000 - Number(timestamp)) > JOB_WINDOW_S
    ? 'stale'
    : 'ok';
}

function jobStep(body: Uint8Array, name: string): JobStep | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { run_id, job, slot, step, cursor } = value as Record<string, unknown>;
  if (typeof run_id !== 'string' || !UUID.test(run_id) || job !== name) {
    return null;
  }
  const at = typeof slot === 'string' ? new Date(slot) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  if (typeof step !== 'number' || !Number.isInteger(step) || step < 0) {
    return null;
  }
  if (cursor !== null && typeof cursor !== 'string') return null;
  return { runId: run_id, slot: at, step, cursor };
}

// The body as bytes (the signature covers them exactly), never more than JOB_BODY_BYTES.
async function readBody(request: Request): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length')) > JOB_BODY_BYTES) {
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
      if (size > JOB_BODY_BYTES) {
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

// Keyed with the whole secret's UTF-8 bytes.
function jobKey(secret: string) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
}

// timestamp + "." + nonce + "." + the body's bytes
function signed(timestamp: string, nonce: string, body: Uint8Array) {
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

function unhex(value: string) {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function chars(text: string): number {
  return Array.from(text).length;
}

function cut(text: string, limit: number): string {
  return Array.from(text).slice(0, limit).join('');
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message || error.name : String(error);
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

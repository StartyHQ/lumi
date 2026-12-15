import { getRequestHeader } from '@tanstack/react-start/server';
import { sql } from 'drizzle-orm';

import { env } from '@/env';
import { currentUser, signInReady } from '@/lib/auth.server';
import {
  cleanTimezone,
  contactsClient,
  firstName,
  handleSync,
  localeFrom,
  saveFormContactWith,
  type CallOptions,
  type ContactConsent,
  type ContactInput,
  type ContactOutcome,
  type ContactsConfig,
  type MarketingSettings,
  type SyncPurchase,
  type SyncUser,
} from '@/lib/contacts-core';
import { db } from '@/lib/db.server';
import { TEXT_VERSION, type MarketingChoice } from '@/lib/marketing-choice';
import { inReadOnly } from '@/lib/read-only.server';

// The app's marketing contacts: the people who signed up, bought or left their address in a
// form, saved in the project's email so Starty can send them the owner's marketing emails. Every
// helper here never throws: a contact that can't be saved must never fail a sign-up or a sale.
// Contacts are saved only by the published site; the preview's are refused (logged once).

export type {
  ContactConsent,
  ContactInput,
  ContactOutcome,
  MarketingSettings,
} from '@/lib/contacts-core';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// An AI agent's look-up saves nobody: there, contacts are off.
function config(): ContactsConfig {
  if (inReadOnly()) return {};
  return { url: env.STARTY_EMAIL_URL, token: env.STARTY_EMAIL_TOKEN };
}

// One per isolate; creating it does no I/O.
const client = contactsClient({
  config,
  fetch: (...args) => fetch(...args),
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  warn: (message, ...details) =>
    console.warn('[contacts]', message, ...details),
});

export function upsertContact(
  input: ContactInput,
  options?: CallOptions
): Promise<ContactOutcome> {
  return client.upsertContact(input, options);
}

// At most 100 at once.
export function upsertContacts(
  inputs: ContactInput[],
  options?: CallOptions
): Promise<ContactOutcome[]> {
  return client.upsertContacts(inputs, options);
}

// The owner's consent wording, or null while marketing is off for this project.
export function marketingSettings(): Promise<MarketingSettings | null> {
  return client.marketingSettings();
}

export function unsubscribeContact(externalId: string): Promise<boolean> {
  return client.unsubscribeContact(externalId);
}

// When the app deletes people's accounts: their contacts go too.
export function eraseContacts(externalIds: string[]): Promise<number | null> {
  return client.eraseContacts(externalIds);
}

// Consent only when the person ticked the box, with the wording they saw. Never "none" from a
// sign-up or a sign-in: leaving the box empty keeps what they chose before.
export function consentFrom(
  choice: MarketingChoice | undefined
): ContactConsent | undefined {
  const version = choice?.textVersion;
  if (choice?.optedIn !== true || !version || !TEXT_VERSION.test(version)) {
    return undefined;
  }
  const ip = header('cf-connecting-ip');
  return {
    status: 'opted_in',
    at: new Date().toISOString(),
    evidence: { text_version: version, ...(ip && { ip }) },
  };
}

export function requestLocale(): string | undefined {
  return localeFrom(header('accept-language'));
}

// A checkout or a form with an email field. A signed-in person is saved as their own verified
// account (never the typed address), written first as a sign-in writes it, so from a fresh session
// as the sign-in hook reads it (a cached one may still hold a former address and move the contact
// back); a guest as their visitor id with the typed address. null when nobody can be saved.
export async function saveFormContact(input: {
  source: 'checkout' | 'form';
  email: string | null | undefined;
  visitorId: string | null | undefined;
  marketing?: MarketingChoice;
  timezone?: string;
}): Promise<ContactOutcome | null> {
  try {
    const user = signInReady()
      ? await currentUser({ fresh: true }).catch(() => null)
      : null;
    return await saveFormContactWith(client, user, {
      source: input.source,
      email: input.email,
      visitorId: input.visitorId,
      first_name: user ? firstName(user.name) : undefined,
      locale: requestLocale(),
      timezone: cleanTimezone(input.timezone),
      consent: consentFrom(input.marketing),
    });
  } catch (error) {
    console.warn('[contacts] form contact not saved', errorName(error));
    return { ok: false, reason: 'unavailable' };
  }
}

// A paid order or subscription of a signed-in buyer, where there is no session (the payments
// webhook): the address comes from their verified account, never from the order.
export async function recordUserPurchase(
  userId: string,
  purchase: { ref: string; at: Date }
): Promise<void> {
  try {
    if (!env.STARTY_DATABASE_URL || !UUID.test(userId)) return;
    const database = db();
    if (!(await tables(database)).users) return;
    const { rows } = await database.execute<{
      email: string | null;
      name: string | null;
    }>(
      sql`SELECT email, name FROM neon_auth."user" WHERE id = ${userId}::uuid AND "emailVerified" LIMIT 1`
    );
    const row = rows[0];
    if (!row?.email) return;
    await upsertContact(
      {
        external_id: userId,
        address: row.email,
        first_name: firstName(row.name),
        source: 'purchase',
        purchase: { ref: purchase.ref, at: purchase.at.toISOString() },
      },
      { retry: false }
    );
  } catch (error) {
    console.warn('[contacts] purchase not recorded', errorName(error));
  }
}

// POST /api/starty/contacts/sync (src/routes/api/starty/contacts/sync.ts): Starty reads the
// app's existing users, page by page, when the owner turns marketing on.
export function contactsSync(request: Request): Promise<Response> {
  return handleSync(request, {
    config,
    now: Date.now,
    users: syncUsers,
    purchases: syncPurchases,
    put: (contacts) => client.put(contacts, { retry: false, cache: false }),
    probed: () => client.clearOff(),
  });
}

type Database = ReturnType<typeof db>;

// Which of the tables the sync reads exist: sign-in and payments come later to most apps.
async function tables(database: Database) {
  const { rows } = await database.execute<{
    users: boolean;
    orders: boolean;
    subscriptions: boolean;
  }>(
    sql`SELECT to_regclass('neon_auth."user"') IS NOT NULL AS users, to_regclass('public.payment_orders') IS NOT NULL AS orders, to_regclass('public.payment_subscriptions') IS NOT NULL AS subscriptions`
  );
  const row = rows[0];
  return {
    users: row?.users === true,
    orders: row?.orders === true,
    subscriptions: row?.subscriptions === true,
  };
}

// The users after `after` in id order. null: the app has no sign-in.
async function syncUsers(
  after: string | null,
  limit: number
): Promise<SyncUser[] | null> {
  if (!env.STARTY_DATABASE_URL) return null;
  const database = db();
  try {
    if (!(await tables(database)).users) return null;
    const { rows } = await database.execute<{
      id: string;
      name: string | null;
      email: string | null;
      verified: boolean | null;
    }>(
      sql`SELECT id::text AS id, name, email, "emailVerified" AS verified FROM neon_auth."user" WHERE (${after}::uuid IS NULL OR id > ${after}::uuid) ORDER BY id LIMIT ${limit}`
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      verified: row.verified === true,
    }));
  } catch (error) {
    console.error('[contacts] could not read the users to sync', error);
    throw error;
  }
}

// Each buyer's latest purchase: a paid order of the last 24 months, else an active or past-due
// subscription. Orders kept in the app's own tables are not read here.
async function syncPurchases(
  userIds: string[]
): Promise<Map<string, SyncPurchase>> {
  const found = new Map<string, SyncPurchase>();
  if (userIds.length === 0 || !env.STARTY_DATABASE_URL) return found;
  const database = db();
  try {
    const present = await tables(database);
    if (present.orders) {
      const { rows } = await database.execute<PurchaseRow>(
        sql`SELECT DISTINCT ON (user_id) user_id::text AS user_id, ref::text AS ref, paid_at FROM payment_orders WHERE status = 'paid' AND user_id = ANY(${sql.param(userIds)}::uuid[]) AND paid_at > now() - interval '24 months' ORDER BY user_id, paid_at DESC`
      );
      addPurchases(found, rows);
    }
    const rest = userIds.filter((id) => !found.has(id));
    if (present.subscriptions && rest.length > 0) {
      const { rows } = await database.execute<PurchaseRow>(
        sql`SELECT DISTINCT ON (user_id) user_id::text AS user_id, id AS ref, updated_at AS paid_at FROM payment_subscriptions WHERE status IN ('active','past_due') AND user_id = ANY(${sql.param(rest)}::uuid[]) ORDER BY user_id, updated_at DESC`
      );
      addPurchases(found, rows);
    }
    return found;
  } catch (error) {
    console.error('[contacts] could not read the purchases to sync', error);
    throw error;
  }
}

type PurchaseRow = {
  user_id: string;
  ref: string;
  paid_at: string | Date | null;
};

function addPurchases(found: Map<string, SyncPurchase>, rows: PurchaseRow[]) {
  for (const row of rows) {
    const at = row.paid_at === null ? NaN : new Date(row.paid_at).getTime();
    if (!Number.isNaN(at)) {
      found.set(row.user_id, { ref: row.ref, at: new Date(at).toISOString() });
    }
  }
}

function header(name: string): string | undefined {
  try {
    return getRequestHeader(name) ?? undefined;
  } catch {
    // Outside a request.
    return undefined;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'error';
}

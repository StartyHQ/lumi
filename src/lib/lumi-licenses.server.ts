import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { Buffer } from 'node:buffer';
import { isIP } from 'node:net';

import {
  licenses,
  licenseVerificationLimits,
  paymentOrders,
} from '@/db/schema';
import { env } from '@/env';
import { trackServer } from '@/lib/analytics.server';
import { currentUser, requireUser } from '@/lib/auth.server';
import { checkoutResult, startCheckout } from '@/lib/billing.server';
import { db } from '@/lib/db.server';
import {
  CURRENCY,
  PRICE_CENTS,
  PRODUCT_ID,
  TRIAL_DAYS,
} from '@/lib/lumi-offer';
import { getCheckoutSession } from '@/lib/payments.server';
import { PublicError } from '@/lib/public-error';

type License = typeof licenses.$inferSelect;
type Order = typeof paymentOrders.$inferSelect;
const encoder = new TextEncoder();
const keyFormat =
  /^LUMI-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9a-f]{64})$/i;
const VERIFICATION_LIMIT = 60;

async function signer() {
  if (!env.LUMI_LICENSE_SECRET) {
    throw new PublicError(
      'We couldn’t prepare your license. Please try again later.'
    );
  }
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(env.LUMI_LICENSE_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function details(license: License) {
  const revoked = license.revokedAt !== null;
  return {
    id: license.id,
    kind: license.kind,
    issuedAt: license.issuedAt.toISOString(),
    expiresAt: license.expiresAt?.toISOString() ?? null,
    revoked,
    active:
      !revoked &&
      (!license.expiresAt || license.expiresAt.getTime() > Date.now()),
  };
}

async function display(license: License) {
  const state = details(license);
  if (!state.active) return { ...state, key: null };
  const digest = await crypto.subtle.sign(
    'HMAC',
    await signer(),
    encoder.encode(license.id)
  );
  return {
    ...state,
    key: `LUMI-${license.id}.${Buffer.from(digest).toString('hex')}`,
  };
}

function isLumiOrder(order: Order) {
  const first = order.lines[0];
  return (
    order.amount === PRICE_CENTS &&
    order.currency === CURRENCY &&
    order.lines.length === 1 &&
    first?.productId === PRODUCT_ID &&
    first.quantity === 1 &&
    first.unitAmount === PRICE_CENTS
  );
}

async function findOrder(userId: string, status: Order['status']) {
  const orders = await db()
    .select()
    .from(paymentOrders)
    .where(
      and(eq(paymentOrders.userId, userId), eq(paymentOrders.status, status))
    )
    .orderBy(desc(paymentOrders.createdAt));
  return orders.find(isLumiOrder);
}

export async function viewerTrialStatus() {
  const user = await currentUser();
  if (!user) return null;
  const [trial, paid] = await Promise.all([
    db().query.licenses.findFirst({
      where: and(eq(licenses.userId, user.id), eq(licenses.kind, 'trial')),
    }),
    findOrder(user.id, 'paid'),
  ]);
  return { usedTrial: Boolean(trial), canClaimTrial: !paid && !trial };
}

async function issuePremium(order: Order, userId: string) {
  if (order.userId !== userId || order.status !== 'paid' || !isLumiOrder(order))
    return null;
  const [issued] = await db()
    .insert(licenses)
    .values({
      kind: 'premium',
      userId,
      orderId: order.id,
      issuedAt: order.paidAt ?? new Date(),
    })
    .onConflictDoNothing({ target: licenses.orderId })
    .returning();
  if (issued) {
    await trackServer(userId, 'order_paid', {
      revenue: PRICE_CENTS / 100,
      currency: CURRENCY,
    });
    return display(issued);
  }
  const existing = await db().query.licenses.findFirst({
    where: and(eq(licenses.userId, userId), eq(licenses.orderId, order.id)),
  });
  return existing ? display(existing) : null;
}

export async function getLicensesForViewer() {
  const { id } = await requireUser();
  const [trial, paid] = await Promise.all([
    db().query.licenses.findFirst({
      where: and(eq(licenses.userId, id), eq(licenses.kind, 'trial')),
    }),
    findOrder(id, 'paid'),
  ]);
  // If someone closes Stripe instead of following its return link, their key is still here.
  const pending = paid ? null : await findOrder(id, 'pending');
  const order =
    paid ??
    (pending?.checkoutSessionId
      ? await checkoutResult(pending.checkoutSessionId)
      : null);
  const [trialLicense, premium] = await Promise.all([
    trial ? display(trial) : null,
    order ? issuePremium(order, id) : null,
  ]);
  return { trial: trialLicense, premium };
}

export async function issueTrialForViewer() {
  const { id } = await requireUser();
  if (await findOrder(id, 'paid'))
    throw new PublicError('You already have a lifetime license.');
  await signer();
  const now = new Date();
  const [issued] = await db()
    .insert(licenses)
    .values({
      userId: id,
      kind: 'trial',
      issuedAt: now,
      expiresAt: new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000),
    })
    .onConflictDoNothing()
    .returning();
  if (issued) {
    await trackServer(id, 'trial_issued', {});
    return;
  }
  const existing = await db().query.licenses.findFirst({
    where: and(eq(licenses.userId, id), eq(licenses.kind, 'trial')),
  });
  if (!existing || !details(existing).active)
    throw new PublicError('Your free trial is no longer available.');
}

export async function revokeLicenseForViewer(licenseId: string) {
  const { id } = await requireUser();
  const [revoked] = await db()
    .update(licenses)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(licenses.id, licenseId),
        eq(licenses.userId, id),
        isNull(licenses.revokedAt)
      )
    )
    .returning({ kind: licenses.kind });
  if (!revoked)
    throw new PublicError(
      'This key could not be revoked. Refresh My licenses and try again.'
    );
  await trackServer(id, 'license_revoked', { kind: revoked.kind });
}

export async function beginLicenseCheckout() {
  const user = await requireUser();
  await signer();
  if (await findOrder(user.id, 'paid')) {
    throw new PublicError(
      'You already have a lifetime license in My licenses.'
    );
  }
  const pending = await findOrder(user.id, 'pending');
  if (pending) {
    if (!pending.checkoutSessionId) {
      if (Date.now() - pending.createdAt.getTime() < 60_000) {
        throw new PublicError(
          'Checkout is opening. Please wait a moment and try again.'
        );
      }
    } else {
      const session = await getCheckoutSession(pending.checkoutSessionId);
      if (
        session.status === 'open' &&
        'url' in session &&
        typeof session.url === 'string'
      )
        return session.url;
      if (session.status === 'complete') {
        const order = await checkoutResult(session.id);
        if (order?.status !== 'failed' && order?.status !== 'refunded') {
          throw new PublicError(
            'This checkout is already complete. Check My licenses for your key.'
          );
        }
      }
    }
  }
  return startCheckout(
    [
      {
        name: 'Lumi Lifetime License',
        unitAmount: PRICE_CENTS,
        quantity: 1,
        productId: PRODUCT_ID,
      },
    ],
    CURRENCY,
    { success: '/checkout/success', cancel: '/licenses' },
    { userId: user.id, email: user.email }
  );
}

export async function finishLicenseCheckout(sessionId: string) {
  const { id } = await requireUser();
  const owned = await db().query.paymentOrders.findFirst({
    where: and(
      eq(paymentOrders.userId, id),
      eq(paymentOrders.checkoutSessionId, sessionId)
    ),
  });
  if (!owned || !isLumiOrder(owned))
    return { status: 'missing' as const, premium: null };
  const order = await checkoutResult(sessionId);
  if (!order || order.userId !== id)
    return { status: 'missing' as const, premium: null };
  return { status: order.status, premium: await issuePremium(order, id) };
}

function verificationSource(address: string | null) {
  if (!address) return 'unknown';
  const version = isIP(address);
  if (version === 4) return address;
  if (version !== 6 || address.includes('%')) return 'unknown';

  // Treat temporary IPv6 addresses on the same /64 as one source.
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [first = '', last] = canonical.split('::');
  const left = first ? first.split(':') : [];
  const right = last ? last.split(':') : [];
  const groups =
    last === undefined
      ? left
      : [
          ...left,
          ...Array<string>(8 - left.length - right.length).fill('0'),
          ...right,
        ];
  return `${groups.slice(0, 4).join(':')}::/64`;
}

export async function allowLicenseVerification(request: Request) {
  // Trust only Cloudflare's connecting address, not a client-supplied forwarding chain.
  const network = verificationSource(request.headers.get('CF-Connecting-IP'));
  const digest = await crypto.subtle.sign(
    'HMAC',
    await signer(),
    encoder.encode(`verify-rate:${network}`)
  );
  const source = Buffer.from(digest).toString('hex');
  const d = db();
  const table = licenseVerificationLimits;
  const reset = sql`${table.windowStartedAt} <= statement_timestamp() - interval '1 minute'`;
  const take = d
    .insert(table)
    .values({ source })
    .onConflictDoUpdate({
      target: table.source,
      set: {
        windowStartedAt: sql`case when ${reset} then statement_timestamp() else ${table.windowStartedAt} end`,
        requests: sql`case when ${reset} then 1 else ${table.requests} + 1 end`,
      },
      setWhere: sql`${reset} or ${table.requests} < ${VERIFICATION_LIMIT}`,
    })
    .returning({ requests: table.requests });

  // Occasionally prune stale, opaque buckets without touching the current one.
  if (Math.random() < 1 / 64) {
    const [rows] = await d.batch([
      take,
      d.delete(table).where(sql`${table.source} in (
        select ${table.source} from ${table}
        where ${table.windowStartedAt} < statement_timestamp() - interval '1 hour'
          and ${table.source} <> ${source}
        order by ${table.windowStartedAt}
        limit 1000 for update skip locked
      )`),
    ]);
    return rows.length > 0;
  }
  return (await take).length > 0;
}

export async function validateLicenseKey(key: string) {
  const [, id, signature] = keyFormat.exec(key) ?? [];
  if (!id || !signature) return { valid: false as const };
  const normalized = id.toLowerCase();
  const ok = await crypto.subtle.verify(
    'HMAC',
    await signer(),
    Buffer.from(signature, 'hex'),
    encoder.encode(normalized)
  );
  if (!ok) return { valid: false as const };
  const [row] = await db()
    .select({
      kind: licenses.kind,
      expiresAt: licenses.expiresAt,
      revokedAt: licenses.revokedAt,
      status: paymentOrders.status,
    })
    .from(licenses)
    .leftJoin(paymentOrders, eq(licenses.orderId, paymentOrders.id))
    .where(eq(licenses.id, normalized));
  if (!row || row.revokedAt) return { valid: false as const };
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now())
    return { valid: false as const };
  if (row.kind === 'trial' && row.expiresAt)
    return {
      valid: true as const,
      kind: 'trial' as const,
      expiresAt: row.expiresAt.toISOString(),
    };
  if (row.kind === 'premium' && row.status === 'paid')
    return { valid: true as const, kind: 'lifetime' as const, expiresAt: null };
  return { valid: false as const };
}

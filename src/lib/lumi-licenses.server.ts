import { and, desc, eq, isNull } from 'drizzle-orm';
import { Buffer } from 'node:buffer';

import { licenses, paymentOrders } from '@/db/schema';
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

export async function viewerHasTrialOffer() {
  const user = await currentUser();
  if (!user) return false;
  const [trial, paid] = await Promise.all([
    db().query.licenses.findFirst({
      where: and(eq(licenses.userId, user.id), eq(licenses.kind, 'trial')),
    }),
    findOrder(user.id, 'paid'),
  ]);
  return !paid && (!trial || details(trial).active);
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
    .select({ license: licenses, status: paymentOrders.status })
    .from(licenses)
    .leftJoin(paymentOrders, eq(licenses.orderId, paymentOrders.id))
    .where(eq(licenses.id, normalized));
  if (!row || (row.license.kind === 'premium' && row.status !== 'paid'))
    return { valid: false as const };
  const { active, kind, expiresAt } = details(row.license);
  return active
    ? { valid: true as const, kind, expiresAt }
    : { valid: false as const };
}

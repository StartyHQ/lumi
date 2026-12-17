import { getRequestHeader, getRequestUrl } from '@tanstack/react-start/server';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  paymentCursor,
  paymentEvents,
  paymentOrders,
  paymentRefunds,
  paymentSubscriptions,
  type OrderLine,
} from '@/db/payments';
import { recordUserPurchase } from '@/lib/contacts.server';
import { db } from '@/lib/db.server';
import {
  PaymentsError,
  cancelSubscription,
  createCheckoutSession,
  createPortalSession,
  createRefund,
  getCharge,
  getCheckoutSession,
  getInvoice,
  getRefund,
  getSubscription,
  listPaymentsEvents,
  paymentsSetUp,
  resumeSubscription,
  type CheckoutRequest,
  type Interval,
  type PaymentsEvent,
  type Subscription,
} from '@/lib/payments.server';
import { PublicError } from '@/lib/public-error';

// Copied from the payments skill: never edit. Server functions call these.

const ENTITLED = ['active', 'trialing', 'past_due'];
const PAGES = 5;

export type Buyer = { userId?: string; email?: string };

export type Plan = {
  key: string;
  name: string;
  unitAmount: number;
  currency: string;
  interval: Interval;
  intervalCount?: number;
  trialDays?: number;
};

export async function startCheckout(
  lines: OrderLine[],
  currency: string,
  paths: { success: string; cancel: string },
  buyer: Buyer = {}
) {
  const amount = lines.reduce((sum, l) => sum + l.unitAmount * l.quantity, 0);
  const [order] = await db()
    .insert(paymentOrders)
    .values({ lines, amount, currency, ...buyer })
    .returning();
  if (!order) throw new Error('The order was not saved.');
  try {
    const session = await createCheckoutSession(
      {
        mode: 'payment',
        line_items: lines.map((line) => ({
          name: line.name,
          unit_amount: line.unitAmount,
          currency,
          quantity: line.quantity,
        })),
        success_url: successUrl(paths.success),
        cancel_url: origin() + paths.cancel,
        client_reference_id: order.ref,
        metadata: { order_ref: order.ref },
        customer_email: buyer.email,
      },
      `checkout:${order.ref}`
    );
    await db()
      .update(paymentOrders)
      .set({ checkoutSessionId: session.id })
      .where(eq(paymentOrders.id, order.id));
    return session.url;
  } catch (error) {
    await db()
      .update(paymentOrders)
      .set({ status: 'failed' })
      .where(eq(paymentOrders.id, order.id));
    throw forUsers(error);
  }
}

// The success page's check: never trust the redirect, ask Stripe once (a plan has no order).
export async function checkoutResult(sessionId: string) {
  await syncPayments().catch((error) => console.error(error));
  const found = () =>
    db().query.paymentOrders.findFirst({
      where: eq(paymentOrders.checkoutSessionId, sessionId),
    });
  const order = await found();
  if (order && order.status !== 'pending') return order;
  await fulfilCheckout(sessionId).catch((error) => console.error(error));
  return (await found()) ?? null;
}

export async function startSubscription(
  plan: Plan,
  paths: { success: string; cancel: string },
  buyer: { userId: string; email: string }
) {
  const current = await currentSubscription(buyer.userId);
  if (current && !current.endsAt) {
    throw new PublicError('You already have a plan.');
  }
  const customerId = await customerOf(buyer.userId);
  const start = (who: Pick<CheckoutRequest, 'customer' | 'customer_email'>) =>
    createCheckoutSession({
      ...who,
      mode: 'subscription',
      line_items: [
        {
          name: plan.name,
          unit_amount: plan.unitAmount,
          currency: plan.currency,
          quantity: 1,
          recurring: {
            interval: plan.interval,
            interval_count: plan.intervalCount,
          },
        },
      ],
      success_url: successUrl(paths.success),
      cancel_url: origin() + paths.cancel,
      client_reference_id: buyer.userId,
      metadata: { user_id: buyer.userId, plan: plan.key },
      trial_period_days: plan.trialDays,
    });
  const byEmail = () => start({ customer_email: buyer.email });
  const session = await shown(
    customerId
      ? start({ customer: customerId }).catch((error: unknown) => {
          // A customer of the owner's earlier Stripe account: Stripe no longer knows it.
          if (error instanceof PaymentsError && error.status === 422) {
            return byEmail();
          }
          throw error;
        })
      : byEmail()
  );
  return session.url;
}

export async function currentSubscription(userId: string) {
  const rows = await db()
    .select()
    .from(paymentSubscriptions)
    .where(
      and(
        eq(paymentSubscriptions.userId, userId),
        inArray(paymentSubscriptions.status, ENTITLED)
      )
    )
    .orderBy(desc(paymentSubscriptions.updatedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function cancelPlan(userId: string) {
  const current = await currentSubscription(userId);
  if (!current) throw new PublicError('You have no plan to cancel.');
  return saveSubscription(await shown(cancelSubscription(current.id)));
}

export async function resumePlan(userId: string) {
  const current = await currentSubscription(userId);
  if (!current) throw new PublicError('You have no plan to keep.');
  return saveSubscription(await shown(resumeSubscription(current.id)));
}

export async function billingPortal(userId: string, returnPath: string) {
  const customerId = await customerOf(userId);
  if (!customerId) throw new PublicError('You have no payments yet.');
  const portal = await shown(
    createPortalSession(customerId, origin() + returnPath)
  );
  return portal.url;
}

// Staff only: check who may refund before calling this. amount 0 refunds what remains.
export async function refundOrder(orderId: number, amount = 0) {
  const order = await db().query.paymentOrders.findFirst({
    where: eq(paymentOrders.id, orderId),
  });
  if (order?.status !== 'paid' || !order.paymentIntentId) {
    throw new PublicError('Only a paid order can be refunded.');
  }
  const refund = await refundAttempt(order.id, amount);
  try {
    const made = await createRefund(
      {
        payment_intent: order.paymentIntentId,
        amount,
        reason: 'requested_by_customer',
      },
      `refund:${order.ref}:${refund.n}`
    );
    await db()
      .update(paymentRefunds)
      .set({ refundId: made.id, status: made.status })
      .where(eq(paymentRefunds.id, refund.id));
    return made;
  } catch (error) {
    // A refused refund is final; one that got no answer is retried under the same key.
    if (
      error instanceof PaymentsError &&
      error.status >= 400 &&
      error.status < 500 &&
      ![409, 429].includes(error.status)
    ) {
      await db()
        .update(paymentRefunds)
        .set({ status: 'failed' })
        .where(eq(paymentRefunds.id, refund.id));
    }
    throw forUsers(error);
  }
}

// Every event, pushed to the webhook or read from the feed, comes here: safe to repeat.
export async function handlePaymentsEvent(event: PaymentsEvent) {
  const seen = await db().query.paymentEvents.findFirst({
    where: eq(paymentEvents.id, event.id),
  });
  if (seen) return;
  try {
    await apply(event);
  } catch (error) {
    // Gone at Stripe (an old account's): nothing to change.
    if (!(error instanceof PaymentsError && error.status === 404)) throw error;
  }
  await db()
    .insert(paymentEvents)
    .values({ id: event.id })
    .onConflictDoNothing();
}

// Catches up on events a webhook missed. Call it with .catch() before showing payments.
export async function syncPayments() {
  if (!paymentsSetUp()) return 0;
  const [saved] = await db()
    .select({ seq: paymentCursor.seq })
    .from(paymentCursor)
    .where(eq(paymentCursor.id, 1));
  const start = saved?.seq ?? 0;
  let after = start;
  let handled = 0;
  try {
    for (let page = 0; page < PAGES; page++) {
      const { events, next } = await listPaymentsEvents(after);
      for (const event of events) {
        await handlePaymentsEvent(event);
        after = event.seq;
        handled++;
      }
      if (next === null) break;
    }
  } finally {
    if (after > start) {
      await db()
        .insert(paymentCursor)
        .values({ id: 1, seq: after })
        .onConflictDoUpdate({
          target: paymentCursor.id,
          set: { seq: sql`greatest(${paymentCursor.seq}, excluded.seq)` },
        });
    }
  }
  return handled;
}

async function apply(event: PaymentsEvent) {
  const { id, type } = event.object;
  switch (type) {
    case 'checkout.session':
      return fulfilCheckout(
        id,
        event.type === 'checkout.session.async_payment_failed'
      );
    case 'subscription':
      return saveSubscription(await getSubscription(id));
    case 'invoice': {
      const invoice = await getInvoice(id);
      if (invoice.subscription) {
        await saveSubscription(await getSubscription(invoice.subscription));
      }
      return;
    }
    case 'refund': {
      const refund = await getRefund(id);
      await db()
        .update(paymentRefunds)
        .set({ status: refund.status })
        .where(eq(paymentRefunds.refundId, refund.id));
      return;
    }
    case 'charge': {
      // Also catches a refund the owner made in their Stripe Dashboard.
      const charge = await getCharge(id);
      if (charge.refunded && charge.payment_intent) {
        await db()
          .update(paymentOrders)
          .set({ status: 'refunded' })
          .where(
            and(
              eq(paymentOrders.paymentIntentId, charge.payment_intent),
              eq(paymentOrders.status, 'paid')
            )
          );
      }
      return;
    }
  }
}

async function fulfilCheckout(sessionId: string, failed = false) {
  const session = await getCheckoutSession(sessionId);
  if (session.mode === 'subscription') {
    if (session.subscription) {
      await saveSubscription(await getSubscription(session.subscription));
    }
    return;
  }
  const pending = and(
    eq(paymentOrders.checkoutSessionId, session.id),
    eq(paymentOrders.status, 'pending')
  );
  if (session.status === 'expired' || failed) {
    await db().update(paymentOrders).set({ status: 'failed' }).where(pending);
  } else if (
    session.status === 'complete' &&
    session.payment_status !== 'unpaid'
  ) {
    const paid = await db()
      .update(paymentOrders)
      .set({
        status: 'paid',
        paidAt: new Date(),
        paymentIntentId: session.payment_intent,
        customerId: session.customer,
      })
      .where(pending)
      .returning({
        userId: paymentOrders.userId,
        ref: paymentOrders.ref,
        paidAt: paymentOrders.paidAt,
      });
    // Only the pending → paid change returns the order, so a repeated event records nothing more.
    // A guest's order has no account to record it on.
    for (const order of paid) {
      if (!order.userId) continue;
      await recordUserPurchase(order.userId, {
        ref: order.ref,
        at: order.paidAt ?? new Date(),
      });
    }
  }
}

async function saveSubscription(subscription: Subscription) {
  const userId = subscription.metadata.user_id;
  if (!userId) return null;
  const periodEnd = subscription.current_period_end;
  const endsAt =
    subscription.cancel_at ??
    (subscription.cancel_at_period_end ? periodEnd : null);
  const row = {
    customerId: subscription.customer,
    plan: subscription.metadata.plan ?? '',
    status: subscription.status,
    currentPeriodEnd: periodEnd ? new Date(periodEnd) : null,
    endsAt: endsAt ? new Date(endsAt) : null,
    updatedAt: new Date(),
  };
  const [saved] = await db()
    .insert(paymentSubscriptions)
    .values({ id: subscription.id, userId, ...row })
    .onConflictDoUpdate({ target: paymentSubscriptions.id, set: row })
    .returning();
  // A paying plan makes its owner a customer (a trial is not a purchase); a renewal moves the date.
  if (saved && ['active', 'past_due'].includes(saved.status)) {
    await recordUserPurchase(saved.userId, {
      ref: saved.id,
      at: saved.updatedAt,
    });
  }
  return saved ?? null;
}

async function refundAttempt(orderId: number, amount: number) {
  // An attempt that got no answer is retried as it was, so Stripe never refunds twice.
  const open = await db().query.paymentRefunds.findFirst({
    where: and(
      eq(paymentRefunds.orderId, orderId),
      eq(paymentRefunds.status, 'requested'),
      eq(paymentRefunds.amount, amount)
    ),
  });
  if (open) return open;
  const [attempts] = await db()
    .select({ made: count() })
    .from(paymentRefunds)
    .where(eq(paymentRefunds.orderId, orderId));
  const [refund] = await db()
    .insert(paymentRefunds)
    .values({ orderId, n: (attempts?.made ?? 0) + 1, amount })
    .returning();
  if (!refund) throw new Error('The refund was not saved.');
  return refund;
}

async function customerOf(userId: string) {
  const [subscription] = await db()
    .select({ customerId: paymentSubscriptions.customerId })
    .from(paymentSubscriptions)
    .where(eq(paymentSubscriptions.userId, userId))
    .orderBy(desc(paymentSubscriptions.updatedAt))
    .limit(1);
  if (subscription) return subscription.customerId;
  const [order] = await db()
    .select({ customerId: paymentOrders.customerId })
    .from(paymentOrders)
    .where(
      and(eq(paymentOrders.userId, userId), eq(paymentOrders.status, 'paid'))
    )
    .orderBy(desc(paymentOrders.paidAt))
    .limit(1);
  return order?.customerId ?? null;
}

function origin() {
  return getRequestHeader('origin') ?? getRequestUrl().origin;
}

// A plain string: new URL() would escape the braces Stripe fills in.
function successUrl(path: string) {
  const joiner = path.includes('?') ? '&' : '?';
  return `${origin()}${path}${joiner}session_id={CHECKOUT_SESSION_ID}`;
}

function shown<T>(call: Promise<T>) {
  return call.catch((error: unknown) => {
    throw forUsers(error);
  });
}

function forUsers(error: unknown) {
  if (error instanceof PaymentsError && error.notReady) {
    return new PublicError(
      "Payments aren't available yet. Please try again later."
    );
  }
  if (error instanceof PaymentsError && error.stripe?.message) {
    return new PublicError(error.stripe.message);
  }
  return error;
}

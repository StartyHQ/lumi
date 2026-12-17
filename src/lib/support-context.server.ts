import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { users } from '@/db/auth-users';
import { licenses, paymentOrders } from '@/db/schema';
import { env } from '@/env';
import { db } from '@/lib/db.server';
import { CURRENCY, PRICE_CENTS, PRODUCT_ID } from '@/lib/lumi-offer';
import type { SupportAsk } from '@/lib/support.server';

async function trialRecord(userId: string) {
  const [trial] = await db()
    .select({
      issuedAt: licenses.issuedAt,
      expiresAt: licenses.expiresAt,
      revokedAt: licenses.revokedAt,
    })
    .from(licenses)
    .where(and(eq(licenses.userId, userId), eq(licenses.kind, 'trial')))
    .limit(1);
  if (!trial) return null;
  const status = trial.revokedAt
    ? 'revoked'
    : trial.expiresAt && trial.expiresAt.getTime() > Date.now()
      ? 'active'
      : 'expired';
  return {
    id: 'trial',
    kind: 'trial',
    summary: `72-hour trial: ${status}.`,
    fields: { status, expiresAt: trial.expiresAt?.toISOString() ?? null },
    at: trial.issuedAt.toISOString(),
  };
}

async function lifetimeOrders(userId: string, limit: number, orderId?: number) {
  return db()
    .select({
      id: paymentOrders.id,
      status: paymentOrders.status,
      at: paymentOrders.createdAt,
      customerId: paymentOrders.customerId,
      issuedAt: licenses.issuedAt,
      revokedAt: licenses.revokedAt,
    })
    .from(paymentOrders)
    .leftJoin(
      licenses,
      and(
        eq(licenses.userId, userId),
        eq(licenses.kind, 'premium'),
        eq(licenses.orderId, paymentOrders.id)
      )
    )
    .where(
      and(
        eq(paymentOrders.userId, userId),
        eq(paymentOrders.amount, PRICE_CENTS),
        eq(paymentOrders.currency, CURRENCY),
        sql`jsonb_array_length(${paymentOrders.lines}) = 1`,
        sql`${paymentOrders.lines} @> ${JSON.stringify([
          { productId: PRODUCT_ID, quantity: 1, unitAmount: PRICE_CENTS },
        ])}::jsonb`,
        orderId === undefined ? undefined : eq(paymentOrders.id, orderId)
      )
    )
    .orderBy(desc(paymentOrders.createdAt), desc(paymentOrders.id))
    .limit(limit);
}

function lifetimeRecord(
  order: Awaited<ReturnType<typeof lifetimeOrders>>[number]
) {
  const status =
    order.status !== 'paid'
      ? order.status
      : order.revokedAt
        ? 'revoked'
        : order.issuedAt
          ? 'active'
          : 'paid, key not yet issued';
  return {
    id: `lifetime-${order.id}`,
    kind: 'lifetime',
    summary: `Lifetime license: ${status}.`,
    fields: { status, paymentStatus: order.status },
    at: order.at.toISOString(),
  };
}

// What support may read about one signed-in customer of this app. Every query filters on
// ask.user_id; never return secrets, tokens, password hashes or another customer's rows.
export async function supportContext(ask: SupportAsk) {
  if (!env.STARTY_DATABASE_URL || !z.uuid().safeParse(ask.user_id).success)
    return null;

  if (ask.kind === 'profile') {
    const [user] = await db()
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, ask.user_id))
      .limit(1);
    if (!user) return null;
    const [orders, trial] = await Promise.all([
      lifetimeOrders(ask.user_id, 20),
      trialRecord(ask.user_id),
    ]);
    const order = orders.find((row) => row.status === 'paid') ?? orders[0];
    const lifetime = order && lifetimeRecord(order);
    const plan =
      order?.status === 'paid' ? lifetime : (trial ?? lifetime ?? null);
    return {
      user,
      plan: plan?.kind ?? null,
      status: plan?.fields.status ?? null,
      stripe_customer:
        orders.find((row) => row.customerId?.startsWith('cus_'))?.customerId ??
        null,
    };
  }

  const includeTrial = !ask.record_kind || ask.record_kind === 'trial';
  const includeLifetime = !ask.record_kind || ask.record_kind === 'lifetime';
  if (ask.kind === 'records') {
    const limit = z.number().int().min(1).max(100).catch(20).parse(ask.limit);
    const [trial, orders] = await Promise.all([
      includeTrial ? trialRecord(ask.user_id) : null,
      includeLifetime ? lifetimeOrders(ask.user_id, limit) : [],
    ]);
    const records = [...(trial ? [trial] : []), ...orders.map(lifetimeRecord)]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, limit);
    return { records };
  }

  if (includeTrial && ask.id === 'trial') {
    const record = await trialRecord(ask.user_id);
    return record ? { record } : null;
  }
  const orderId = /^lifetime-([1-9]\d{0,9})$/.exec(ask.id ?? '')?.[1];
  if (includeLifetime && orderId && Number(orderId) <= 2_147_483_647) {
    const [order] = await lifetimeOrders(ask.user_id, 1, Number(orderId));
    return order ? { record: lifetimeRecord(order) } : null;
  }
  return null;
}

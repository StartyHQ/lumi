import {
  bigint,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// Copied from the payments skill: never edit. schema.ts exports these.

export type OrderLine = {
  name: string;
  unitAmount: number;
  quantity: number;
  productId?: string;
};

export const paymentOrders = pgTable('payment_orders', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  ref: uuid().notNull().defaultRandom().unique(),
  userId: uuid(),
  email: text(),
  status: text({ enum: ['pending', 'paid', 'failed', 'refunded'] })
    .notNull()
    .default('pending'),
  lines: jsonb().$type<OrderLine[]>().notNull(),
  amount: integer().notNull(),
  currency: text().notNull(),
  checkoutSessionId: text().unique(),
  paymentIntentId: text(),
  customerId: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  paidAt: timestamp({ withTimezone: true }),
});

export const paymentSubscriptions = pgTable('payment_subscriptions', {
  id: text().primaryKey(),
  userId: uuid().notNull(),
  customerId: text().notNull(),
  plan: text().notNull(),
  status: text().notNull(),
  currentPeriodEnd: timestamp({ withTimezone: true }),
  endsAt: timestamp({ withTimezone: true }),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const paymentRefunds = pgTable(
  'payment_refunds',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    orderId: integer()
      .notNull()
      .references(() => paymentOrders.id),
    n: integer().notNull(),
    amount: integer().notNull(),
    refundId: text().unique(),
    status: text().notNull().default('requested'),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.orderId, table.n)]
);

export const paymentEvents = pgTable('payment_events', {
  id: text().primaryKey(),
  handledAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const paymentCursor = pgTable('payment_cursor', {
  id: integer().primaryKey(),
  seq: bigint({ mode: 'number' }).notNull(),
});

// The app's tables, as Drizzle definitions: see "Database" in AGENTS.md.
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './auth-users';
import { paymentOrders } from './payments';

export * from './payments';

export const licenseVerificationLimits = pgTable(
  'license_verification_limits',
  {
    source: text().primaryKey(),
    windowStartedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    requests: integer().notNull().default(1),
  },
  (table) => [
    index('license_verification_limits_window').on(table.windowStartedAt),
  ]
);

export const supportRequests = pgTable(
  'support_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subject: text().notNull(),
    message: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index('support_requests_customer').on(table.userId, table.createdAt),
  ]
);

export const supportReplies = pgTable(
  'support_replies',
  {
    id: uuid().primaryKey().defaultRandom(),
    requestId: uuid()
      .notNull()
      .references(() => supportRequests.id, { onDelete: 'cascade' }),
    message: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('support_replies_thread').on(table.requestId, table.createdAt),
  ]
);

export const licenses = pgTable(
  'licenses',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text({ enum: ['trial', 'premium'] }).notNull(),
    issuedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    orderId: integer()
      .unique()
      .references(() => paymentOrders.id),
  },
  (table) => [
    uniqueIndex('licenses_one_trial_per_user')
      .on(table.userId)
      .where(sql`${table.kind} = 'trial'`),
  ]
);

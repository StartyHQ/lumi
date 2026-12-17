// The app's tables, as Drizzle definitions: see "Database" in AGENTS.md.
import { sql } from 'drizzle-orm';
import {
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

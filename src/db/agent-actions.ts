import {
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from '@/db/auth-users';

// In every app (an older one copies it from the capabilities kit): never edit. One row per call: no change runs twice.
export const startyAgentActions = pgTable(
  'starty_agent_action',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    runId: text().notNull(),
    toolCallId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text().notNull(),
    kind: text({ enum: ['change', 'delete'] }).notNull(),
    args: jsonb().$type<Record<string, unknown>>().notNull(),
    status: text({
      enum: ['asked', 'running', 'done', 'failed', 'declined'],
    })
      .notNull()
      .default('asked'),
    result: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.runId, table.toolCallId)]
);

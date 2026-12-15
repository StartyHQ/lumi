import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// In every app (an older one copies it from the jobs kit): never edit. One row per key: once()'s claim on it.
export const startyJobOnce = pgTable('starty_job_once', {
  key: text().primaryKey(),
  status: text({ enum: ['running', 'done'] })
    .notNull()
    .default('running'),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

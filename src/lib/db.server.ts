import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';

import * as schema from '@/db/schema';
import { env } from '@/env';
import { inReadOnly, readOnlyClient } from '@/lib/read-only.server';

// Per request: Workers allow no I/O outside one.
export function db() {
  if (!env.STARTY_DATABASE_URL) {
    throw new Error(
      'This app has no database yet: STARTY_DATABASE_URL is not set.'
    );
  }
  const sql = neon(env.STARTY_DATABASE_URL);
  return drizzle(inReadOnly() ? readOnlyClient(sql) : sql, {
    schema,
    casing: 'snake_case',
  });
}

import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';

// Neon Auth's own table: link to it, never write to it. Outside schema.ts so db:generate leaves it alone.
export const users = pgSchema('neon_auth').table('user', {
  id: uuid().primaryKey(),
  name: text().notNull(),
  email: text().notNull(),
});

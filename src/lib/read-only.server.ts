import type { NeonQueryFunction } from '@neondatabase/serverless';
import { AsyncLocalStorage } from 'node:async_hooks';

// An AI agent's look-up runs inside readOnly: db() only reads there, and the helpers that send refuse.
const lookingUp = new AsyncLocalStorage<true>();

export function readOnly<T>(look: () => Promise<T>): Promise<T> {
  return lookingUp.run(true, look);
}

export function inReadOnly(): boolean {
  return lookingUp.getStore() === true;
}

export function refuseInReadOnly(what: string): void {
  if (inReadOnly())
    throw new Error(`${what} isn't allowed in a look-up: it only reads.`);
}

type Sql = NeonQueryFunction<false, false>;

/** db()'s Neon client in a look-up: every query runs in a READ ONLY transaction, so Postgres refuses any write. */
export function readOnlyClient(sql: Sql): Sql {
  const transaction: Sql['transaction'] = (queries, opts) =>
    sql.transaction(queries, { ...opts, readOnly: true });
  // Awaited alone, a query is a transaction of one; in a batch, Neon reads the query itself.
  const alone = <Q extends object>(query: Q): Q =>
    Object.assign(query, {
      execute: async () => (await transaction([query as never]))[0],
    });
  const query: Sql['query'] = (text, params, opts) =>
    alone(sql.query(text, params, opts));
  return Object.assign(
    (strings: TemplateStringsArray, ...params: unknown[]) =>
      alone(sql(strings, ...params)),
    { query, transaction, unsafe: sql.unsafe }
  );
}

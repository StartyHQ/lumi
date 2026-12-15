// pnpm db:migrate, db:status, db:seed, db:reset, db:sql, db:test-rows and db:confirm-test-accounts: see "Database" in AGENTS.md.
// Publishing runs these files on the live database with its own copy of this script: keep the
// _migrations table, the hash and the byte-order sort the same on both sides.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { Pool, type PoolClient } from '@neondatabase/serverless';

const MIGRATIONS = 'db/migrations';
const SEED = 'db/seed.sql';
// Test accounts made while trying the app in the preview.
const TEST_EMAILS = '%@simulator.amazonses.com';
// db:sql reads and edits rows; tables change only through migrations.
const ROWS = /^\s*(select|with|insert|update|delete)\b/i;
const command = process.argv[2];
const url = process.env.STARTY_DATABASE_URL;

if (!url) {
  console.log('No database: STARTY_DATABASE_URL is not set.');
  process.exit(command === 'status' ? 0 : 1);
}

const pool = new Pool({ connectionString: url });

const hash = (sql: string) => createHash('sha256').update(sql).digest('hex');
const read = (file: string) => readFileSync(`${MIGRATIONS}/${file}`, 'utf8');

async function run(client: PoolClient, name: string, sql: string) {
  await client.query('BEGIN');
  try {
    await client.query(sql);
    if (name !== SEED) {
      await client.query(
        'INSERT INTO _migrations (name, hash) VALUES ($1, $2)',
        [name, hash(sql)]
      );
    }
    await client.query('COMMIT');
    console.log(`applied ${name}`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw new Error(
      `${name} failed, nothing from it was applied: ${(error as Error).message}`,
      { cause: error }
    );
  }
}

// Rows the app's tables hold for test accounts: their email, or their user id.
async function testRows(client: PoolClient) {
  const accounts = await client
    .query<{ id: string }>(
      'SELECT id::text AS id FROM neon_auth."user" WHERE email LIKE $1',
      [TEST_EMAILS]
    )
    .catch(() => ({ rows: [] as { id: string }[] }));
  const ids = accounts.rows.map((row) => row.id);
  const { rows: columns } = await client.query<{
    table: string;
    column: string;
    type: string;
  }>(
    `SELECT table_name AS table, column_name AS column, data_type AS type
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name <> '_migrations'
        AND data_type IN ('text', 'character varying', 'uuid')`
  );
  const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
  const tables = new Map<string, typeof columns>();
  for (const column of columns)
    tables.set(column.table, [...(tables.get(column.table) ?? []), column]);
  const left: string[] = [];
  for (const [table, found] of tables) {
    // Each query numbers only the values it uses: Postgres refuses unused ones.
    const values: unknown[] = [];
    const slot = (value: unknown) => `$${values.push(value)}`;
    let email: string | undefined;
    let id: string | undefined;
    const tests: string[] = [];
    for (const { column, type } of found) {
      if (type !== 'uuid') {
        email ??= slot(`%${TEST_EMAILS.slice(1)}%`);
        tests.push(`${quote(column)} LIKE ${email}`);
      }
      if (ids.length > 0) {
        id ??= slot(ids);
        tests.push(`${quote(column)}::text = ANY(${id})`);
      }
    }
    if (tests.length === 0) continue;
    const { rows } = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM ${quote(table)} WHERE ${tests.join(' OR ')}`,
      values
    );
    const count = rows[0]?.count ?? 0;
    if (count > 0) left.push(`${table}: ${count} rows`);
  }
  console.log(
    left.length > 0
      ? `Rows from test accounts: ${left.join(', ')}.`
      : 'No rows from test accounts.'
  );
}

try {
  const client = await pool.connect();
  try {
    if (command === 'reset') {
      await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
      console.log('Development database emptied.');
    }
    await client.query(
      'CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())'
    );
    await client.query(
      'ALTER TABLE _migrations ADD COLUMN IF NOT EXISTS hash text'
    );
    const { rows } = await client.query<{ name: string; hash: string | null }>(
      'SELECT name, hash FROM _migrations ORDER BY name'
    );
    const applied = new Map(rows.map((row) => [row.name, row.hash]));
    const files = existsSync(MIGRATIONS)
      ? readdirSync(MIGRATIONS)
          .filter((file) => file.endsWith('.sql'))
          .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
      : [];
    const pending = files.filter((file) => !applied.has(file));
    const ahead = [...applied].flatMap(([name, ran]) =>
      !files.includes(name)
        ? [`${name} (no longer in the code)`]
        : ran && ran !== hash(read(name))
          ? [`${name} (ran with different content)`]
          : []
    );
    const behind = `The database is ahead of the code, as after going back to an earlier version: ${ahead.join(', ')}. Run pnpm db:reset to rebuild the development database from this version (its rows are lost).`;
    if (command === 'migrate' || command === 'reset') {
      if (ahead.length > 0) throw new Error(behind);
      for (const file of pending) await run(client, file, read(file));
      if (pending.length === 0) console.log('Database is up to date.');
    } else if (command === 'seed') {
      if (!existsSync(SEED)) throw new Error(`No ${SEED} to run.`);
      await run(client, SEED, readFileSync(SEED, 'utf8'));
    } else if (command === 'sql') {
      const statement = process.argv
        .slice(3)
        .join(' ')
        .trim()
        .replace(/;\s*$/, '');
      if (!ROWS.test(statement) || statement.includes(';'))
        throw new Error(
          'db:sql runs one SELECT, INSERT, UPDATE or DELETE. Tables change only through migrations.'
        );
      const result = await client.query(statement);
      console.log(
        result.rows.length > 0
          ? JSON.stringify(result.rows.slice(0, 50), null, 1)
          : `${result.command} ${result.rowCount ?? 0}`
      );
    } else if (command === 'test-rows') {
      await testRows(client);
    } else if (command === 'confirm-test-accounts') {
      const { rows: auth } = await client.query<{ ready: boolean }>(
        `SELECT to_regclass('neon_auth."user"') IS NOT NULL AS ready`
      );
      if (!auth[0]?.ready) {
        console.log('This app has no sign-in yet: no test account to confirm.');
      } else {
        // The code goes to an inbox nobody reads: this lets the tests sign in.
        const { rows } = await client.query<{ email: string }>(
          'UPDATE neon_auth."user" SET "emailVerified" = true WHERE email LIKE $1 AND NOT "emailVerified" RETURNING email',
          [TEST_EMAILS]
        );
        console.log(
          rows.length > 0
            ? `Confirmed: ${rows.map((row) => row.email).join(', ')}. Sign in with them now.`
            : 'No test account is waiting for its code.'
        );
      }
    } else if (command === 'status') {
      console.log(
        `Database connected. Applied: ${[...applied.keys()].join(', ') || 'none'}.`
      );
      console.log(`Not applied yet: ${pending.join(', ') || 'none'}.`);
      if (ahead.length > 0) console.log(behind);
    } else {
      throw new Error(
        'Usage: node scripts/db.ts migrate | status | seed | reset | sql "<statement>" | test-rows | confirm-test-accounts'
      );
    }
  } finally {
    client.release();
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

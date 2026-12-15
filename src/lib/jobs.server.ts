import { and, eq, lt } from 'drizzle-orm';

import { startyJobOnce as keys } from '@/db/jobs';
import { env } from '@/env';
import { db } from '@/lib/db.server';
import { handleJob, onceWith, type Job, type OnceRows } from '@/lib/jobs-core';

export {
  defineJob,
  done,
  jobUser,
  mapLimit,
  more,
  type Job,
  type JobStep,
} from '@/lib/jobs-core';

const rows: OnceRows = {
  // Times from the app's clock, as staleBefore is.
  claim: async (key, staleBefore) => {
    const now = new Date();
    const claimed = await db()
      .insert(keys)
      .values({ key, updatedAt: now })
      .onConflictDoUpdate({
        target: keys.key,
        set: { updatedAt: now },
        setWhere: and(
          eq(keys.status, 'running'),
          lt(keys.updatedAt, staleBefore)
        ),
      })
      .returning({ key: keys.key });
    if (claimed.length > 0) return 'won';
    const [held] = await db()
      .select({ status: keys.status })
      .from(keys)
      .where(eq(keys.key, key));
    return held?.status === 'done' ? 'done' : 'busy';
  },
  finish: async (key) => {
    await db()
      .update(keys)
      .set({ status: 'done', updatedAt: new Date() })
      .where(eq(keys.key, key));
  },
  release: async (key) => {
    await db()
      .delete(keys)
      .where(and(eq(keys.key, key), eq(keys.status, 'running')));
  },
};

/** Does work once per key (`reminder:<booking>:<day>`), across steps, retries and runs: every send, charge or outside change. True when it is done, now or in an earlier run; false when it didn't happen (work answered false, as sendEmail does when it couldn't send) or another step holds the key. A step that dies mid-work is done again by a run 10 minutes later: pass the key work gets to the outside call as its idempotency key (sendEmail's `key`, a payment's idempotency key), so the repeat is harmless. */
export function once(key: string, work: (key: string) => Promise<unknown>) {
  return onceWith(rows, key, work, Date.now());
}

export function jobRequest(
  request: Request,
  name: string,
  jobs: readonly Job[]
): Promise<Response> {
  return handleJob(request, name, jobs, {
    secret: () => env.STARTY_JOBS_SECRET,
    now: Date.now,
    warn: (message, error) => console.error('[jobs]', message, error),
  });
}

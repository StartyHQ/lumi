import { and, eq } from 'drizzle-orm';

import { startyAgentActions as log } from '@/db/agent-actions';
import type { ActionRows } from '@/lib/agent-actions-core';
import { db } from '@/lib/db.server';

// One person's rows of one run: every change is recorded before anything runs, so it runs once.
export function actionRows(runId: string, userId: string) {
  const rowOf = (callId: string) =>
    and(
      eq(log.runId, runId),
      eq(log.toolCallId, callId),
      eq(log.userId, userId)
    );
  const rows: ActionRows = {
    read: async (callId) => {
      const [row] = await db()
        .select({
          status: log.status,
          result: log.result,
          updatedAt: log.updatedAt,
        })
        .from(log)
        .where(rowOf(callId));
      return row ?? null;
    },
    move: async (callId, from, to, result) => {
      const [moved] = await db()
        .update(log)
        .set({ status: to, result, updatedAt: new Date() })
        .where(and(rowOf(callId), eq(log.status, from)))
        .returning({ args: log.args });
      return moved ?? null;
    },
  };
  return {
    ...rows,
    record: async (
      callId: string,
      call: {
        action: string;
        kind: 'change' | 'delete';
        args: Record<string, unknown>;
      }
    ) => {
      await db()
        .insert(log)
        .values({ runId, toolCallId: callId, userId, ...call })
        .onConflictDoNothing();
    },
  };
}

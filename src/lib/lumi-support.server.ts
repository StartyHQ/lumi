import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';

import { users } from '@/db/auth-users';
import { supportReplies, supportRequests } from '@/db/schema';
import { db } from '@/lib/db.server';
import { PublicError } from '@/lib/public-error';

export async function readSupportThreads(userId?: string) {
  const scope = userId ? eq(supportRequests.userId, userId) : undefined;
  const database = db();
  const [requests, replies] = await Promise.all([
    database
      .select({
        id: supportRequests.id,
        subject: supportRequests.subject,
        message: supportRequests.message,
        createdAt: supportRequests.createdAt,
        archivedAt: supportRequests.archivedAt,
        customer: users.name,
        customerEmail: userId ? sql<null>`null` : users.email,
      })
      .from(supportRequests)
      .innerJoin(users, eq(users.id, supportRequests.userId))
      .where(scope)
      .orderBy(desc(supportRequests.createdAt), desc(supportRequests.id)),
    database
      .select({
        id: supportReplies.id,
        requestId: supportReplies.requestId,
        message: supportReplies.message,
        createdAt: supportReplies.createdAt,
      })
      .from(supportReplies)
      .innerJoin(
        supportRequests,
        eq(supportRequests.id, supportReplies.requestId)
      )
      .where(scope)
      .orderBy(asc(supportReplies.createdAt), asc(supportReplies.id)),
  ]);
  const byRequest = new Map<string, typeof replies>();
  for (const reply of replies) {
    const threadReplies = byRequest.get(reply.requestId);
    if (threadReplies) threadReplies.push(reply);
    else byRequest.set(reply.requestId, [reply]);
  }
  return requests.map((request) => ({
    ...request,
    replies: byRequest.get(request.id) ?? [],
  }));
}

export async function insertSupportRequest(
  userId: string,
  subject: string,
  message: string
) {
  const [request] = await db()
    .insert(supportRequests)
    .values({ userId, subject, message })
    .returning({ id: supportRequests.id });
  if (!request) throw new PublicError('Your question could not be sent.');
  return request;
}

export async function insertSupportReply(requestId: string, message: string) {
  const database = db();
  const [reply] = await database
    .insert(supportReplies)
    .select(
      database
        .select({
          id: sql<string>`gen_random_uuid()`.as('id'),
          requestId: supportRequests.id,
          message: sql<string>`${message}`.as('message'),
          createdAt: sql<Date>`now()`.as('created_at'),
        })
        .from(supportRequests)
        .where(
          and(
            eq(supportRequests.id, requestId),
            isNull(supportRequests.archivedAt)
          )
        )
    )
    .returning({
      id: supportReplies.id,
      requestId: supportReplies.requestId,
      message: supportReplies.message,
      createdAt: supportReplies.createdAt,
    });
  if (!reply)
    throw new PublicError('This request is closed or no longer exists.');
  return reply;
}

export async function updateSupportArchive(
  requestId: string,
  archived: boolean
) {
  const [request] = await db()
    .update(supportRequests)
    .set({ archivedAt: archived ? new Date() : null })
    .where(eq(supportRequests.id, requestId))
    .returning({
      id: supportRequests.id,
      archivedAt: supportRequests.archivedAt,
    });
  if (!request) throw new PublicError('This request no longer exists.');
  return request;
}

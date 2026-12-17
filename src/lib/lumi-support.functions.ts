import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

import { trackServer } from '@/lib/analytics.server';
import { requireUser } from '@/lib/auth.server';
import {
  supportArchiveInput,
  supportReplyInput,
  supportRequestInput,
} from '@/lib/lumi-support';
import {
  insertSupportReply,
  insertSupportRequest,
  readSupportThreads,
  updateSupportArchive,
} from '@/lib/lumi-support.server';
import { requireOwner } from '@/lib/owner.server';

export const getMySupport = createServerFn({ method: 'GET' }).handler(
  async () => {
    const user = await requireUser();
    return readSupportThreads(user.id);
  }
);

export const getSupportInbox = createServerFn({ method: 'GET' }).handler(
  async () => {
    await requireOwner();
    return readSupportThreads();
  }
);

export const sendSupportRequest = createServerFn({ method: 'POST' })
  .validator(supportRequestInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    const request = await insertSupportRequest(
      user.id,
      data.subject,
      data.message
    );
    await trackServer(user.id, 'support_request_sent', {});
    return request;
  });

export const sendSupportReply = createServerFn({ method: 'POST' })
  .validator(supportReplyInput)
  .handler(async ({ data }) => {
    await requireOwner();
    return insertSupportReply(data.requestId, data.message);
  });

export const setSupportArchived = createServerFn({ method: 'POST' })
  .validator(supportArchiveInput)
  .handler(async ({ data }) => {
    await requireOwner();
    return updateSupportArchive(data.requestId, data.archived);
  });

export const mySupportQuery = queryOptions({
  queryKey: ['my-support'],
  queryFn: () => getMySupport(),
});

export const supportInboxQuery = queryOptions({
  queryKey: ['support-inbox'],
  queryFn: () => getSupportInbox(),
});

export type SupportThread = Awaited<ReturnType<typeof getMySupport>>[number];

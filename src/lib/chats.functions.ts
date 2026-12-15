import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { requireUser } from '@/lib/auth.server';
import {
  deleteChat,
  listChats,
  openChat,
  stopAgentTurn,
} from '@/lib/capabilities.server';

// The signed-in person's chats with an AI agent (<AgentChat> uses these): theirs only, from the session.
const agent = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const chat = z.string().regex(/^[a-z][a-z0-9_]{0,63}:[A-Za-z0-9_-]{1,64}$/);

export const myChats = createServerFn({ method: 'GET' })
  .validator(z.object({ agent }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    return listChats(data.agent, { userId: user.id });
  });

export const myChat = createServerFn({ method: 'GET' })
  .validator(z.object({ chat }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    const found = await openChat(data.chat, { userId: user.id });
    // Shown, never sent back as is: each argument as text, so the answer is plain data.
    const approval = found.approval && {
      runId: found.approval.runId,
      actions: found.approval.actions.map((a) => ({
        id: a.id,
        tool: a.tool,
        external: a.external,
        args: Object.fromEntries(
          Object.entries(a.args).map(([k, v]) => [
            k,
            typeof v === 'string' ? v : JSON.stringify(v),
          ])
        ),
      })),
    };
    return { messages: found.messages, approval, running: found.running };
  });

export const forgetChat = createServerFn({ method: 'POST' })
  .validator(z.object({ chat }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    await deleteChat(data.chat, { userId: user.id });
    return { deleted: true };
  });

// Stop: ends the turn on the service (closing the page no longer does), keeping what it wrote.
export const stopChatTurn = createServerFn({ method: 'POST' })
  .validator(z.object({ chat, runId: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    await stopAgentTurn(data.runId, { userId: user.id, session: data.chat });
    return { stopped: true };
  });

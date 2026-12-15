import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

import { requireUser } from '@/lib/auth.server';
import { SSE_HEADERS } from '@/lib/agent-stream';
import { resumeAgentTurn, streamAgentTurn } from '@/lib/capabilities.server';
import { PublicError } from '@/lib/public-error';

// The browser's end of an AI agent chat (<AgentChat>): one turn, relayed from Agno as server-sent events
// the moment each is written, or (`resume`) a turn still going in a reopened chat, from its start. Always the
// person from the session; the agent and chat come from the page, checked here.
// Part of every app with an AI agent: keep it as it is.
const ref = z.string().regex(/^[a-z][a-z0-9_]{0,63}@\d+$/);
const chat = z.string().regex(/^[a-z][a-z0-9_]{0,63}:[A-Za-z0-9_-]{1,64}$/);
const runId = z.string().min(1).max(200);
// Only the run's id: what it waits on is read from the chat itself.
const request = z.object({ runId });
// The person's uploads attached to the message (uploadFile's fileIds): the service checks they're theirs.
const files = z
  .array(z.string().regex(/^file_[A-Za-z0-9_-]{22}$/))
  .max(10)
  .optional();
const body = z.union([
  z.object({ agent: ref, chat, message: z.string().min(1).max(4000), files }),
  z.object({ agent: ref, chat, resume: runId }),
  z.object({
    agent: ref,
    chat,
    request,
    approve: z.record(z.string(), z.boolean()),
  }),
]);

export const Route = createFileRoute('/api/agent-chat')({
  server: {
    handlers: {
      POST: async ({ request: incoming }) => {
        const user = await requireUser().catch(() => null);
        if (!user)
          return Response.json(
            { message: 'Sign in to continue.' },
            { status: 401 }
          );
        const parsed = body.safeParse(await incoming.json().catch(() => null));
        if (!parsed.success)
          return Response.json({ message: 'Invalid message' }, { status: 400 });
        const { agent, chat: session } = parsed.data;
        if (!session.startsWith(`${agent.split('@')[0]}:`))
          return Response.json({ message: 'Invalid chat' }, { status: 400 });
        const data = parsed.data;
        try {
          return await relay(data, {
            userId: user.id,
            session,
            name: user.name,
          });
        } catch (error) {
          // The service refused the turn (it logged why): the page says it didn't work, nothing more.
          if (!(error instanceof PublicError)) throw error;
          return Response.json({ message: error.message }, { status: 502 });
        }
      },
    },
  },
});

async function relay(
  data: z.infer<typeof body>,
  {
    userId,
    session,
    name,
  }: { userId: string; session: string; name?: string | null }
): Promise<Response> {
  const { agent } = data;
  const options = { userId, session, firstName: name?.split(' ')[0] };
  if ('resume' in data) {
    // Only a turn in this person's own chat: the service looks for it in that chat alone.
    const stream = await resumeAgentTurn(agent, data.resume, options);
    return new Response(stream, { headers: SSE_HEADERS });
  }
  const turn =
    'message' in data
      ? { message: data.message, files: data.files }
      : { request: data.request, approve: data.approve };
  const stream = await streamAgentTurn(agent, turn, options);
  return new Response(stream, { headers: SSE_HEADERS });
}

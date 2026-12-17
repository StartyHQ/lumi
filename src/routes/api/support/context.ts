import { createFileRoute } from '@tanstack/react-router';

import { supportContext } from '@/lib/support-context.server';
import { verifiedSupportAsk } from '@/lib/support.server';

export const Route = createFileRoute('/api/support/context')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ask = await verifiedSupportAsk(request);
        if (ask instanceof Response) return ask;
        const answer = await supportContext(ask);
        if (!answer) {
          return Response.json(
            {
              error: {
                code: 'NOT_FOUND',
                message: 'Nothing for this customer.',
              },
            },
            { status: 404 }
          );
        }
        return Response.json(answer, {
          headers: { 'Cache-Control': 'no-store' },
        });
      },
    },
  },
});

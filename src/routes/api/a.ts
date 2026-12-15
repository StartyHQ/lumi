import { createFileRoute } from '@tanstack/react-router';

import { relay } from '@/lib/analytics.server';

export const Route = createFileRoute('/api/a')({
  server: {
    handlers: {
      POST: ({ request }) => relay(request),
    },
  },
});

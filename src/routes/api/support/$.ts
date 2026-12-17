import { createFileRoute } from '@tanstack/react-router';

import { supportRelay } from '@/lib/support.server';

export const Route = createFileRoute('/api/support/$')({
  server: {
    handlers: {
      GET: ({ request, params }) => supportRelay(request, params._splat ?? ''),
      POST: ({ request, params }) => supportRelay(request, params._splat ?? ''),
    },
  },
});

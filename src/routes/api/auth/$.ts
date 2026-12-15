import { createFileRoute } from '@tanstack/react-router';

import { authProxy } from '@/lib/auth.server';

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request, params }) => authProxy(request, params._splat ?? ''),
      POST: ({ request, params }) => authProxy(request, params._splat ?? ''),
    },
  },
});

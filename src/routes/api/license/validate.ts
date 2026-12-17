import { createFileRoute } from '@tanstack/react-router';

import { validateLicenseKey } from '@/lib/lumi-licenses.server';

export const Route = createFileRoute('/api/license/validate')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = request.headers
          .get('Authorization')
          ?.match(/^Bearer (.{1,110})$/i)?.[1];
        const headers = { 'Cache-Control': 'no-store' };
        if (!key) return Response.json({ valid: false }, { headers });
        try {
          return Response.json(await validateLicenseKey(key), { headers });
        } catch {
          return Response.json(
            { error: 'License verification is temporarily unavailable.' },
            { status: 503, headers }
          );
        }
      },
    },
  },
});

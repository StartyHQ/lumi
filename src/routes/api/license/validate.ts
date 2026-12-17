import { createFileRoute } from '@tanstack/react-router';

import {
  allowLicenseVerification,
  validateLicenseKey,
} from '@/lib/lumi-licenses.server';

export const Route = createFileRoute('/api/license/validate')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const headers = { 'Cache-Control': 'no-store' };
        try {
          if (!(await allowLicenseVerification(request))) {
            return Response.json(
              {
                error: 'Too many verification requests. Try again in a minute.',
              },
              { status: 429, headers: { ...headers, 'Retry-After': '60' } }
            );
          }
          const key = request.headers
            .get('Authorization')
            ?.match(/^Bearer (.{1,110})$/i)?.[1];
          if (!key) return Response.json({ valid: false }, { headers });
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

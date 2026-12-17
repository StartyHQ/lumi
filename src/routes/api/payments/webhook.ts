import { createFileRoute } from '@tanstack/react-router';

import { handlePaymentsEvent } from '@/lib/billing.server';
import { verifyPaymentsWebhook } from '@/lib/payments.server';

// Copied from the payments skill: never edit. Starty sends the app's payment events here.
export const Route = createFileRoute('/api/payments/webhook')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const event = await verifyPaymentsWebhook(request).catch(() => null);
        if (!event) return Response.json({ received: false }, { status: 400 });
        await handlePaymentsEvent(event);
        return Response.json({ received: true });
      },
    },
  },
});

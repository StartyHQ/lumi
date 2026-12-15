import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';

import { CONNECTED_MESSAGE } from '@/hooks/use-connectors';

// Where an account's sign-in comes back to (src/lib/connectors.functions.ts sends it here): tells
// the page that opened it, then closes, or (same tab) goes back to that page, which sees
// ?connected= and carries on. Part of every app: harmless while no AI feature uses an account.
// Keep it as it is.
export const Route = createFileRoute('/connected')({
  head: () => ({
    meta: [
      { title: 'Account connected' },
      { name: 'description', content: 'Taking you back to the app.' },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: Connected,
});

function Connected() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const toolkit = params.get('toolkit') ?? '';
    const to = params.get('to') ?? '/';
    if (window.opener) {
      window.opener.postMessage(
        { type: CONNECTED_MESSAGE, toolkit },
        window.location.origin
      );
      window.close();
    }
    const back = new URL(
      /^\/(?![/\\])/.test(to) ? to : '/',
      window.location.origin
    );
    back.searchParams.set('connected', toolkit);
    window.location.replace(back);
  }, []);
  return (
    <main className="flex min-h-svh items-center justify-center px-6">
      <h1 className="text-lg text-muted-foreground">
        Connecting your account…
      </h1>
    </main>
  );
}

import {
  createFileRoute,
  useLoaderData,
  useNavigate,
} from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { toast } from '@/components/ui/toast';
import { useSignInChange } from '@/hooks/use-sign-in-change';
import {
  authClient,
  authErrorMessage,
  GOOGLE_FAILED,
  googleError,
  ownPath,
} from '@/lib/auth-client';
import { takeMarketingChoice } from '@/lib/marketing-choice';

// Where Google sign-in comes back to (signInWithGoogle in src/lib/auth-client.ts). Neon's pop-up in
// the preview's frame lands here too: loading auth-client hands its result back and closes it.
// Part of every app. Keep it as it is.
export const Route = createFileRoute('/auth/callback')({
  head: () => ({
    meta: [{ title: 'Signing in' }, { name: 'robots', content: 'noindex' }],
  }),
  component: AuthCallback,
});

// A session started within this of the account's creation is a new account: both times are the server's.
const NEW_ACCOUNT_MS = 60_000;
// A quick sign-in never flashes the waiting line.
const WAITING_MS = 300;

function AuthCallback() {
  const signInChange = useSignInChange();
  const navigate = useNavigate();
  const links = useLoaderData({ from: '__root__' });
  const started = useRef(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const failed = params.get('error');
    const finishing = !failed && params.has('neon_auth_session_verifier');
    if (finishing) window.setTimeout(() => setWaiting(true), WAITING_MS);
    if (params.has('neon_popup')) return;
    if (failed && window.opener) {
      window.opener.postMessage(
        { type: GOOGLE_FAILED, error: failed },
        window.location.origin
      );
      window.close();
      return;
    }
    const next = ownPath(params.get('next'));
    const back = ownPath(params.get('back'));

    const leave = (failure: unknown) => {
      // A sign-up that didn't finish carries its marketing choice to no later one.
      takeMarketingChoice();
      toast.add({ title: authErrorMessage(failure), type: 'error' });
      return navigate({ href: back, replace: true }).catch(() =>
        window.location.replace(back)
      );
    };
    if (!finishing) {
      void leave(googleError(failed ?? 'access_denied'));
      return;
    }

    const finish = async () => {
      // The session is made in this window, from the verifier in its address.
      const { data } = await authClient
        .getSession({ query: { disableCookieCache: 'true' } })
        .catch(() => ({ data: null }));
      if (!data?.user) return leave(googleError('access_denied'));
      const { createdAt } = data.user;
      const age =
        new Date(data.session.createdAt).getTime() -
        new Date(createdAt).getTime();
      const created = age < NEW_ACCOUNT_MS;
      // What the sign-up screen's marketing box said before Google (AuthFlow keeps it in this
      // tab): a new account's choice, and nobody else's.
      const marketing = takeMarketingChoice();
      // Who is signed in comes from the server, which alone knows whether they own the app.
      await signInChange(created ? 'signed_up' : 'signed_in', undefined, {
        marketing: created ? marketing : undefined,
      });
      await navigate({ href: next, replace: true });
    };
    void finish().catch(leave);
  }, [navigate, signInChange]);

  return (
    <main className="grid min-h-svh place-items-center bg-background px-6 text-foreground">
      {waiting ? (
        <div
          role="status"
          className="flex flex-col items-center gap-4 text-sm text-muted-foreground motion-safe:animate-in motion-safe:fade-in"
        >
          <img
            src={links?.icon ?? '/favicon.svg'}
            alt=""
            className="size-10 rounded-lg"
          />
          Signing you in…
        </div>
      ) : null}
    </main>
  );
}

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

import { checkViewer, viewerQueryOptions } from '@/lib/auth.functions';
import { useSignInChange } from '@/hooks/use-sign-in-change';
import { SIGNED_OUT } from '@/lib/public-error';

// How often at most the page asks who is signed in.
const EVERY_MS = 15_000;

// Who is signed in can change away from this page: signed out in another tab, a session that ended,
// cookies cleared. When the person comes back to the tab or opens another page, and right away when the
// server refuses a call as signed out, ask again, and if it's someone else (or nobody) do what a sign-in
// change does: forget what was loaded and update the page.
// __root.tsx calls it once. Part of every app: keep it as it is.
export function useViewerCheck() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const signInChange = useSignInChange();
  const change = useRef(signInChange);
  const last = useRef(0);
  const running = useRef(false);

  useEffect(() => {
    change.current = signInChange;
  });

  useEffect(() => {
    // The page has just loaded who is signed in.
    last.current = Date.now();
    const check = async ({ wait = true } = {}) => {
      if (running.current || (wait && Date.now() - last.current < EVERY_MS))
        return;
      running.current = true;
      last.current = Date.now();
      try {
        const now = await checkViewer();
        if (!now.known) return;
        const shown = queryClient.getQueryData(viewerQueryOptions.queryKey);
        if ((shown?.id ?? null) === (now.viewer?.id ?? null)) return;
        await change.current(null, undefined, {
          viewer: now.viewer ?? undefined,
        });
      } catch {
        // Offline: the next check tries again.
      } finally {
        running.current = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    const onSignedOut = () => void check({ wait: false });
    window.addEventListener('focus', onVisible);
    window.addEventListener(SIGNED_OUT, onSignedOut);
    document.addEventListener('visibilitychange', onVisible);
    const leave = router.subscribe('onResolved', () => void check());
    return () => {
      window.removeEventListener('focus', onVisible);
      window.removeEventListener(SIGNED_OUT, onSignedOut);
      document.removeEventListener('visibilitychange', onVisible);
      leave();
    };
  }, [queryClient, router]);
}

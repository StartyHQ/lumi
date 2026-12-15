import { useRouteContext, useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

import { forget, identify, pageview, startAnalytics } from '@/lib/analytics';

// Counts page visits and follows who is signed in. Mounted once, in RootLayout.
export function useAnalytics() {
  const router = useRouter();
  const { viewer, privacy } = useRouteContext({ from: '__root__' });
  const signedIn = useRef<string | null>(null);

  useEffect(() => {
    startAnalytics({ askFirst: privacy.askFirst });
    let path = router.state.location.pathname;
    pageview();
    // Signing in refreshes the page's data without moving: that's not a visit.
    return router.subscribe('onResolved', ({ toLocation }) => {
      if (toLocation.pathname === path) return;
      path = toLocation.pathname;
      pageview();
    });
  }, [router, privacy.askFirst]);

  const userId = viewer?.id ?? null;
  useEffect(() => {
    if (userId) identify(userId);
    else if (signedIn.current) forget();
    signedIn.current = userId;
  }, [userId]);
}

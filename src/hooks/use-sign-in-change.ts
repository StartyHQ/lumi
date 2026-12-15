import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';

import { flush, pageContext, trackSignIn } from '@/lib/analytics';
import type { SignInEvent } from '@/lib/analytics-events';
import { viewerQueryOptions, type Viewer } from '@/lib/auth.functions';
import { syncContact } from '@/lib/contacts.functions';
import {
  takeMarketingChoice,
  type MarketingChoice,
} from '@/lib/marketing-choice';

// Call after every sign-in change. A sign-up passes the person's <MarketingConsent /> choice as
// { marketing }; so does an older sign-up's code step, which calls it with a null event.
export function useSignInChange(): (
  event: SignInEvent | null,
  to?: string,
  options?: { marketing?: MarketingChoice; viewer?: Viewer }
) => Promise<void> {
  const router = useRouter();
  const queryClient = useQueryClient();
  return async (event, to, options) => {
    // The choice a sign-up kept before Google's redirect goes with the sign-up that comes back, and
    // with no other change. /auth/callback passes it itself; one made before it did doesn't.
    const kept = takeMarketingChoice();
    const marketing =
      options?.marketing ?? (event === 'signed_up' ? kept : undefined);
    // A sign-up is counted by the server (syncContact), once the address is confirmed.
    if (event && event !== 'signed_up') trackSignIn(event);
    const source =
      event === 'signed_up' || (event === null && marketing)
        ? 'signup'
        : event === 'signed_in'
          ? 'signin'
          : null;
    // The person's marketing contact; never holds up the page.
    if (source) {
      void syncContact({
        data: {
          source,
          marketing,
          timezone: browserTimezone(),
          page: source === 'signup' ? pageContext() : undefined,
        },
      }).catch(() => undefined);
    }
    // Sent while it still belongs to the person signing out.
    if (event === 'signed_out') await flush();
    // Everything cached so far was loaded for the previous person, or for nobody.
    queryClient.removeQueries();
    // Skips the server's own check, so only for a person whose email is confirmed (as getViewer requires).
    if (options?.viewer)
      queryClient.setQueryData(viewerQueryOptions.queryKey, options.viewer);
    await (to ? router.navigate({ href: to }) : router.invalidate());
  };
}

function browserTimezone(): string | undefined {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return timezone && timezone.length <= 64 ? timezone : undefined;
  } catch {
    return undefined;
  }
}

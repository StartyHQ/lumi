import { createFileRoute, redirect } from '@tanstack/react-router';

import { LumiAuthPage } from '@/components/lumi-auth-page';
import { ownPath } from '@/lib/auth-client';
import { lastSignInMethod } from '@/lib/lumi-account.functions';

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search): { next?: string } => ({
    next: typeof search.next === 'string' ? search.next : undefined,
  }),
  beforeLoad: ({ context, search }) => {
    if (context.viewer)
      throw redirect({ href: ownPath(search.next ?? '/licenses') });
  },
  loader: () => lastSignInMethod(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({
    meta: [
      { title: 'Sign in | Lumi' },
      {
        name: 'description',
        content:
          'Sign in to find your Lumi for Windows license, check when your free trial ends, or copy a lifetime license key you have already purchased.',
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: SignIn,
});

function SignIn() {
  return (
    <LumiAuthPage
      start="sign-in"
      lastMethod={Route.useLoaderData()}
      next={Route.useSearch().next ?? '/licenses'}
    />
  );
}

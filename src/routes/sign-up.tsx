import { createFileRoute, redirect } from '@tanstack/react-router';

import { LumiAuthPage } from '@/components/lumi-auth-page';
import { ownPath } from '@/lib/auth-client';

export const Route = createFileRoute('/sign-up')({
  validateSearch: (search): { next?: string } => ({
    next: typeof search.next === 'string' ? search.next : undefined,
  }),
  beforeLoad: ({ context, search }) => {
    if (context.viewer)
      throw redirect({ href: ownPath(search.next ?? '/licenses') });
  },
  head: () => ({
    meta: [
      { title: 'Get your license | Lumi' },
      {
        name: 'description',
        content:
          'Make a Lumi account to keep your Windows license keys in one place, start a free three-day trial, or get a lifetime license with one payment.',
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: SignUp,
});

function SignUp() {
  return (
    <LumiAuthPage
      start="sign-up"
      next={Route.useSearch().next ?? '/licenses'}
    />
  );
}

import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { cn } from 'cn';

import { LumiFrame } from '@/components/lumi-frame';
import { LumiLicenseCard } from '@/components/lumi-license-card';
import { Reveal } from '@/components/reveal';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { checkoutLicenseResult } from '@/lib/lumi-licenses.functions';

export const Route = createFileRoute('/checkout/success')({
  validateSearch: (search): { session_id?: string } => ({
    session_id:
      typeof search.session_id === 'string' &&
      /^cs_[a-zA-Z0-9_]{8,200}$/.test(search.session_id)
        ? search.session_id
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ sessionId: search.session_id }),
  beforeLoad: ({ context, location }) => {
    if (!context.viewer)
      throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  loader: ({ deps }) =>
    deps.sessionId ? checkoutLicenseResult({ data: deps.sessionId }) : null,
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({
    meta: [
      { title: 'Checkout result | Lumi' },
      {
        name: 'description',
        content:
          'See whether your Lumi for Windows payment went through and copy the new lifetime license key once your purchase has been confirmed.',
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  pendingComponent: CheckoutPending,
  component: CheckoutSuccess,
});

function CheckoutPending() {
  return (
    <LumiFrame account>
      <main
        aria-busy="true"
        aria-label="Checkout result"
        className="mx-auto w-full max-w-4xl flex-1 px-5 py-12 sm:px-6"
      >
        <Skeleton className="h-12 w-64" />
        <Skeleton className="mt-3 h-5 w-52" />
        <Skeleton className="mt-9 h-48 w-full rounded-lumi-panel" />
      </main>
    </LumiFrame>
  );
}

function CheckoutSuccess() {
  const result = Route.useLoaderData();
  const premium = result?.premium;
  const pending = result?.status === 'pending';
  const missing = !result || result.status === 'missing';
  return (
    <LumiFrame account>
      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-12 sm:px-6 sm:py-16">
        <Reveal>
          <h1 className="font-heading text-4xl font-semibold tracking-tight sm:text-5xl">
            {premium?.revoked
              ? 'Your lifetime key was revoked'
              : premium
                ? 'Your lifetime license is ready'
                : pending
                  ? 'Confirming your payment'
                  : missing
                    ? 'Checkout not found'
                    : 'Payment not completed'}
          </h1>
          <p className="mt-3 text-muted-foreground">
            {premium?.revoked
              ? 'Your purchase is confirmed, but the revoked key no longer unlocks Lumi.'
              : premium
                ? 'Your purchase is confirmed and your key is saved in My licenses.'
                : pending
                  ? 'Your key will appear in My licenses once payment is confirmed.'
                  : missing
                    ? 'This checkout couldn’t be found for your account.'
                    : 'No key was issued for this checkout.'}
          </p>
        </Reveal>
        {premium && (
          <div className="mt-8">
            <LumiLicenseCard license={premium} />
          </div>
        )}
        <Link
          to="/licenses"
          className={cn(
            buttonVariants({ size: 'xl', variant: 'outline' }),
            'mt-7'
          )}
        >
          My licenses
        </Link>
      </main>
    </LumiFrame>
  );
}

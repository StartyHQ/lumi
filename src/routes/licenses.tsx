// Each person's own: only the verified account holder can read or issue their keys.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { KeyRound, Timer } from 'lucide-react';

import { LumiCheckoutButton } from '@/components/lumi-checkout-button';
import { LumiFrame } from '@/components/lumi-frame';
import { LumiLicenseCard } from '@/components/lumi-license-card';
import { Reveal } from '@/components/reveal';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import {
  issueTrialLicense,
  licensesQuery,
} from '@/lib/lumi-licenses.functions';
import { PRICE } from '@/lib/lumi-offer';
import { errorMessage } from '@/lib/public-error';

export const Route = createFileRoute('/licenses')({
  beforeLoad: ({ context, location }) => {
    if (!context.viewer)
      throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  loader: ({ context }) =>
    context.queryClient.fetchQuery({ ...licensesQuery, staleTime: 0 }),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({
    meta: [
      { title: 'My licenses | Lumi' },
      {
        name: 'description',
        content:
          'Find and copy your Lumi for Windows license keys, issue a free three-day trial, and check the status of your lifetime license in one place.',
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  pendingComponent: LicensesPending,
  component: LicensesPage,
});

function LicensesPending() {
  return (
    <LumiFrame account>
      <main
        aria-busy="true"
        aria-label="My licenses"
        className="mx-auto w-full max-w-4xl flex-1 px-5 py-12 sm:px-6"
      >
        <Skeleton className="h-12 w-52" />
        <Skeleton className="mt-3 h-5 w-64" />
        <Skeleton className="mt-9 h-52 w-full rounded-lumi-panel" />
      </main>
    </LumiFrame>
  );
}

function LicensesPage() {
  const { data } = useSuspenseQuery(licensesQuery);
  const client = useQueryClient();
  const issue = useMutation({
    mutationFn: () => issueTrialLicense(),
    onSuccess: (trial) => {
      client.setQueryData(licensesQuery.queryKey, (old) => ({
        premium: old?.premium ?? null,
        trial,
      }));
      toast.add({ type: 'success', title: 'Your trial key is ready' });
    },
  });
  return (
    <LumiFrame account>
      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-12 sm:px-6 sm:py-16">
        <Reveal>
          <h1 className="font-heading text-4xl font-semibold tracking-tight sm:text-5xl">
            My licenses
          </h1>
          <p className="mt-3 text-muted-foreground">
            {data.premium || data.trial
              ? 'Find your Lumi keys and check their status.'
              : 'You don’t have a Lumi license yet.'}
          </p>
        </Reveal>
        <div className="mt-9 grid gap-5">
          {data.premium && <LumiLicenseCard license={data.premium} />}
          {data.trial ? (
            <div
              className={
                issue.isSuccess ? 'motion-safe:animate-change' : undefined
              }
            >
              <LumiLicenseCard license={data.trial} />
            </div>
          ) : (
            !data.premium && (
              <section className="rounded-lumi-panel border bg-card p-6 sm:p-8">
                <h2 className="flex items-center gap-3 font-heading text-xl font-semibold">
                  <Timer className="size-5 text-lumi-blue" /> Free trial
                </h2>
                <p className="mt-3 text-muted-foreground">
                  Your 3 days begin when you issue the key. No payment details
                  needed.
                </p>
                <div className="mt-5">
                  <Button
                    size="xl"
                    loading={issue.isPending}
                    onClick={() => issue.mutate()}
                  >
                    Issue trial key
                  </Button>
                </div>
                {issue.isError && (
                  <p role="alert" className="mt-3 text-sm text-destructive">
                    {errorMessage(issue.error)}
                  </p>
                )}
              </section>
            )
          )}
          {!data.premium && (
            <section
              id="lifetime"
              className="grid scroll-mt-6 items-center gap-5 rounded-lumi-panel border bg-card p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:p-8"
            >
              <div>
                <h2 className="flex items-center gap-3 font-heading text-xl font-semibold">
                  <KeyRound className="size-5 text-lumi-blue" /> Lifetime
                  license
                </h2>
                <p className="mt-3 text-muted-foreground">
                  {PRICE} USD, one payment. No expiry.
                </p>
              </div>
              <div>
                <LumiCheckoutButton
                  variant={data.trial ? 'default' : 'outline'}
                />
              </div>
            </section>
          )}
        </div>
      </main>
    </LumiFrame>
  );
}

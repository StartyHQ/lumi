// Each person's own: only the verified account holder can read or revoke their keys.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {
  createFileRoute,
  Link,
  redirect,
  useRouter,
} from '@tanstack/react-router';
import { cn } from 'cn';
import { KeyRound, Timer } from 'lucide-react';
import { useState } from 'react';

import { LumiCheckoutButton } from '@/components/lumi-checkout-button';
import { LumiFrame } from '@/components/lumi-frame';
import { LumiLicenseCard } from '@/components/lumi-license-card';
import { Reveal } from '@/components/reveal';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { licensesQuery, revokeMyLicense } from '@/lib/lumi-licenses.functions';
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
          'Find, copy, or revoke your Lumi for Windows license keys and check the status of your trial and lifetime access.',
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
        className="mx-auto w-full max-w-2xl flex-1 px-5 py-12 sm:px-6"
      >
        <Skeleton className="h-12 w-52" />
        <Skeleton className="mt-3 h-5 w-64" />
        <Skeleton className="mt-8 h-64 w-full rounded-lumi-panel" />
      </main>
    </LumiFrame>
  );
}

function LicensesPage() {
  const { data } = useSuspenseQuery(licensesQuery);
  return (
    <LumiFrame account>
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-12 sm:px-6 sm:py-16">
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
        <div className="mt-8 divide-y overflow-hidden rounded-lumi-panel border bg-card">
          {data.trial ? (
            <LumiLicenseCard
              embedded
              license={data.trial}
              actions={!data.trial.revoked && <RevokeLicense {...data.trial} />}
            />
          ) : (
            <section className="grid items-center gap-4 p-6 min-[360px]:grid-cols-[minmax(0,1fr)_auto] sm:gap-8 sm:p-8">
              <div>
                <h2 className="flex items-center gap-3 font-heading text-xl font-semibold">
                  <Timer
                    aria-hidden
                    className="size-5 shrink-0 text-lumi-blue"
                  />
                  Trial license
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  {data.premium
                    ? 'Your lifetime license already includes access.'
                    : 'Starts when you select the trial offer on the homepage. No card needed.'}
                </p>
              </div>
              {!data.premium && (
                <div className="grid w-fit gap-2">
                  <p className="text-lg font-semibold whitespace-nowrap sm:text-xl">
                    3 days free
                  </p>
                  <Link
                    to="/"
                    hash="trial-offer"
                    preload={false}
                    className={cn(buttonVariants({ size: 'lg' }), 'w-full')}
                  >
                    Activate
                  </Link>
                </div>
              )}
            </section>
          )}
          {data.premium ? (
            <LumiLicenseCard
              embedded
              license={data.premium}
              actions={
                !data.premium.revoked && <RevokeLicense {...data.premium} />
              }
            />
          ) : (
            <section
              id="lifetime"
              className="grid scroll-mt-6 items-center gap-5 p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:p-8"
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
        <section className="mt-8 border-t pt-6">
          <h2 className="font-heading text-lg font-semibold">
            Using Lumi on Windows
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Select <strong>Copy key</strong> next to your active license. Open
            Lumi on Windows and paste it into the <strong>License key</strong>{' '}
            field when the app asks you to activate.
          </p>
        </section>
      </main>
    </LumiFrame>
  );
}

function RevokeLicense({
  id,
  kind,
  active,
}: {
  id: string;
  kind: 'trial' | 'premium';
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const router = useRouter();
  const revoke = useMutation({
    mutationFn: () => revokeMyLicense({ data: id }),
    onSuccess: () => {
      setOpen(false);
      client.setQueryData(licensesQuery.queryKey, (old) => {
        if (!old) return old;
        const license = old[kind];
        return license
          ? {
              ...old,
              [kind]: { ...license, active: false, revoked: true, key: null },
            }
          : old;
      });
      void router.invalidate();
      toast.add({ title: 'License key revoked', type: 'success' });
    },
  });
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
      <p className="text-sm text-muted-foreground">
        Revoking a key is permanent.
      </p>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (revoke.isPending) return;
          if (next) revoke.reset();
          setOpen(next);
        }}
      >
        <AlertDialogTrigger
          render={<Button variant="ghost" className="text-destructive" />}
        >
          Revoke key
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Revoke this {kind === 'trial' ? 'trial' : 'lifetime'} key?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {active
                ? 'This key will stop working on every device. '
                : 'This expired key will be marked revoked. '}
              {kind === 'trial'
                ? 'You won’t get another free trial on this account.'
                : 'This does not refund your purchase or issue a replacement key.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {revoke.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(revoke.error)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoke.isPending}>
              Keep key
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              loading={revoke.isPending}
              onClick={() => revoke.mutate()}
            >
              Revoke key permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

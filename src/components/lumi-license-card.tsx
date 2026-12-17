import { ClientOnly } from '@tanstack/react-router';
import { cn } from 'cn';
import { Copy, KeyRound, Timer } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';

type License = {
  kind: 'trial' | 'premium';
  key: string | null;
  revoked: boolean;
  active: boolean;
  expiresAt: string | null;
};

export function LumiLicenseCard({
  license,
  embedded,
  actions,
}: {
  license: License;
  embedded?: boolean;
  actions?: ReactNode;
}) {
  const trial = license.kind === 'trial';
  const expiresAt = license.expiresAt;
  const key = license.key;
  return (
    <section
      className={cn(
        'p-6 sm:p-8',
        !embedded && 'rounded-lumi-panel border bg-card'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="inline-flex items-center gap-3 font-heading text-xl font-semibold">
          {trial ? (
            <Timer className="size-5 text-lumi-blue" />
          ) : (
            <KeyRound className="size-5 text-lumi-blue" />
          )}
          {trial ? 'Free trial' : 'Lifetime license'}
        </h2>
        <span
          className={
            license.active
              ? 'text-sm font-medium text-lumi-blue'
              : 'text-sm text-muted-foreground'
          }
        >
          {license.revoked ? 'Revoked' : license.active ? 'Active' : 'Expired'}
        </span>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        {license.revoked ? (
          'This key no longer unlocks Lumi.'
        ) : expiresAt ? (
          <>
            {license.active ? 'Expires ' : 'Ended '}
            <time dateTime={expiresAt}>
              <ClientOnly
                fallback={
                  <>
                    {new Intl.DateTimeFormat('en', {
                      dateStyle: 'medium',
                      timeZone: 'UTC',
                    }).format(new Date(expiresAt))}
                  </>
                }
              >
                {new Intl.DateTimeFormat('en', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(expiresAt))}
              </ClientOnly>
            </time>
          </>
        ) : (
          'Paid once. Your premium key doesn’t expire.'
        )}
      </p>
      {key && (
        <div className="mt-6">
          <label
            htmlFor={`key-${license.kind}`}
            className="text-sm font-medium"
          >
            License key
          </label>
          <div className="mt-2 grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Input
              id={`key-${license.kind}`}
              readOnly
              spellCheck={false}
              className="min-h-10 font-mono"
              value={key}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              size="lg"
              variant="outline"
              onClick={() => {
                void navigator.clipboard
                  .writeText(key)
                  .then(() => {
                    toast.add({ type: 'success', title: 'License key copied' });
                  })
                  .catch(() => {
                    toast.add({
                      type: 'error',
                      title:
                        'Couldn’t copy. Select the license key and copy it manually.',
                    });
                  });
              }}
            >
              <Copy aria-hidden /> Copy key
            </Button>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Keep this key private.
          </p>
        </div>
      )}
      {actions}
    </section>
  );
}

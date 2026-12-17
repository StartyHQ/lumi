import { useRouteContext, Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { Button, buttonVariants } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { startLumiCheckout } from '@/lib/lumi-licenses.functions';
import { openStripePage } from '@/lib/open-stripe-page';
import { errorMessage } from '@/lib/public-error';

export function LumiCheckoutButton({
  size = 'xl',
  variant = 'default',
  label = 'Buy lifetime license',
  describedBy,
}: {
  size?: 'lg' | 'xl';
  variant?: 'default' | 'outline';
  label?: ReactNode;
  describedBy?: string;
}) {
  const { viewer } = useRouteContext({ from: '__root__' });
  const [busy, setBusy] = useState(false);
  if (!viewer) {
    return (
      <Link
        to="/sign-up"
        search={{ next: '/licenses#lifetime' }}
        className={buttonVariants({ size, variant })}
        aria-describedby={describedBy}
      >
        {label}
      </Link>
    );
  }
  return (
    <Button
      size={size}
      variant={variant}
      loading={busy}
      aria-describedby={describedBy}
      onClick={() => {
        setBusy(true);
        void openStripePage(() => startLumiCheckout())
          .catch((error: unknown) =>
            toast.add({ type: 'error', title: errorMessage(error) })
          )
          .finally(() => setBusy(false));
      }}
    >
      {label}
    </Button>
  );
}

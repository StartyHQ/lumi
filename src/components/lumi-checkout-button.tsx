import { useRouteContext, Link } from '@tanstack/react-router';
import { useState } from 'react';

import { Button, buttonVariants } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { startLumiCheckout } from '@/lib/lumi-licenses.functions';
import { openStripePage } from '@/lib/open-stripe-page';
import { errorMessage } from '@/lib/public-error';

export function LumiCheckoutButton({
  variant = 'default',
  label = 'Buy lifetime license',
}: {
  variant?: 'default' | 'outline';
  label?: string;
}) {
  const { viewer } = useRouteContext({ from: '__root__' });
  const [busy, setBusy] = useState(false);
  if (!viewer) {
    return (
      <Link
        to="/sign-up"
        search={{ next: '/licenses#lifetime' }}
        className={buttonVariants({ size: 'xl', variant })}
      >
        {label}
      </Link>
    );
  }
  return (
    <Button
      size="xl"
      variant={variant}
      loading={busy}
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

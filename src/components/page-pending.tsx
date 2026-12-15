import type { ReactNode } from 'react';
import { cn } from 'cn';

import { Spinner } from '@/components/ui/spinner';
import { usePagePending } from '@/hooks/use-page-pending';

// The loading cues other than RouteProgress: an app uses the one `loading-look` dealt it.

function PendingMark({ children }: { children: ReactNode }) {
  const pending = usePagePending();
  return (
    <span
      data-pending={pending || undefined}
      className="inline-flex transition-opacity duration-(--change-duration) motion-safe:data-pending:animate-[pending_1.6s_var(--ease-reveal)_150ms_infinite] motion-reduce:data-pending:opacity-60 motion-reduce:data-pending:delay-150"
    >
      {children}
    </span>
  );
}

function PendingIcon({ to, children }: { to: string; children: ReactNode }) {
  const pending = usePagePending(to);
  return (
    <span
      data-pending={pending || undefined}
      className="group/pending relative inline-flex shrink-0"
    >
      <span className="inline-flex transition-opacity duration-(--change-duration) group-data-pending/pending:opacity-0 group-data-pending/pending:delay-150">
        {children}
      </span>
      <Spinner
        aria-hidden
        role="presentation"
        className="absolute inset-0 m-auto size-full opacity-0 transition-opacity duration-(--change-duration) group-data-pending/pending:opacity-100 group-data-pending/pending:delay-150 motion-reduce:animate-none"
      />
    </span>
  );
}

function PendingContent({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const pending = usePagePending();
  return (
    <div
      aria-busy={pending || undefined}
      data-pending={pending || undefined}
      className={cn(
        'transition-opacity duration-(--change-duration) data-pending:opacity-60 data-pending:delay-150',
        className
      )}
    >
      {children}
    </div>
  );
}

export { PendingContent, PendingIcon, PendingMark };

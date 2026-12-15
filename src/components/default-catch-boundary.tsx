import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { TriangleAlertIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { PublicError } from '@/lib/public-error';

const GENERIC_ERROR_DESCRIPTION =
  'An unexpected error occurred. Try again in a moment.';

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();

  const description =
    error instanceof PublicError ||
    (import.meta.env.DEV && error instanceof Error)
      ? error.message
      : GENERIC_ERROR_DESCRIPTION;

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TriangleAlertIcon />
          </EmptyMedia>
          <EmptyTitle>Something went wrong</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void router.invalidate()}>Try again</Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}

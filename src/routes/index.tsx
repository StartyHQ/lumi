import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Reveal } from '@/components/reveal';
import { serverTimeQueryOptions } from '@/lib/server-time.functions';

export const Route = createFileRoute('/')({
  loader: ({ context }) =>
    context.queryClient.query({
      ...serverTimeQueryOptions,
      staleTime: (query) => (query.state.isInvalidated ? 0 : 'static'),
    }),
  component: Home,
});

function Home() {
  const { data } = useSuspenseQuery(serverTimeQueryOptions);

  return (
    <div className="flex min-h-svh flex-col">
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 pb-16 text-center">
        <Reveal>
          <h1 className="text-4xl font-semibold tracking-tight text-balance">
            Your app starts here
          </h1>
        </Reveal>
        <Reveal delay={120}>
          <p className="max-w-md text-balance text-muted-foreground">
            Edit{' '}
            <code className="font-mono text-foreground">
              src/routes/index.tsx
            </code>{' '}
            to replace this page.
          </p>
        </Reveal>
        <p className="text-sm text-muted-foreground">
          Server time: {data.time.slice(11, 19)} UTC
        </p>
      </main>
    </div>
  );
}

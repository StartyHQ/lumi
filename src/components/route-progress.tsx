import { usePagePending } from '@/hooks/use-page-pending';

// Shows only after 150 ms, so quick and preloaded page changes show nothing.
function RouteProgress() {
  const pending = usePagePending();

  return (
    <div
      role="progressbar"
      aria-label="Loading page"
      aria-hidden={!pending}
      data-pending={pending || undefined}
      className="pointer-events-none fixed inset-x-0 top-0 z-100 hidden h-0.5 origin-left bg-primary opacity-0 transition-[scale,opacity,display] transition-discrete [transition-delay:0s,var(--change-duration),calc(var(--change-duration)*2)] [transition-duration:var(--change-duration),var(--change-duration),0s] ease-(--ease-reveal) [view-transition-name:route-progress] data-pending:block data-pending:opacity-100 data-pending:[transition-delay:150ms,150ms,0s] data-pending:[transition-duration:5s,0s,0s] motion-safe:data-pending:scale-x-85 data-pending:starting:opacity-0 motion-safe:data-pending:starting:scale-x-0"
    />
  );
}

export { RouteProgress };

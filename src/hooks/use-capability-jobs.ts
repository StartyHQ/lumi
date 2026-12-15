import { useQuery } from '@tanstack/react-query';

import { myCapabilityJobs } from '@/lib/capability-jobs.functions';

// The signed-in person's own runs of one capability ('make_image@1', or 'make_image' for every
// version), newest first: what the page shows again after a reload, a closed tab or in another tab,
// even when it kept no job ids. Asks again while any is still running and stops once all have ended.
// `pending: true` lists only the running ones. Pass null while signed out.
export function useCapabilityJobs(
  capability: string | null,
  { pending }: { pending?: boolean } = {}
) {
  return useQuery({
    queryKey: ['capability-jobs', capability, pending ?? false],
    queryFn: () =>
      myCapabilityJobs({ data: { capability: capability ?? '', pending } }),
    enabled: capability !== null,
    refetchInterval: (query) => {
      const running = (query.state.data ?? []).filter(
        (job) => job.status === 'pending'
      );
      if (!running.length) return false;
      return Math.min(...running.map((job) => job.pollAfterMs));
    },
    refetchIntervalInBackground: true,
  });
}

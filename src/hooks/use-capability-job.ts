import { useQuery } from '@tanstack/react-query';

import { checkCapabilityJob } from '@/lib/capability-jobs.functions';

// Follows a capability started with startCapability until it ends: asks again when the service
// says to, and stops once it's done or failed. Pass null while nothing is running.
export function useCapabilityJob(jobId: string | null) {
  return useQuery({
    queryKey: ['capability-job', jobId],
    queryFn: () => checkCapabilityJob({ data: { jobId: jobId ?? '' } }),
    enabled: jobId !== null,
    refetchInterval: (query) => {
      const job = query.state.data;
      if (!job) return 3000;
      return job.status === 'pending' ? job.pollAfterMs : false;
    },
    refetchIntervalInBackground: true,
  });
}

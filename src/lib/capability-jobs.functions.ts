import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { requireUser } from '@/lib/auth.server';
import {
  capabilityJob,
  capabilityJobs,
  connectPromptOfJob,
  type CapabilityJob,
} from '@/lib/capabilities.server';

// Where a capability started with startCapability is now, for the signed-in person only: the
// service answers only for jobs that person started. Follow it with useCapabilityJob. A run that
// failed for want of the app's own account (a pipeline's, which the owner connects in Starty) comes
// with `notSetUp`: show "This feature isn't set up yet.", never a Connect. Only an older pipeline
// with a step on the person's account comes with `connect` (show "Connect <Name>", then start it
// again).
export const checkCapabilityJob = createServerFn({ method: 'GET' })
  .validator(z.object({ jobId: z.string().min(1).max(100) }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    return viewOf(await capabilityJob(data.jobId, { userId: user.id }));
  });

// The signed-in person's own runs of one capability, newest first (a week of them), each as
// checkCapabilityJob shows it plus its jobId and when it started: what a page shows again after a
// reload or in another tab. Follow them with useCapabilityJobs.
export const myCapabilityJobs = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      capability: z.string().regex(/^[a-z][a-z0-9_]*(@\d+)?$/),
      pending: z.boolean().optional(),
    })
  )
  .handler(async ({ data }) => {
    const user = await requireUser();
    const jobs = await capabilityJobs(data.capability, {
      userId: user.id,
      pending: data.pending,
    });
    return jobs.map((job) => ({
      jobId: job.job_id,
      startedAt: job.created_at,
      ...viewOf(job),
    }));
  });

function viewOf(job: CapabilityJob) {
  const connect = job.status === 'failed' ? connectPromptOfJob(job) : null;
  return {
    status: job.status,
    stage: job.stage ?? null,
    progress: job.progress ?? null,
    outputs: job.status === 'done' ? (job.outputs ?? {}) : null,
    url: job.status === 'done' ? (job.url ?? null) : null,
    failed: job.status !== 'done' && job.status !== 'pending',
    connect: connect?.account === 'end_user' ? connect : null,
    notSetUp: connect?.account === 'app',
    pollAfterMs: Math.max(1, job.poll_after_s ?? 3) * 1000,
  };
}

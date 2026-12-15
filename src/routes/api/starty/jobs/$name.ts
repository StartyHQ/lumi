import { createFileRoute } from '@tanstack/react-router';

import { appJobs } from '@/lib/app-jobs.server';
import { jobRequest } from '@/lib/jobs.server';

// Starty, signed with the app's jobs secret: one step of one of the app's scheduled jobs.
export const Route = createFileRoute('/api/starty/jobs/$name')({
  server: {
    handlers: {
      POST: ({ request, params }) => jobRequest(request, params.name, appJobs),
    },
  },
});

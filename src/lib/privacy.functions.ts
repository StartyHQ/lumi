import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

import { analyticsReady } from '@/lib/analytics.server';
import { askFirstHere } from '@/lib/privacy.server';
import type { Privacy } from '@/lib/privacy';

export const getPrivacy = createServerFn({ method: 'GET' }).handler(
  (): Privacy => ({ counts: analyticsReady(), askFirst: askFirstHere() })
);

export const privacyQueryOptions = queryOptions({
  queryKey: ['privacy'],
  queryFn: () => getPrivacy(),
  staleTime: Infinity,
});

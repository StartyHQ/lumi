import { useRouterState } from '@tanstack/react-router';

// True while the router loads the next page; with `to`, only while that page (or one under it) loads.
export function usePagePending(to?: string) {
  return useRouterState({
    select: (s) => {
      if (s.status !== 'pending') return false;
      const path = s.location.pathname;
      return !to || path === to || (to !== '/' && path.startsWith(`${to}/`));
    },
  });
}

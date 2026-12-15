import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

export function useStartyPreviewRouteReports() {
  const router = useRouter();

  useEffect(() => {
    if (!import.meta.env.DEV || window.parent === window) return;

    const post = (path: string, title?: string) =>
      window.parent.postMessage(
        { source: 'starty-preview', type: 'route', path, title },
        '*'
      );

    const reportResolved = () =>
      requestAnimationFrame(() =>
        post(router.state.location.href, document.title)
      );

    reportResolved();
    const unsubscribeStart = router.subscribe(
      'onBeforeNavigate',
      ({ toLocation, hrefChanged }) => {
        if (hrefChanged) post(toLocation.href);
      }
    );
    const unsubscribeResolved = router.subscribe('onResolved', reportResolved);

    return () => {
      unsubscribeStart();
      unsubscribeResolved();
    };
  }, [router]);
}

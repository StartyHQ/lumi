import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

import { env } from '@/env';

// Set by Starty: the address once the app is published; its share picture and icon on the preview too.
export const getSiteLinks = createServerFn({ method: 'GET' }).handler(() => ({
  url: env.STARTY_SITE_URL ?? null,
  ogImage: env.STARTY_OG_IMAGE_URL ?? null,
  icon: env.STARTY_FAVICON_URL ?? null,
}));

export type SiteLinks = Awaited<ReturnType<typeof getSiteLinks>>;

export const siteLinksQueryOptions = queryOptions({
  queryKey: ['site-links'],
  queryFn: () => getSiteLinks(),
  staleTime: Infinity,
});

// What a link shared on WhatsApp, X, LinkedIn or Facebook shows.
export function shareMeta(links: SiteLinks | undefined) {
  if (!links) return [];
  return [
    ...(links.url ? [{ property: 'og:url', content: links.url }] : []),
    ...(links.ogImage
      ? [
          { property: 'og:image', content: links.ogImage },
          { property: 'og:image:width', content: '1200' },
          { property: 'og:image:height', content: '630' },
          { name: 'twitter:card', content: 'summary_large_image' },
        ]
      : []),
  ];
}

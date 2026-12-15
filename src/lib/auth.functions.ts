import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

import { currentUser, signInReady } from '@/lib/auth.server';
import { isOwner } from '@/lib/owner.server';

async function readViewer() {
  if (!signInReady()) return null;
  // Neon's 5-minute session cookie still says signed in after the account is gone (Undo rewinds it away).
  const user = await currentUser({ fresh: true });
  return (
    user && {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      // Whether to show the owner's links: never the owner's address or list.
      isOwner: isOwner(user),
    }
  );
}

export const getViewer = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    return await readViewer();
  } catch (error) {
    // Every page loads the viewer: sign-in being down must not take the whole site down.
    console.error('[auth] could not read who is signed in', error);
    return null;
  }
});

// For useViewerCheck: who is signed in now, or `known: false` when sign-in can't say (down, or the
// connection gone), so a hiccup never signs the page out.
export const checkViewer = createServerFn({ method: 'GET' }).handler(
  async () => {
    try {
      return { known: true as const, viewer: await readViewer() };
    } catch (error) {
      console.error('[auth] could not read who is signed in', error);
      return { known: false as const };
    }
  }
);

export type Viewer = Awaited<ReturnType<typeof getViewer>>;

export const viewerQueryOptions = queryOptions({
  queryKey: ['viewer'],
  queryFn: () => getViewer(),
  staleTime: Infinity,
});

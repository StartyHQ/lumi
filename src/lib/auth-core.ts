// The sign-in cookies as this app sends them on. Pure on purpose, so it is tested on its own; auth.server.ts uses it.

// Without the Domain Neon's server sets, a shared parent (previews on one tunnel domain) can't share sessions across apps.
// The preview sits in the editor's frame, another site: browsers that block third-party cookies keep it only Partitioned.
export function ownCookies(setCookies: string[], preview: boolean): string[] {
  return setCookies.flatMap((cookie) => {
    const own = cookie.replace(/;\s*domain=[^;]*/gi, '');
    // A copy kept from before the mark would be sent beside the new one, so it goes first.
    return preview ? [unmarked(own), `${own}; Partitioned`] : [own];
  });
}

function unmarked(cookie: string) {
  const name = cookie.slice(0, cookie.indexOf('='));
  const path = /;\s*path=([^;]*)/i.exec(cookie)?.[1] ?? '/';
  return `${name}=; Path=${path}; Max-Age=0; HttpOnly; Secure; SameSite=None`;
}

// Who runs this app: the owner of its Starty project, who signs in here with the address they use
// on Starty. The platform sets STARTY_OWNER_EMAILS (comma-separated, on the published site and in
// the preview); nobody in the app can set or change it. Staff are the addresses the owner adds to
// the app's own staff list. Pure on purpose (no runtime imports, Web APIs only) so it is tested
// on its own; owner.server.ts binds it to env and the session.

const MAX_EMAIL = 320;

// What an owner or staff page says to anyone else, signed in.
export const NOT_OWNER = 'Only the owner of this app can open this.';
export const NOT_STAFF = "Only this app's owner and staff can open this.";

// The signed-in account, as the auth server gives it.
export type OwnerUser = {
  email?: string | null;
  emailVerified?: boolean | null;
};

// An address as it is compared: trimmed and lowercase, or null when it isn't one.
export function normalEmail(email: string | null | undefined): string | null {
  const address = email?.trim().toLowerCase() ?? '';
  if (address.length < 3 || address.length > MAX_EMAIL) return null;
  if (/[\s,;]/u.test(address)) return null;
  const at = address.lastIndexOf('@');
  return at >= 1 && at < address.length - 1 ? address : null;
}

// STARTY_OWNER_EMAILS as a list: each address once, blanks and malformed entries left out.
export function ownerEmails(value: string | null | undefined): string[] {
  const found = new Set<string>();
  for (const part of (value ?? '').split(',')) {
    const email = normalEmail(part);
    if (email) found.add(email);
  }
  return [...found];
}

// The account's confirmed address, or null: an address nobody confirmed proves nothing.
export function confirmedEmail(
  user: OwnerUser | null | undefined
): string | null {
  return user?.emailVerified === true ? normalEmail(user.email) : null;
}

// The owner: their confirmed address is one of the project owner's.
export function isOwnerOf(
  user: OwnerUser | null | undefined,
  owners: readonly string[]
): boolean {
  const email = confirmedEmail(user);
  return email !== null && owners.some((owner) => normalEmail(owner) === email);
}

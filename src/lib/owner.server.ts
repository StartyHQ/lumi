import { env } from '@/env';
import { requireUser } from '@/lib/auth.server';
import {
  confirmedEmail,
  isOwnerOf,
  NOT_OWNER,
  NOT_STAFF,
  ownerEmails,
  type OwnerUser,
} from '@/lib/owner-core';
import { PublicError } from '@/lib/public-error';

// Owner and staff pages. The owner is the Starty project's owner, by the address they use on
// Starty (STARTY_OWNER_EMAILS, set by the platform); staff are the confirmed addresses the owner
// adds to the app's own staff list. Guard each such page in its route, and every server function
// it uses with requireOwner() or requireStaff(): the route only keeps people off the page.

function owners(): string[] {
  return ownerEmails(env.STARTY_OWNER_EMAILS);
}

// False where the platform gave no owner (a local run): then nobody gets in.
export function ownerKnown(): boolean {
  return owners().length > 0;
}

// For the viewer's isOwner and the app's own checks; never send the owner's address anywhere.
export function isOwner(user: OwnerUser | null | undefined): boolean {
  return isOwnerOf(user, owners());
}

// The signed-in owner, or an error the page shows (signed out: sign in; anyone else: NOT_OWNER).
export async function requireOwner() {
  const user = await requireUser();
  if (!isOwner(user)) throw new PublicError(NOT_OWNER);
  return user;
}

// The owner, or a confirmed address on the app's staff list. `onStaffList` answers whether an
// address (trimmed, lowercase) is on it: the app's own query of its staff table.
export async function requireStaff(
  onStaffList: (email: string) => Promise<boolean>
) {
  const user = await requireUser();
  if (isOwner(user)) return user;
  const email = confirmedEmail(user);
  if (!email || !(await onStaffList(email))) throw new PublicError(NOT_STAFF);
  return user;
}

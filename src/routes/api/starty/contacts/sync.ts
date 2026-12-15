import { createFileRoute } from '@tanstack/react-router';

import { contactsSync } from '@/lib/contacts.server';

// Starty, signed with the site's email token: is the contacts helper here, and the app's
// existing users, page by page, when the owner turns marketing on.
export const Route = createFileRoute('/api/starty/contacts/sync')({
  server: {
    handlers: {
      POST: ({ request }) => contactsSync(request),
    },
  },
});

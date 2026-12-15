import { getRequestHeader } from '@tanstack/react-start/server';

import { env } from '@/env';
import {
  crmClient,
  type CrmChange,
  type CrmConfig,
  type CrmUser,
} from '@/lib/crm-core';
import { inReadOnly } from '@/lib/read-only.server';

// The app's people in Starty's Users and CRM: the published site tells it who signed up and who
// signed in (syncContact does, after every sign-in change), so the owner sees them there. Its two
// variables are set on the published site only: in the preview these do nothing. Neither ever
// throws or holds a sign-in up for more than a few seconds.

export type { CrmChange, CrmUser } from '@/lib/crm-core';

// An AI agent's look-up saves nobody: there, the CRM is off.
function config(): CrmConfig {
  if (inReadOnly()) return {};
  return { url: env.STARTY_CRM_URL, token: env.STARTY_CRM_TOKEN };
}

// One per isolate; creating it does no I/O.
const client = crmClient({
  config,
  fetch: (...args) => fetch(...args),
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  warn: (message, ...details) => console.warn('[crm]', message, ...details),
});

// A confirmed sign-up ('signup') or a sign-in ('signin') of the signed-in account, with the
// country Cloudflare saw the request from.
export function savePerson(user: CrmUser, change: CrmChange): Promise<boolean> {
  return client.savePerson(user, change, requestCountry());
}

function requestCountry(): string | undefined {
  try {
    return getRequestHeader('cf-ipcountry');
  } catch {
    // Outside a request: no country.
    return undefined;
  }
}

// When the app deletes someone's account, with eraseContacts([user.id]).
export function erasePerson(userId: string): Promise<boolean> {
  return client.erasePerson(userId);
}

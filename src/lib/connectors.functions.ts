import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader, getRequestUrl } from '@tanstack/react-start/server';
import { z } from 'zod';

import { requireUser } from '@/lib/auth.server';
import {
  capabilitiesOn,
  connectConnector,
  connectors,
  disconnectConnector,
  setAgentConnector,
} from '@/lib/capabilities.server';

// The signed-in person's connected accounts (their Gmail, Slack...) for the capabilities the app
// uses: one per account for the whole app, shared by every AI agent and feature that uses it.
// Always the person from the session: a user id from the browser is never trusted. Use them
// through useConnectors (src/hooks/use-connectors.ts). Most apps have none until the owner turns
// some on for an AI agent: then the list is empty and the components show nothing.

const toolkit = z.string().regex(/^[a-z0-9_]{1,64}$/);
// A path in this app to come back to ('/coach'), never another site.
const path = z
  .string()
  .max(500)
  .regex(/^\/(?![/\\])/);

export type ConnectorView = {
  toolkit: string;
  name: string;
  logoUrl: string;
  status: 'connected' | 'not_connected' | 'expired';
  usedBy: string[]; // the capabilities that use it ('inbox_helper@1')
  // The AI agents that use it, each on unless the person switched it off for that agent.
  agents: { agent: string; name: string; enabled: boolean }[];
  // Features that need it connected before they run ('notify_team@1'): ask for it first.
  requiredBy: string[];
};

export const myConnectors = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ConnectorView[]> => {
    const user = await requireUser();
    if (!capabilitiesOn()) return []; // not saved yet: nothing to connect
    const found = await connectors({ userId: user.id });
    return found.map((c) => ({
      toolkit: c.toolkit,
      name: c.name || c.toolkit,
      logoUrl: c.logo_url,
      status: c.status,
      usedBy: c.used_by ?? [],
      agents: c.agents ?? [],
      requiredBy: c.required_by ?? [],
    }));
  }
);

export const connectAccount = createServerFn({ method: 'POST' })
  .validator(z.object({ toolkit, returnTo: path }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    const origin = getRequestHeader('origin') ?? getRequestUrl().origin;
    const back = new URLSearchParams({
      toolkit: data.toolkit,
      to: data.returnTo,
    });
    const found = await connectConnector(data.toolkit, {
      userId: user.id,
      callbackUrl: `${origin}/connected?${back}`,
    });
    return found.status === 'redirect'
      ? { status: 'redirect' as const, redirectUrl: found.redirect_url }
      : { status: 'connected' as const };
  });

// Lets one AI agent use one of the person's accounts, or stops it; theirs only, from the session.
export const switchAgentConnector = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      toolkit,
      agent: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
      enabled: z.boolean(),
    })
  )
  .handler(async ({ data }) => {
    const user = await requireUser();
    await setAgentConnector(data.toolkit, data.agent, {
      userId: user.id,
      enabled: data.enabled,
    });
    return { enabled: data.enabled };
  });

export const disconnectAccount = createServerFn({ method: 'POST' })
  .validator(z.object({ toolkit }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    await disconnectConnector(data.toolkit, { userId: user.id });
    return { status: 'disconnected' as const };
  });

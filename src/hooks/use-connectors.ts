import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

import {
  connectAccount,
  disconnectAccount,
  myConnectors,
  switchAgentConnector,
  type ConnectorView,
} from '@/lib/connectors.functions';

// The signed-in person's connected accounts (their own; never the app's own accounts, which the
// owner connects in Starty), Connect / Disconnect, and on/off per AI agent. Connect opens the account's
// own sign-in in a new tab (the preview runs in a frame that sign-in pages refuse); /connected
// tells this page when it's done, and coming back to this tab checks again. `onConnected` runs
// once the account it was waiting for is connected: an AI agent's chat sends `Connected <Name>.`,
// a background capability starts again.

export const CONNECTED_MESSAGE = 'starty:connected';
const KEY = ['connectors'];

// Shared by every useConnectors on the page: the toolkit being connected, and who to tell.
let pending: string | null = null;
const handlers = new Set<{ current?: (c: ConnectorView) => void }>();

export function useConnectors({
  onConnected,
}: { onConnected?: (connector: ConnectorView) => void } = {}) {
  const client = useQueryClient();
  const { viewer } = useRouteContext({ from: '__root__' });
  // One cheap read shared by the page (the list is usually empty); a failure is retried once and
  // then shows nothing by the chat, which works without it.
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => myConnectors(),
    retry: 1,
    enabled: viewer !== null,
  });
  const handler = useRef(onConnected);

  useEffect(() => {
    handler.current = onConnected;
  });

  useEffect(() => {
    handlers.add(handler);
    const refresh = () => {
      if (pending) void client.invalidateQueries({ queryKey: KEY });
    };
    // Back from the sign-in in this same tab: /connected sent the person to ?connected=<toolkit>.
    const url = new URL(window.location.href);
    const back = url.searchParams.get('connected');
    if (back) {
      url.searchParams.delete('connected');
      window.history.replaceState(window.history.state, '', url);
      pending = back;
      refresh();
    }
    const onMessage = (event: MessageEvent<{ type?: string }>) => {
      if (
        event.origin === window.location.origin &&
        event.data?.type === CONNECTED_MESSAGE
      )
        refresh();
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      handlers.delete(handler);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [client]);

  useEffect(() => {
    const found = query.data?.find((c) => c.toolkit === pending);
    if (found?.status !== 'connected') return;
    pending = null;
    for (const each of handlers) each.current?.(found);
  }, [query.data]);

  const connect = useMutation({
    mutationFn: async (toolkit: string) => {
      // Opened during the click, or the browser blocks it.
      const tab = window.open('', '_blank');
      try {
        const found = await connectAccount({
          data: {
            toolkit,
            returnTo: window.location.pathname + window.location.search,
          },
        });
        pending = toolkit;
        if (found.status === 'connected') {
          tab?.close();
          await client.invalidateQueries({ queryKey: KEY });
        } else if (tab) {
          tab.location.href = found.redirectUrl;
        } else {
          window.location.assign(found.redirectUrl);
        }
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
  });

  const disconnect = useMutation({
    mutationFn: (toolkit: string) => disconnectAccount({ data: { toolkit } }),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });

  // On or off for one AI agent (the account stays connected for the rest of the app).
  const toggle = useMutation({
    mutationFn: (choice: {
      toolkit: string;
      agent: string;
      enabled: boolean;
    }) => switchAgentConnector({ data: choice }),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });

  return { connectors: query.data ?? [], query, connect, disconnect, toggle };
}

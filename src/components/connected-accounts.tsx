import { Link, type LinkProps } from '@tanstack/react-router';
import { cn } from 'cn';
import { CheckIcon, ChevronRightIcon, EllipsisIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { useConnectors } from '@/hooks/use-connectors';
import type { ConnectorView } from '@/lib/connectors.functions';
import { errorMessage } from '@/lib/public-error';

const STATUS = {
  connected: 'Connected',
  not_connected: 'Not connected',
  expired: 'Needs reconnecting',
} as const;
const ORDER = { expired: 0, connected: 1, not_connected: 2 } as const;
const FIRST = 6;
const FEW = 5;

type Accounts = ReturnType<typeof useConnectors>;

// The person's own connected accounts (their Gmail, Slack...): Connect, Disconnect, and which AI
// agents may use each one. Never the app's own accounts: the owner connects those in Starty, and the
// person never sees them. The owner decides which connectors exist (in Starty, at any time); the
// person can only connect those and switch them per AI agent, never add others. Every app with an
// AI agent or a feature using connectors has both places, even before anything uses an account:
// what the owner turns on later shows up here with no change to the app. Until then this renders
// nothing at all.
// - Settings or profile page, no `usedBy`: every account under its own "Connected accounts" heading
//   (`id="connected-accounts"`), in two columns when there's room: logo, name, one line, then
//   Connect, or a '…' menu with "Use in <agent>" for each AI agent and Disconnect. Accounts in use
//   come first; past six, "See all" shows the rest. `heading="h3"` inside a settings section list.
// - Next to an AI agent's chat, `usedBy="<its ref>"`: only that agent's accounts, in use first and five
//   before "Show all": a check when connected (one account serves the whole app), Connect or Reconnect,
//   or a switch to turn it back on for this agent, and with `manage="/settings"` a link to the settings
//   list. It never shows a loading state or an error: the chat works without it.
export function ConnectedAccounts({
  usedBy,
  manage,
  title = 'Connected accounts',
  heading = 'h2',
}: {
  usedBy?: string;
  manage?: LinkProps['to'];
  title?: string;
  heading?: 'h2' | 'h3';
} = {}) {
  return usedBy ? (
    <AgentAccounts usedBy={usedBy} manage={manage} />
  ) : (
    <AllAccounts title={title} heading={heading} />
  );
}

function AllAccounts({
  title,
  heading: Heading,
}: {
  title: string;
  heading: 'h2' | 'h3';
}) {
  const all = useConnectors();
  const { query, connect, disconnect, toggle } = all;
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const head = (
    <Heading className="text-sm leading-5 font-medium">{title}</Heading>
  );
  if (query.isError)
    return (
      <section
        id="connected-accounts"
        className="flex scroll-mt-20 flex-col gap-2"
      >
        {head}
        <p className="text-sm text-muted-foreground">
          {errorMessage(query.error)}
        </p>
      </section>
    );
  if (all.connectors.length === 0) return null;
  const sorted = all.connectors.toSorted(
    (a, b) => ORDER[a.status] - ORDER[b.status]
  );
  return (
    <section
      id="connected-accounts"
      className="@container flex scroll-mt-20 flex-col gap-2"
    >
      {head}
      <ItemGroup
        id={listId}
        className="grid grid-cols-1 items-stretch @lg:grid-cols-2"
      >
        {(expanded ? sorted : sorted.slice(0, FIRST)).map((c) => (
          <Item key={c.toolkit} role="listitem" variant="outline" size="sm">
            <ItemMedia variant="image">
              {c.logoUrl ? <img src={c.logoUrl} alt="" /> : null}
            </ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle>{c.name}</ItemTitle>
              <ItemDescription
                className={cn('line-clamp-1', {
                  'text-destructive': c.status === 'expired',
                })}
              >
                {summary(c)}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              {c.status === 'connected' ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Manage ${c.name}`}
                        loading={
                          disconnect.isPending &&
                          disconnect.variables === c.toolkit
                        }
                      />
                    }
                  >
                    <EllipsisIcon strokeWidth={1.75} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {c.agents.map((a) => (
                      <DropdownMenuCheckboxItem
                        key={a.agent}
                        checked={a.enabled}
                        disabled={switching(toggle, c.toolkit, a.agent)}
                        onCheckedChange={(enabled) =>
                          toggle.mutate({
                            toolkit: c.toolkit,
                            agent: a.agent,
                            enabled,
                          })
                        }
                      >
                        Use in {a.name}
                      </DropdownMenuCheckboxItem>
                    ))}
                    {c.agents.length > 0 ? <DropdownMenuSeparator /> : null}
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => disconnect.mutate(c.toolkit)}
                    >
                      Disconnect
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  loading={connect.isPending && connect.variables === c.toolkit}
                  onClick={() => connect.mutate(c.toolkit)}
                >
                  {c.status === 'expired' ? 'Reconnect' : 'Connect'}
                  <ChevronRightIcon data-icon="inline-end" />
                </Button>
              )}
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
      {sorted.length > FIRST ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer' : `See all ${sorted.length}`}
        </Button>
      ) : null}
      {failure(all)}
    </section>
  );
}

function AgentAccounts({
  usedBy,
  manage,
}: {
  usedBy: string;
  manage?: LinkProps['to'];
}) {
  const all = useConnectors();
  const { connect, toggle } = all;
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const agent = usedBy.split('@')[0];
  const connectors = all.connectors
    .filter((c) => c.usedBy.includes(usedBy))
    .toSorted((a, b) => ORDER[a.status] - ORDER[b.status]);
  if (connectors.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <ItemGroup
        id={listId}
        className="max-h-[min(24rem,60svh)] gap-0 overflow-y-auto"
      >
        {(expanded ? connectors : connectors.slice(0, FEW)).map((c) => {
          const here = c.agents.find((a) => a.agent === agent);
          return (
            <Item key={c.toolkit} role="listitem" size="xs" className="px-1">
              <ItemMedia variant="image">
                {c.logoUrl ? <img src={c.logoUrl} alt="" /> : null}
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="truncate">{c.name}</ItemTitle>
              </ItemContent>
              <ItemActions>
                {here && !here.enabled ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    Off here
                    <Switch
                      size="sm"
                      aria-label={`Use ${c.name} here`}
                      checked={false}
                      disabled={switching(toggle, c.toolkit, here.agent)}
                      onCheckedChange={() =>
                        toggle.mutate({
                          toolkit: c.toolkit,
                          agent: here.agent,
                          enabled: true,
                        })
                      }
                    />
                  </div>
                ) : c.status === 'connected' ? (
                  <CheckIcon
                    role="img"
                    aria-label="Connected"
                    className="size-4 text-muted-foreground"
                  />
                ) : (
                  <Button
                    variant="outline"
                    size="xs"
                    loading={
                      connect.isPending && connect.variables === c.toolkit
                    }
                    onClick={() => connect.mutate(c.toolkit)}
                  >
                    {c.status === 'expired' ? 'Reconnect' : 'Connect'}
                  </Button>
                )}
              </ItemActions>
            </Item>
          );
        })}
      </ItemGroup>
      {connectors.length > FEW ? (
        <Button
          variant="ghost"
          size="xs"
          className="self-start"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer' : `Show all ${connectors.length}`}
        </Button>
      ) : null}
      {failure(all)}
      {manage ? (
        <Link
          to={manage}
          className="px-1 text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Manage connected accounts
        </Link>
      ) : null}
    </div>
  );
}

function summary(c: ConnectorView) {
  const off = c.agents.filter((a) => !a.enabled).map((a) => a.name);
  return c.status === 'connected' && off.length > 0
    ? `Off in ${off.join(', ')}`
    : STATUS[c.status];
}

function switching(toggle: Accounts['toggle'], toolkit: string, agent: string) {
  return (
    toggle.isPending &&
    toggle.variables?.toolkit === toolkit &&
    toggle.variables.agent === agent
  );
}

function failure({ connect, disconnect, toggle }: Accounts) {
  const failed = connect.error ?? disconnect.error ?? toggle.error;
  return failed ? (
    <p className="text-sm text-destructive">{errorMessage(failed)}</p>
  ) : null;
}

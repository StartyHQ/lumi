import { Button } from '@/components/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';

export type ConnectPromptView = {
  toolkit: string;
  name: string;
  logoUrl: string;
  account: 'end_user' | 'app';
  reason: 'not_connected' | 'expired';
};

// Shown where an AI feature stopped because it needs one of the person's accounts: "Connect
// Gmail". `onConnect` is useConnectors().connect.mutate from the page, whose onConnected sends the
// chat's follow-up or starts the work again. The app's own account (a pipeline's) isn't the
// person's to connect: for one it only says the feature isn't set up yet.
export function ConnectPrompt({
  prompt,
  onConnect,
  busy = false,
}: {
  prompt: ConnectPromptView;
  onConnect: (toolkit: string) => void;
  busy?: boolean;
}) {
  if (prompt.account === 'app')
    return (
      <p className="text-sm text-muted-foreground">
        This feature isn&apos;t set up yet.
      </p>
    );
  return (
    <Item variant="outline">
      <ItemMedia variant="image">
        {prompt.logoUrl ? <img src={prompt.logoUrl} alt="" /> : null}
      </ItemMedia>
      <ItemContent>
        <ItemTitle>
          {prompt.reason === 'expired'
            ? `Reconnect ${prompt.name}`
            : `Connect ${prompt.name}`}
        </ItemTitle>
        <ItemDescription>
          {prompt.reason === 'expired'
            ? `Your ${prompt.name} connection has expired.`
            : `This needs your ${prompt.name} account.`}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          size="sm"
          loading={busy}
          onClick={() => onConnect(prompt.toolkit)}
        >
          Connect
        </Button>
      </ItemActions>
    </Item>
  );
}

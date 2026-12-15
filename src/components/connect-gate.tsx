import { ConnectPrompt } from '@/components/connect-prompt';
import { ItemGroup } from '@/components/ui/item';
import { useConnectors } from '@/hooks/use-connectors';

// Wraps a feature that acts in the person's own accounts (`capability`: the ref it calls, or
// `toolkit`: a connector on the person's account that the app's own code calls with runConnector):
// while an account it needs isn't connected, it asks for that first, and shows the feature once all
// are. What a capability "needs" comes from Starty each time (the owner can change it at any time):
// a step set to skip when not connected isn't asked for, and a feature with nothing required shows
// straight away. It never blocks on a slow or failed read: the feature then shows, and a run that
// still needs an account stops with a ConnectPrompt as usual.
export function ConnectGate({
  capability,
  toolkit,
  title = 'Connect your accounts first',
  children,
}: {
  capability?: string;
  toolkit?: string;
  title?: string;
  children: React.ReactNode;
}) {
  const { connectors, connect } = useConnectors();
  const missing = connectors.filter(
    (c) =>
      (capability
        ? c.requiredBy.includes(capability)
        : c.toolkit === toolkit) && c.status !== 'connected'
  );
  if (missing.length === 0) return <>{children}</>;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ItemGroup>
        {missing.map((c) => (
          <ConnectPrompt
            key={c.toolkit}
            prompt={{
              toolkit: c.toolkit,
              name: c.name,
              logoUrl: c.logoUrl,
              account: 'end_user',
              reason: c.status === 'expired' ? 'expired' : 'not_connected',
            }}
            busy={connect.isPending && connect.variables === c.toolkit}
            onConnect={(toolkit) => connect.mutate(toolkit)}
          />
        ))}
      </ItemGroup>
    </section>
  );
}

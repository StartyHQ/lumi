// This app's own events; AGENTS.md ("Analytics") shows how to add one.
export const appEvents = {
  support_request_sent: {
    from: 'server',
    about: 'A customer sent a question to Lumi support.',
  },
  trial_issued: {
    from: 'server',
    about: 'A verified account received its free trial license.',
  },
  license_revoked: {
    from: 'server',
    about: 'A customer permanently revoked one of their Lumi keys.',
    props: {} as { kind: string },
  },
  order_paid: {
    from: 'server',
    about: 'A confirmed payment issued a Lumi lifetime license.',
    props: {} as { revenue: number; currency: string },
    purchase: true,
  },
} satisfies Record<string, AppEvent>;

export type PropValue = string | number | boolean | null;
export type Props = Record<string, PropValue>;
// One line of a server event's `items` list (a cart's or an order's products).
export type Item = Record<string, PropValue>;
export type ServerProps = Record<string, PropValue | Item[]>;

export interface AppEvent {
  from: 'browser' | 'server';
  about: string;
  props?: ServerProps;
  /** A paid or placed order: trackServer also records the purchase on the person's contact. */
  purchase?: true;
}

type Catalog = typeof appEvents;

export type EventFrom<Source extends AppEvent['from']> = {
  [Name in keyof Catalog]: Catalog[Name] extends { from: Source }
    ? Name
    : never;
}[keyof Catalog];

export type PropsOf<Name extends keyof Catalog> = Catalog[Name] extends {
  props: infer P extends ServerProps;
}
  ? P
  : Record<string, never>;

// Counted by the template itself: a sign-up by the server (trackSignUp), these by the browser.
export const BROWSER_SIGN_IN_EVENTS = ['signed_in', 'signed_out'] as const;
export type BrowserSignInEvent = (typeof BROWSER_SIGN_IN_EVENTS)[number];
export type SignInEvent = 'signed_up' | BrowserSignInEvent;

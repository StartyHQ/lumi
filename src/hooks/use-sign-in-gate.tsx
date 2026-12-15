import type { NavigateOptions } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useLocation, useRouteContext } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { AuthFlow } from '@/components/auth-flow';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useSignInChange } from '@/hooks/use-sign-in-change';

type SignInStart = 'sign-in' | 'sign-up';
export type SignInFlow = {
  start: SignInStart;
  next: NavigateOptions['to'];
  inDialog: true;
};

// Browser-only on purpose: typed text waits through sign-in; blocked storage keeps it in memory, not through Google.
function session<T>(run: (storage: Storage) => T): T | undefined {
  try {
    return run(window.sessionStorage);
  } catch {
    return undefined;
  }
}

// Signed out, Send holds the text through sign-in (Google leaves the page) and it sends once, when they're in.
export function useSignInGate({
  agent,
  signIn,
  restore,
  send,
}: {
  agent: string;
  signIn?: (flow: SignInFlow) => ReactNode;
  restore: (text: string) => void;
  send: (text: string) => void;
}) {
  const { viewer } = useRouteContext({ from: '__root__' });
  const here = useLocation({ select: (l) => l.pathname });
  const signInChange = useSignInChange();
  const userId = viewer?.id ?? null;
  const key = `agent-chat:held:${agent.split('@')[0]}`;
  const [asked, setAsked] = useState<SignInStart | null>(null);
  const [seen, setSeen] = useState(userId);
  const held = useRef<string | null>(null);

  if (seen !== userId) {
    setSeen(userId);
    if (userId) setAsked(null);
  }

  const keep = (text: string | null) => {
    held.current = text;
    session((s) => (text ? s.setItem(key, text) : s.removeItem(key)));
  };
  const peek = () => session((s) => s.getItem(key)) ?? held.current;

  const ask = (start: SignInStart, text?: string) => {
    if (text) {
      restore(text);
      keep(text);
    }
    setAsked(start);
  };

  // The server ended the session: reload who is signed in, and ask again.
  const expire = (text: string | null) => {
    ask('sign-in', text ?? undefined);
    void signInChange(null);
  };

  const arrive = useEffectEvent(() => {
    const text = peek();
    if (!text) return;
    if (userId) {
      keep(null);
      return send(text);
    }
    // Back without signing in (Google failed): the text goes back in the box and sends only on Send.
    if (asked === null) keep(null);
    restore(text);
  });

  useEffect(() => {
    arrive();
  }, [userId]);

  const flow: SignInFlow = {
    start: asked ?? 'sign-in',
    next: here as NavigateOptions['to'],
    inDialog: true,
  };
  const dialog = (
    <Dialog
      open={asked !== null && !userId}
      onOpenChange={(open) => {
        if (open) return;
        keep(null);
        setAsked(null);
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:max-w-md">
        {signIn ? signIn(flow) : <AuthFlow {...flow} align="center" />}
      </DialogContent>
    </Dialog>
  );

  return { signedIn: userId !== null, ask, expire, dialog };
}

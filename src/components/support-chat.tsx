import { useQuery } from '@tanstack/react-query';
import { MessageCircle, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { viewerQueryOptions } from '@/lib/auth.functions';

type Message = {
  id: string;
  sender: 'user' | 'agent' | 'operator';
  text: string;
  attachments: string[];
};
type State = 'agent' | 'with_team' | 'person' | 'resolved' | null;
type Upload = { id: string; name: string };
type Reply = Message & { sender: 'agent' | 'operator' };
type Current = {
  ticket: string | null;
  state: State;
  messages: Message[];
  unread?: number;
};

const API = '/api/support';
// Only a browser that has chatted checks for replies on page load: everyone else costs nothing.
const TICKET_KEY = 'starty_support_ticket';
const STATUS: Record<Exclude<State, null>, string> = {
  agent: 'AI answers first, the team when needed',
  with_team: 'Your request is with the team',
  person: 'A person is answering',
  resolved: 'Solved. Write again any time',
};
const SENDER: Record<Exclude<Message['sender'], 'user'>, string> = {
  agent: 'AI reply',
  operator: 'Support team',
};
const BUBBLE: Record<Message['sender'], string> = {
  user: 'bg-primary text-primary-foreground',
  agent: 'bg-muted',
  operator: 'border border-primary/30 bg-background',
};

const noop = () => () => undefined;

function remembered() {
  try {
    return localStorage.getItem(TICKET_KEY);
  } catch {
    return null;
  }
}

function remember(ticket: string | null) {
  try {
    if (ticket) localStorage.setItem(TICKET_KEY, ticket);
    else localStorage.removeItem(TICKET_KEY);
  } catch {
    // Storage blocked: the badge then shows only after the chat was opened on this page.
  }
}

function newestReply(messages: Message[]): Reply | null {
  const found = [...messages].reverse().find((m) => m.sender !== 'user');
  return (found as Reply | undefined) ?? null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}/${path}`, init);
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (data as { error?: { message?: string } } | null)?.error
      ?.message;
    throw new Error(message ?? 'Something went wrong. Try again.');
  }
  return data as T;
}

export function SupportChat({
  title = 'Support',
  signInHref = '/sign-in',
}: {
  title?: string;
  signInHref?: string;
}) {
  const viewer = useQuery(viewerQueryOptions).data;
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false
  );
  const [open, setOpen] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const [state, setState] = useState<State>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [typing, setTyping] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [unread, setUnread] = useState(0);
  const [preview, setPreview] = useState<Reply | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const opened = useRef(open);

  useEffect(() => {
    opened.current = open;
  }, [open]);

  function load() {
    call<Current>('tickets/current')
      .then((found) => {
        setTicket(found.ticket);
        setState(found.state);
        setMessages(found.messages);
        remember(found.ticket);
        const waiting = found.unread ?? 0;
        const last = found.messages[found.messages.length - 1];
        if (opened.current) {
          // Loaded into an open chat: what was waiting is read now.
          if (found.ticket && waiting > 0 && last)
            markSeen(found.ticket, last.id);
          setUnread(0);
          setPreview(null);
          return;
        }
        setUnread(waiting);
        setPreview(waiting > 0 ? newestReply(found.messages) : null);
      })
      .catch(() => undefined);
  }

  function markSeen(ticketId: string, messageId: string) {
    call(`tickets/${ticketId}/seen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: messageId }),
    }).catch(() => undefined);
  }

  // A returning visitor's replies, for the closed button's badge.
  useEffect(() => {
    if (hydrated && !ticket && remembered()) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  useEffect(() => {
    if (!open || ticket) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ticket]);

  // Opening the chat reads what was waiting.
  function openChat() {
    setOpen(true);
    setPreview(null);
    if (!ticket || unread === 0) return;
    setUnread(0);
    const last = messages[messages.length - 1];
    if (last) markSeen(ticket, last.id);
  }

  // Followed open or closed, so a reply shows on the button; a solved chat is followed only open.
  const follow = Boolean(ticket) && (open || state !== 'resolved');
  useEffect(() => {
    if (!follow || !ticket) return;
    const stream = new EventSource(`${API}/tickets/${ticket}/stream`);
    stream.addEventListener('message', (event) => {
      const message = JSON.parse((event as MessageEvent).data) as Message;
      setMessages((all) =>
        all.some((m) => m.id === message.id) ? all : [...all, message]
      );
      setTyping(false);
      if (message.sender === 'user') return;
      if (opened.current) {
        markSeen(ticket, message.id);
      } else {
        setUnread((n) => n + 1);
        setPreview(message as Reply);
        setDismissed(false);
      }
    });
    stream.addEventListener('typing', (event) =>
      setTyping(JSON.parse((event as MessageEvent).data).on)
    );
    stream.addEventListener('status', (event) => {
      const data = JSON.parse((event as MessageEvent).data);
      setState(data.state);
      setSignIn(Boolean(data.sign_in));
    });
    return () => stream.close();
  }, [follow, ticket]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages, typing, open]);

  const needsContact = !viewer && !ticket;

  async function attach(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      const form = new FormData();
      form.set('file', file);
      try {
        const made = await call<Upload>('uploads', {
          method: 'POST',
          body: form,
        });
        setUploads((all) => [...all, made]);
      } catch (err) {
        setError((err as Error).message);
      }
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const body = text.trim() || (uploads.length ? '(attachment)' : '');
    if (!body || sending) return;
    if (needsContact && !email.trim()) {
      setError('Add your email so we can reply.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const sent = await call<{ ticket: string; message: string }>('messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: body,
          attachments: uploads.map((u) => u.id),
          page: window.location.pathname,
          language: navigator.language,
          contact: needsContact
            ? { name: name.trim() || undefined, email: email.trim() }
            : undefined,
        }),
      });
      setMessages((all) => [
        ...all,
        {
          id: sent.message,
          sender: 'user',
          text: body,
          attachments: uploads.map((u) => u.id),
        },
      ]);
      setText('');
      setUploads([]);
      setTicket(sent.ticket);
      remember(sent.ticket);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  if (!hydrated) return null;

  if (!open) {
    const label = unread > 0 ? `${title}: ${unread} new` : title;
    return (
      <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-2 [body:has(#starty-badge)_&]:bottom-14">
        {preview && !dismissed && (
          <div
            role="status"
            className="relative w-[min(300px,calc(100vw-2rem))] rounded-2xl border bg-background p-3 pr-9 shadow-lg"
          >
            <button
              type="button"
              className="block w-full text-left"
              onClick={openChat}
            >
              <span className="block text-xs text-muted-foreground">
                {SENDER[preview.sender]}
              </span>
              <span className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap">
                {preview.text}
              </span>
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-1 right-1"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss"
            >
              <X />
            </Button>
          </div>
        )}
        <div className="relative">
          <Button
            size="icon"
            className="size-14 rounded-full shadow-lg"
            onClick={openChat}
            aria-label={label}
            title={label}
          >
            <MessageCircle className="size-6" />
          </Button>
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-xs font-semibold text-white"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <section
      aria-label={title}
      className="fixed right-4 bottom-4 z-50 flex h-[560px] max-h-[calc(100dvh-5rem)] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-background shadow-md [body:has(#starty-badge)_&]:bottom-14"
    >
      <header className="flex items-center justify-between border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {state && (
            <p className="text-xs text-muted-foreground">{STATUS[state]}</p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setOpen(false)}
          aria-label="Close"
        >
          <X />
        </Button>
      </header>
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-4">
        {messages.length === 0 && (
          <p className="text-sm text-muted-foreground">
            How can we help? You&apos;re chatting with AI, and the team steps in
            when needed.
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={m.id}
            className={`flex max-w-[85%] flex-col gap-1 ${
              m.sender === 'user' ? 'self-end' : 'self-start'
            }`}
          >
            {m.sender !== 'user' && messages[i - 1]?.sender !== m.sender && (
              <span className="px-1 text-xs text-muted-foreground">
                {SENDER[m.sender]}
              </span>
            )}
            <div
              className={`rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${BUBBLE[m.sender]}`}
            >
              {m.text}
              {m.attachments?.map((id) => (
                <a
                  key={id}
                  href={`${API}/attachments/${id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block text-xs underline"
                >
                  Attachment
                </a>
              ))}
            </div>
          </div>
        ))}
        {typing && (
          <div className="self-start rounded-2xl bg-muted px-3 py-2 text-sm text-muted-foreground">
            Typing…
          </div>
        )}
        {signIn && !viewer && (
          <a href={signInHref} className="self-center text-sm underline">
            Sign in so we can check your account
          </a>
        )}
        <div ref={bottom} />
      </div>
      <form onSubmit={send} className="flex flex-col gap-2 border-t p-3">
        {needsContact && (
          <div className="flex items-center gap-2">
            <Input
              aria-label="Name"
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              aria-label="Email"
              placeholder="Email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        )}
        {uploads.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Attached: {uploads.map((u) => u.name).join(', ')}
          </p>
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}
        <Textarea
          aria-label="Message"
          rows={2}
          placeholder="Write a message…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) send(e);
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
            onChange={(e) => {
              attach(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => picker.current?.click()}
          >
            Attach
          </Button>
          <Button type="submit" size="sm" loading={sending}>
            Send
          </Button>
        </div>
      </form>
    </section>
  );
}

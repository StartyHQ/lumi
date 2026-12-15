import type { LinkProps } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode, RefObject, UIEvent } from 'react';
import { useHydrated } from '@tanstack/react-router';
import { cn } from 'cn';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleSlashIcon,
  CopyIcon,
  EllipsisIcon,
  FileTextIcon,
  MenuIcon,
  PencilIcon,
  PlugIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  SendIcon,
  SquareIcon,
  SquarePenIcon,
  Trash2Icon,
  WrenchIcon,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import type { ChatFile } from '@/lib/chat-files';
import { isAppCall } from '@/lib/agent-stream';
import { ApprovePrompt } from '@/components/approve-prompt';
import {
  AttachButton,
  AttachedFiles,
  SentFiles,
} from '@/components/chat-attachments';
import { ChatFiles, FilePanel } from '@/components/chat-files';
import { ConnectPrompt } from '@/components/connect-prompt';
import { ConnectedAccounts } from '@/components/connected-accounts';
import { Markdown } from '@/components/markdown';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import {
  useAgentChat,
  type ChatMessage,
  type ChatStep,
} from '@/hooks/use-agent-chat';
import { useAttachments } from '@/hooks/use-attachments';
import { useConnectors } from '@/hooks/use-connectors';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { type SignInFlow, useSignInGate } from '@/hooks/use-sign-in-gate';

// An AI agent's chat, complete: the person's chats with it (new, earlier ones, delete), replies streamed
// as they're written and shown as formatted text, the tools the agent uses as quiet step lines that fold
// into 'Worked for 14 s · 5 steps' once it answers, Stop while it writes, suggestions that send when
// clicked, the agent's accounts behind a small plug icon by Send (only when it has some), and what it
// asks along the way: approving an action (an email to send) or connecting an account. Use it for every
// AI agent; style the page around it, not its insides. `agent` is the ref from capabilities.json ('coach@1').
// `layout="page"`: the conversation is the page (a greeting over the composer, then a 768 px thread),
// with the chats in a side column (`chats="side"`, with `sideHeader` and `sideFooter`, search from six
// chats, and the open chat's title over the thread) or behind a menu (`chats="menu"`, inside
// AgentWorkspace). With the side column it is the whole screen: the route returns it alone, never inside
// a header or a padded, centred box. Without `layout` it keeps its boxed look.
// What the agent's tools make (pictures, decks, documents) shows as cards under its answer; one opens beside
// the thread of a wide full-page chat (`chats="side"`), else over it. `onOpenFile`: the page shows it itself.
// A suggestion is its text, or `{ label, icon, prompt }` to show an icon and send a longer prompt.
// Signed out, people still type: Send or a suggestion opens `signIn` in a dialog (the page's own look,
// `(flow) => <AuthFlow {...flow} title=… entry=… />`), keeps the text and sends it once they're in, Google's return
// included; the chat list shows `signInNote` and Sign in.
// `aiNote` tells people under the composer that they talk to AI (the law asks it): reword it, never remove it.
export type ChatStart =
  string | { label: string; icon?: LucideIcon; prompt?: string };

export type AgentChatProps = {
  agent: string;
  title?: string;
  suggestions?: ChatStart[];
  placeholder?: string;
  manage?: LinkProps['to'];
  layout?: 'box' | 'page';
  chats?: 'side' | 'menu';
  greeting?: string;
  sideHeader?: ReactNode;
  sideFooter?: ReactNode;
  onOpenFile?: (file: ChatFile) => void;
  signIn?: (flow: SignInFlow) => ReactNode;
  signInNote?: string;
  aiNote?: string;
  className?: string;
};

const AI_NOTE = "You're chatting with AI. It can make mistakes.";

export function AgentChat(props: AgentChatProps) {
  return props.layout === 'page' ? (
    <PageChat {...props} />
  ) : (
    <EmbeddedChat {...props} />
  );
}

function EmbeddedChat({
  agent,
  title,
  suggestions = [],
  placeholder = 'Message…',
  aiNote = AI_NOTE,
  manage,
  onOpenFile,
  signIn,
  signInNote,
  className,
}: AgentChatProps) {
  const [draft, setDraft] = useState('');
  const chat = useAgentChat(agent, { onSignedOut: (m) => gate.expire(m) });
  const files = useOpenFile(chat.chat, onOpenFile);
  const input = useRef<HTMLTextAreaElement>(null);
  const { thread, content, away, follow, onScroll, toBottom } = useFollow();
  const attachments = useAttachments();
  const send = (text: string) => {
    follow();
    chat.send(text, { files: attachments.ready });
    attachments.clear();
    setDraft('');
  };
  const gate = useSignInGate({ agent, signIn, restore: setDraft, send });
  const waitingFor = chat.connect?.toolkit;
  const connectors = useConnectors({
    onConnected: (c) => {
      if (c.toolkit === waitingFor)
        chat.send(`Connected ${c.name}.`, { note: true });
    },
  });
  const accounts = connectors.connectors.filter((c) =>
    c.usedBy.includes(agent)
  );
  const blocked = chat.streaming || chat.loading || chat.approval !== null;

  const submit = (text = draft) => {
    if (!text.trim() || blocked || attachments.busy) return;
    if (gate.signedIn) send(text);
    else gate.ask('sign-up', text);
  };
  // Files go up as the person's own: signed out, they sign in first.
  const attach = (picked: FileList | null) => {
    if (gate.signedIn) attachments.add(picked);
    else gate.ask('sign-in');
  };

  const openChat = (next: string) => {
    follow();
    chat.open(next);
  };

  const startNew = () => {
    follow();
    chat.startNew();
  };

  return (
    <div
      className={cn(
        'flex min-h-[32rem] min-w-0 items-stretch gap-4',
        className
      )}
    >
      <aside
        className="hidden w-56 shrink-0 flex-col gap-1 md:flex"
        aria-label="Chats"
      >
        <Button
          variant="outline"
          size="sm"
          className="mb-2 justify-start"
          onClick={startNew}
        >
          <PlusIcon /> New chat
        </Button>
        {gate.signedIn ? (
          <ChatList
            chats={chat.chats}
            current={chat.chat}
            onOpen={openChat}
            onDelete={(gone) => chat.remove.mutate(gone)}
          />
        ) : (
          <SignInNote note={signInNote} onSignIn={() => gate.ask('sign-in')} />
        )}
      </aside>

      <section className="flex min-w-0 flex-1 flex-col rounded-xl border">
        <header className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
          <h2 className="truncate text-sm font-semibold">{title}</h2>
          <Button
            variant="ghost"
            size="sm"
            className="md:hidden"
            onClick={startNew}
          >
            <PlusIcon /> New chat
          </Button>
        </header>

        <div
          ref={thread}
          className="min-h-0 flex-1 overflow-y-auto"
          aria-live="polite"
          aria-busy={chat.loading || undefined}
          onScroll={onScroll}
        >
          <div ref={content} className="flex min-h-full flex-col gap-3 p-4">
            {chat.loading ? <ThreadSkeleton /> : null}
            {chat.messages.length === 0 && !chat.streaming && !chat.loading ? (
              <div className="m-auto flex max-w-md flex-col items-center gap-3 text-center">
                {title ? (
                  <p className="text-sm text-muted-foreground">{title}</p>
                ) : null}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {suggestions.map(start).map((s) => (
                    <Button
                      key={s.label}
                      variant="outline"
                      size="sm"
                      className="h-auto rounded-full py-1.5 whitespace-normal"
                      onClick={() => submit(s.prompt)}
                    >
                      {s.icon ? <s.icon strokeWidth={1.75} /> : null}
                      {s.label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            {chat.messages.map((m, i) =>
              m.role === 'note' ? (
                <p
                  key={i}
                  className="self-center text-xs text-muted-foreground"
                >
                  {m.content}
                </p>
              ) : m.role === 'user' ? (
                <div key={i} className="flex flex-col items-end gap-1.5">
                  {m.attached?.length ? <SentFiles files={m.attached} /> : null}
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
                    {m.content}
                  </div>
                </div>
              ) : (
                <div
                  key={i}
                  className="flex max-w-[90%] flex-col gap-2 self-start text-sm leading-relaxed"
                >
                  <Answer
                    message={m}
                    writing={i === chat.messages.length - 1 && chat.streaming}
                    onOpenFile={files.open}
                  />
                </div>
              )
            )}
            {chat.approval ? (
              <ApprovePrompt
                request={chat.approval}
                busy={chat.streaming}
                onAnswer={chat.answer}
              />
            ) : null}
            {chat.connect ? (
              <ConnectPrompt
                prompt={chat.connect}
                busy={connectors.connect.isPending}
                onConnect={(toolkit) => connectors.connect.mutate(toolkit)}
              />
            ) : null}
            {chat.error ? (
              <p className="text-sm text-destructive">{chat.error}</p>
            ) : null}
          </div>
        </div>

        <form
          className="relative flex flex-col gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {away ? <ScrollToBottom onClick={toBottom} input={input} /> : null}
          <AttachedFiles attachments={attachments} />
          <div className="flex items-end gap-2">
            <AttachButton onPick={attach} disabled={chat.approval !== null} />
            <Textarea
              ref={input}
              value={draft}
              rows={1}
              placeholder={
                chat.approval ? 'Approve or decline above first' : placeholder
              }
              aria-label="Message"
              disabled={chat.approval !== null}
              className="max-h-40 min-h-9 resize-none"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            {accounts.length > 0 ? (
              <Popover>
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Connected accounts"
                      title="Connected accounts"
                      className="relative"
                    />
                  }
                >
                  <PlugIcon />
                  {accounts.some((c) => c.status !== 'connected') ? (
                    <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />
                  ) : null}
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80">
                  <ConnectedAccounts usedBy={agent} manage={manage} />
                </PopoverContent>
              </Popover>
            ) : null}
            <SubmitButton
              streaming={chat.streaming}
              disabled={blocked || attachments.busy || !draft.trim()}
              onStop={chat.stop}
            />
          </div>
        </form>
        <p className="px-3 pb-2 text-center text-xs text-muted-foreground">
          {aiNote}
        </p>
      </section>
      {files.sheet}
      {gate.dialog}
    </div>
  );
}

type ChatEntry = { chat: string; title: string; updatedAt: string | null };

const DAY = 86_400_000;
const SEARCH_FROM = 5;

function PageChat({
  agent,
  title,
  greeting,
  suggestions = [],
  placeholder = 'Message…',
  aiNote = AI_NOTE,
  manage,
  chats: chatsIn = 'side',
  sideHeader,
  sideFooter,
  onOpenFile,
  signIn,
  signInNote,
  className,
}: AgentChatProps) {
  const [draft, setDraft] = useState('');
  const chat = useAgentChat(agent, { onSignedOut: (m) => gate.expire(m) });
  const files = useOpenFile(chat.chat, onOpenFile, chatsIn === 'side');
  const [listOpen, setListOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const { thread, content, away, follow, onScroll, toBottom } = useFollow();
  const attachments = useAttachments();
  const send = (text: string) => {
    follow();
    chat.send(text, { files: attachments.ready });
    attachments.clear();
    setDraft('');
  };
  const gate = useSignInGate({ agent, signIn, restore: setDraft, send });
  const waitingFor = chat.connect?.toolkit;
  const connectors = useConnectors({
    onConnected: (c) => {
      if (c.toolkit === waitingFor)
        chat.send(`Connected ${c.name}.`, { note: true });
    },
  });
  const accounts = connectors.connectors.filter((c) =>
    c.usedBy.includes(agent)
  );
  const blocked = chat.streaming || chat.loading || chat.approval !== null;
  const side = chatsIn === 'side';
  const started =
    chat.messages.length > 0 ||
    chat.streaming ||
    chat.loading ||
    chat.approval !== null ||
    chat.connect !== null ||
    chat.error !== null;
  const lastAsked = chat.messages.findLast((m) => m.role === 'user');
  const lastUser = lastAsked?.content;
  // Asking again sends the same files the question had.
  const retry = (text: string) => {
    if (blocked) return;
    follow();
    chat.send(text, { files: lastAsked?.attached ?? [] });
  };
  const [query, setQuery] = useState('');
  const searchable = chat.chats.length > SEARCH_FROM;
  const found = searchable ? query.trim().toLocaleLowerCase() : '';
  const shown = found
    ? chat.chats.filter((c) =>
        (c.title || 'New chat').toLocaleLowerCase().includes(found)
      )
    : chat.chats;
  const openTitle =
    chat.chats.find((c) => c.chat === chat.chat)?.title ||
    chat.messages.find((m) => m.role === 'user')?.content ||
    'New chat';

  const submit = (text = draft) => {
    if (!text.trim() || blocked || attachments.busy) return;
    if (gate.signedIn) send(text);
    else gate.ask('sign-up', text);
  };
  // Files go up as the person's own: signed out, they sign in first.
  const attach = (picked: FileList | null) => {
    if (gate.signedIn) attachments.add(picked);
    else gate.ask('sign-in');
  };

  const openChat = (next: string) => {
    follow();
    chat.open(next);
    setListOpen(false);
  };

  const startNew = () => {
    follow();
    chat.startNew();
    setListOpen(false);
  };

  const list = !gate.signedIn ? (
    <SignInNote
      note={signInNote}
      onSignIn={() => {
        setListOpen(false);
        gate.ask('sign-in');
      }}
    />
  ) : (
    <>
      {searchable ? (
        <label className="flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-sm text-muted-foreground focus-within:bg-accent">
          <SearchIcon className="size-4" strokeWidth={1.5} />
          <input
            type="search"
            value={query}
            aria-label="Search chats"
            placeholder="Search chats"
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
            }}
          />
        </label>
      ) : null}
      {found && shown.length === 0 ? (
        <p className="px-2.5 py-2 text-sm text-muted-foreground">
          No chats match
        </p>
      ) : (
        <ChatList
          chats={shown}
          current={chat.chat}
          onOpen={openChat}
          onDelete={(gone) => chat.remove.mutate(gone)}
        />
      )}
    </>
  );

  const newChat = (
    <button
      type="button"
      onClick={startNew}
      className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <SquarePenIcon className="size-4" strokeWidth={1.5} />
      New chat
    </button>
  );

  const composer = (
    <form
      className="flex flex-col rounded-3xl bg-card shadow-xs ring-1 ring-foreground/10 transition-shadow focus-within:ring-foreground/20"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <AttachedFiles attachments={attachments} className="px-3 pt-3" />
      <textarea
        ref={input}
        value={draft}
        rows={1}
        placeholder={
          chat.approval ? 'Approve or decline above first' : placeholder
        }
        aria-label="Message"
        disabled={chat.approval !== null}
        enterKeyHint="send"
        className={cn(
          'block field-sizing-content max-h-[40svh] w-full resize-none bg-transparent px-4 pt-3.5 text-base leading-6 outline-none placeholder:text-muted-foreground disabled:opacity-60',
          started ? 'min-h-6' : 'min-h-12'
        )}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div className="flex items-center gap-1.5 px-2.5 pt-1 pb-2.5">
        <AttachButton onPick={attach} disabled={chat.approval !== null} />
        {accounts.length === 0 ? null : (
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Connected accounts"
                  className="relative text-muted-foreground"
                />
              }
            >
              <PlugIcon strokeWidth={1.5} />
              {accounts.some((c) => c.status !== 'connected') ? (
                <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />
              ) : null}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80">
              <ConnectedAccounts usedBy={agent} manage={manage} />
            </PopoverContent>
          </Popover>
        )}
        <SubmitButton
          streaming={chat.streaming}
          disabled={blocked || attachments.busy || !draft.trim()}
          onStop={chat.stop}
          className="ml-auto shrink-0 rounded-full disabled:bg-foreground/8 disabled:text-foreground/35 disabled:opacity-100"
        />
      </div>
    </form>
  );

  return (
    <div
      className={cn(
        'flex min-h-0 min-w-0 items-stretch',
        side ? 'h-svh bg-background' : 'h-full',
        className
      )}
    >
      {side ? (
        <aside
          aria-label="Chats"
          className="hidden w-68 shrink-0 flex-col gap-2 bg-sidebar p-2 text-sidebar-foreground md:flex"
        >
          {sideHeader ? (
            <div className="flex h-10 items-center px-2.5">{sideHeader}</div>
          ) : null}
          {newChat}
          {list}
          {sideFooter ? <div className="mt-auto">{sideFooter}</div> : null}
        </aside>
      ) : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {side ? <h1 className="sr-only">{title ?? 'Chat'}</h1> : null}
        <header
          className={cn(
            'flex h-12 shrink-0 items-center justify-between gap-2 px-2',
            { 'md:hidden': side && !started }
          )}
        >
          {side && started ? (
            <ChatTitleMenu
              title={openTitle}
              messages={chat.messages}
              onDelete={
                chat.chats.some((c) => c.chat === chat.chat)
                  ? () => chat.remove.mutate(chat.chat)
                  : undefined
              }
              className="max-md:hidden"
            />
          ) : null}
          {side ? (
            <div className="flex min-w-0 items-center gap-1 md:hidden">
              <Sheet open={listOpen} onOpenChange={setListOpen}>
                <SheetTrigger
                  render={
                    <Button variant="ghost" size="icon" aria-label="Chats" />
                  }
                >
                  <MenuIcon strokeWidth={1.5} />
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-72 gap-2 bg-sidebar p-2 text-sidebar-foreground"
                >
                  <SheetTitle className="sr-only">Chats</SheetTitle>
                  {sideHeader ? (
                    <div className="flex h-10 items-center px-2.5">
                      {sideHeader}
                    </div>
                  ) : null}
                  {newChat}
                  {list}
                  {sideFooter ? (
                    <div className="mt-auto">{sideFooter}</div>
                  ) : null}
                </SheetContent>
              </Sheet>
              {sideHeader}
            </div>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                  />
                }
              >
                Chats
                <ChevronDownIcon data-icon="inline-end" strokeWidth={1.5} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                {!gate.signedIn ? (
                  <>
                    <p className="px-2 py-1.5 text-sm text-muted-foreground">
                      {signInNote ?? SIGN_IN_NOTE}
                    </p>
                    <DropdownMenuItem onClick={() => gate.ask('sign-in')}>
                      Sign in
                    </DropdownMenuItem>
                  </>
                ) : chat.chats.length === 0 ? (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">
                    No earlier chats yet
                  </p>
                ) : (
                  chat.chats.map((c) => (
                    <DropdownMenuItem
                      key={c.chat}
                      onClick={() => openChat(c.chat)}
                    >
                      <span className="truncate">{c.title || 'New chat'}</span>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="New chat"
            onClick={startNew}
          >
            <SquarePenIcon strokeWidth={1.5} />
          </Button>
        </header>

        {/* The composer keeps one place in the tree, so the first send never takes its focus away. */}
        {started ? (
          <div
            ref={thread}
            role="log"
            aria-label="Conversation"
            aria-busy={chat.streaming || chat.loading || undefined}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            onScroll={onScroll}
          >
            <div
              ref={content}
              className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-4 pb-8 md:pt-10"
            >
              {chat.loading ? <ThreadSkeleton /> : null}
              {chat.messages.map((m, i) => {
                const last = i === chat.messages.length - 1;
                return (
                  <Turn
                    key={i}
                    message={m}
                    writing={last && chat.streaming}
                    onOpenFile={files.open}
                    onRetry={
                      last && lastUser ? () => retry(lastUser) : undefined
                    }
                  />
                );
              })}
              {chat.approval ? (
                <ApprovePrompt
                  request={chat.approval}
                  busy={chat.streaming}
                  onAnswer={chat.answer}
                />
              ) : null}
              {chat.connect ? (
                <ConnectPrompt
                  prompt={chat.connect}
                  busy={connectors.connect.isPending}
                  onConnect={(toolkit) => connectors.connect.mutate(toolkit)}
                />
              ) : null}
              {chat.error ? (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <p className="text-destructive">{chat.error}</p>
                  {lastUser ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => retry(lastUser)}
                    >
                      Try again
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 md:flex-2 md:justify-end md:pb-10">
            {greeting ? (
              <p className="max-w-3xl text-center font-display text-3xl tracking-tight text-balance md:text-4xl">
                {greeting}
              </p>
            ) : null}
          </div>
        )}
        <div
          className={cn(
            'relative mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]',
            { 'max-md:flex-col-reverse max-md:gap-3 md:flex-3': !started }
          )}
        >
          {started && away ? (
            <ScrollToBottom onClick={toBottom} input={input} />
          ) : null}
          <div className="flex flex-col gap-2">
            {composer}
            <p className="text-center text-xs text-muted-foreground">
              {aiNote}
            </p>
          </div>
          {!started && suggestions.length > 0 ? (
            <div className="-mx-4 -my-1 flex [scrollbar-width:none] flex-nowrap items-center justify-start gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0">
              {suggestions.map(start).map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    submit(s.prompt);
                    input.current?.focus();
                  }}
                  className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-input px-3.5 text-sm text-foreground/80 transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {s.icon ? (
                    <s.icon
                      aria-hidden
                      className="size-4 text-muted-foreground"
                      strokeWidth={1.75}
                    />
                  ) : null}
                  {s.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {files.panel}
      {files.sheet}
      {gate.dialog}
    </div>
  );
}

const SIGN_IN_NOTE = 'Sign in to keep your chats';

function SignInNote({
  note = SIGN_IN_NOTE,
  onSignIn,
}: {
  note?: string;
  onSignIn: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 px-2.5 py-2">
      <p className="text-sm text-balance text-muted-foreground">{note}</p>
      <Button variant="outline" size="sm" onClick={onSignIn}>
        Sign in
      </Button>
    </div>
  );
}

const WIDE = '(min-width: 80rem)';

function subscribeWide(change: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

// The sheet grows out of the card that opened it: its transform origin is the card's middle, against its unmoved box.
function growFrom(viewer: HTMLElement | null, card: HTMLElement | null) {
  if (!viewer || !card?.isConnected) return;
  const from = card.getBoundingClientRect();
  const box = viewer.getBoundingClientRect();
  const style = getComputedStyle(viewer);
  const scale = viewer.offsetWidth ? box.width / viewer.offsetWidth : 1;
  const [ox = 0, oy = 0] = style.transformOrigin.split(' ').map(parseFloat);
  const [tx = 0, ty = 0] =
    style.translate === 'none'
      ? []
      : style.translate.split(' ').map(parseFloat);
  const left = box.left - tx - ox * (1 - scale);
  const top = box.top - ty - oy * (1 - scale);
  viewer.style.transformOrigin = `${from.left + from.width / 2 - left}px ${from.top + from.height / 2 - top}px`;
}

// A file the agent made, open in the chat it came from: beside the thread when `dock` and the screen is wide, else
// in a sheet over it (it moves when the screen changes); with `onOpenFile` the page shows it instead.
function useOpenFile(
  chat: string,
  onOpenFile?: (file: ChatFile) => void,
  dock = false
) {
  const [shown, setShown] = useState<{
    chat: string;
    file: ChatFile;
    open: boolean;
  }>();
  const opener = useRef<HTMLElement | null>(null);
  const wide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE).matches,
    () => false
  );
  const docked = dock && wide;
  const still = useReducedMotion();
  const open = useCallback(
    (file: ChatFile, from?: HTMLElement) => {
      if (onOpenFile) return onOpenFile(file);
      opener.current = from ?? (document.activeElement as HTMLElement | null);
      setShown({ chat, file, open: true });
    },
    [chat, onOpenFile]
  );
  // A docked viewer stays until it has slid shut (animate-undock), unless nothing moves.
  const close = () => {
    setShown((s) =>
      s && !(docked && still) ? { ...s, open: false } : undefined
    );
    if (opener.current?.isConnected) opener.current.focus();
  };
  const grow = useCallback(
    (viewer: HTMLElement | null) => growFrom(viewer, opener.current),
    []
  );
  const current = shown?.chat === chat ? shown : undefined;
  const docking = docked && current?.open ? current.file.url : null;
  // The thread narrows as the viewer docks beside it: the card that opened it stays in view.
  useLayoutEffect(() => {
    if (docking) opener.current?.scrollIntoView({ block: 'nearest' });
  }, [docking]);
  return {
    open,
    panel:
      docked && current ? (
        <div
          data-closing={current.open ? undefined : ''}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && !current.open)
              setShown(undefined);
          }}
          className="flex w-[min(46%,44rem)] shrink-0 justify-end overflow-hidden border-l border-border motion-safe:animate-dock motion-safe:data-closing:animate-undock"
        >
          <FilePanel
            key={current.file.url}
            file={current.file}
            onClose={close}
            focus
            className="min-w-80 flex-1 origin-left open-style"
          />
        </div>
      ) : null,
    sheet:
      current && !docked ? (
        <Sheet
          open={current.open}
          onOpenChange={(next) => {
            if (!next) close();
          }}
        >
          <SheetContent
            ref={grow}
            side="right"
            showCloseButton={false}
            className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
          >
            <SheetTitle className="sr-only">{current.file.title}</SheetTitle>
            <FilePanel file={current.file} onClose={close} className="h-full" />
          </SheetContent>
        </Sheet>
      ) : null,
  };
}

// Follows the end of the thread while the person is there, once a frame as it grows; reading further up stops it.
function useFollow() {
  const thread = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const content = useCallback((inner: HTMLDivElement | null) => {
    if (!inner) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current && thread.current)
        thread.current.scrollTop = thread.current.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  const follow = () => {
    pinned.current = true;
    setAway(false);
  };
  return {
    thread,
    content,
    away,
    follow,
    onScroll: (e: UIEvent<HTMLDivElement>) => {
      const el = e.currentTarget;
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      setAway(!pinned.current);
    },
    toBottom: () => {
      follow();
      if (thread.current)
        thread.current.scrollTop = thread.current.scrollHeight;
    },
  };
}

// It goes once used, so a key press hands focus on to the message box; a tap doesn't, so no phone keyboard opens.
function ScrollToBottom({
  onClick,
  input,
}: {
  onClick: () => void;
  input: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <button
      type="button"
      aria-label="Scroll to bottom"
      onClick={(e) => {
        onClick();
        if (e.detail === 0) input.current?.focus({ preventScroll: true });
      }}
      className="absolute bottom-full left-1/2 mb-3 flex size-7 -translate-x-1/2 items-center justify-center rounded-full bg-card text-muted-foreground shadow-sm ring-1 ring-foreground/10 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:animate-in motion-safe:fade-in"
    >
      <ArrowDownIcon className="size-4" strokeWidth={1.75} />
    </button>
  );
}

// One turn of the thread. Memoised: while a reply streams, only that turn renders again.
const Turn = memo(function Turn({
  message,
  writing,
  onRetry,
  onOpenFile,
}: {
  message: ChatMessage;
  writing: boolean;
  onRetry?: () => void;
  onOpenFile: (file: ChatFile, from: HTMLElement) => void;
}) {
  if (message.role === 'note')
    return (
      <p className="self-center text-xs text-muted-foreground">
        {message.content}
      </p>
    );
  if (message.role === 'user')
    return (
      <div className="flex flex-col items-end gap-1.5">
        {message.attached?.length ? (
          <SentFiles files={message.attached} className="max-w-[80%]" />
        ) : null}
        <div className="max-w-[80%] rounded-2xl bg-muted px-4 py-2.5 text-base leading-6 break-words whitespace-pre-wrap">
          {message.content}
        </div>
      </div>
    );
  return (
    <div className="flex flex-col gap-2">
      <Answer
        message={message}
        writing={writing}
        onOpenFile={onOpenFile}
        className="space-y-3 text-base leading-7 [&_h1]:mt-6 [&_h1]:text-xl [&_h2]:mt-6 [&_h2]:text-lg [&_h3]:mt-5"
      />
      {writing || !message.content ? null : (
        <div className="-ml-2 flex items-center gap-0.5 text-muted-foreground">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Copy answer"
            onClick={() => copyText(message.content, 'Answer copied')}
          >
            <CopyIcon strokeWidth={1.5} />
          </Button>
          {onRetry ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Ask again"
              onClick={onRetry}
            >
              <RotateCcwIcon strokeWidth={1.5} />
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
});

function copyText(text: string, done: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast.add({ title: done }),
    () => toast.add({ title: "Couldn't copy that", type: 'error' })
  );
}

function start(s: ChatStart) {
  return typeof s === 'string'
    ? { label: s, prompt: s }
    : { ...s, prompt: s.prompt ?? s.label };
}

// The bar over an open chat: its title, with Copy chat and, once the chat is saved, Delete.
function ChatTitleMenu({
  title,
  messages,
  onDelete,
  className,
}: {
  title: string;
  messages: ChatMessage[];
  onDelete?: () => void;
  className?: string;
}) {
  const [deleting, setDeleting] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const transcript = messages
    .filter((m) => m.role !== 'note' && m.content)
    .map((m) => (m.role === 'user' ? `**You:** ${m.content}` : m.content))
    .join('\n\n');
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          render={
            <Button
              variant="ghost"
              size="sm"
              className={cn('max-w-md min-w-0 font-medium', className)}
            />
          }
        >
          <span className="truncate">{title}</span>
          <ChevronDownIcon
            data-icon="inline-end"
            className="text-muted-foreground"
            strokeWidth={1.5}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" finalFocus={!deleting}>
          <DropdownMenuItem onClick={() => copyText(transcript, 'Chat copied')}>
            <CopyIcon strokeWidth={1.75} />
            Copy chat
          </DropdownMenuItem>
          {onDelete ? (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleting(true)}
            >
              <Trash2Icon strokeWidth={1.75} />
              Delete
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {onDelete ? (
        <DeleteChat
          title={title}
          open={deleting}
          onOpenChange={setDeleting}
          onDelete={onDelete}
          returnTo={trigger}
        />
      ) : null}
    </>
  );
}

// The agent's turn: the tools it used, its answer (or that it's writing), what its tools made, and whether
// the person stopped it or it didn't finish.
function Answer({
  message,
  writing,
  onOpenFile,
  className,
}: {
  message: ChatMessage;
  writing: boolean;
  onOpenFile: (file: ChatFile, from: HTMLElement) => void;
  className?: string;
}) {
  const steps = message.steps ?? [];
  return (
    <>
      {steps.length > 0 ? (
        <Work steps={steps} seconds={message.seconds} writing={writing} />
      ) : null}
      {message.content ? (
        <Reply
          text={message.content}
          streaming={writing}
          className={className}
        />
      ) : writing && steps.every((s) => s.done) ? (
        <p className="text-[13px] text-muted-foreground">
          <span className="motion-safe:shimmer">Writing…</span>
        </p>
      ) : null}
      {message.files?.length ? (
        <ChatFiles files={message.files} onOpen={onOpenFile} />
      ) : null}
      {message.stopped ? (
        <p className="text-[13px] text-muted-foreground">
          You stopped this answer
        </p>
      ) : message.failed ? (
        <p className="text-[13px] text-muted-foreground">
          This answer didn't finish. Please ask again.
        </p>
      ) : null}
    </>
  );
}

// While an earlier chat opens: the shape of a question and the start of its answer.
function ThreadSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-6">
      <Skeleton className="h-10 w-2/5 self-end rounded-2xl" />
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    </div>
  );
}

// Open while the agent works, the running step with a spinner; folded into one line once it has answered.
function Work({
  steps,
  seconds,
  writing,
}: {
  steps: ChatStep[];
  seconds?: number;
  writing: boolean;
}) {
  const list = (
    <ul className="flex flex-col gap-1.5">
      {steps.map(({ name, done, failed }, i) => {
        const running = writing && !done;
        const line = stepLine(name);
        const Icon = failed ? CircleSlashIcon : line.icon;
        return (
          <li
            key={i}
            className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground"
          >
            <Icon
              aria-hidden
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
            />
            <span className={cn('truncate', running && 'motion-safe:shimmer')}>
              {running ? line.doing : failed ? line.failed : line.did}
            </span>
          </li>
        );
      })}
    </ul>
  );
  if (writing) return list;
  return (
    <Collapsible>
      <CollapsibleTrigger className="group/work inline-flex items-center gap-1 rounded-md text-[13px] text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        {seconds === undefined ? null : `Worked for ${duration(seconds)} · `}
        {steps.length} {steps.length === 1 ? 'step' : 'steps'}
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 group-data-panel-open/work:rotate-90 motion-safe:transition-transform"
          strokeWidth={1.75}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="pt-2">{list}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

type Verb = readonly [doing: string, did: string, icon: LucideIcon];

// The first known verb in a tool's name ('search_web', 'GMAIL_SEND_EMAIL') says what the step did.
const VERBS: Record<string, Verb> = {
  search: ['Searching', 'Searched', SearchIcon],
  find: ['Looking for', 'Looked for', SearchIcon],
  get: ['Looking up', 'Looked up', SearchIcon],
  query: ['Looking up', 'Looked up', SearchIcon],
  read: ['Reading', 'Read', FileTextIcon],
  fetch: ['Fetching', 'Fetched', FileTextIcon],
  list: ['Listing', 'Listed', FileTextIcon],
  create: ['Creating', 'Created', PencilIcon],
  add: ['Adding', 'Added', PencilIcon],
  write: ['Writing', 'Wrote', PencilIcon],
  draft: ['Drafting', 'Drafted', PencilIcon],
  update: ['Updating', 'Updated', PencilIcon],
  edit: ['Editing', 'Edited', PencilIcon],
  save: ['Saving', 'Saved', PencilIcon],
  send: ['Sending', 'Sent', SendIcon],
  reply: ['Replying', 'Replied', SendIcon],
  post: ['Posting', 'Posted', SendIcon],
  schedule: ['Scheduling', 'Scheduled', CalendarIcon],
  delete: ['Deleting', 'Deleted', Trash2Icon],
  remove: ['Removing', 'Removed', Trash2Icon],
  run: ['Running', 'Ran', WrenchIcon],
};
const USED: Verb = ['Using', 'Used', WrenchIcon];
// A failed step's verb, where the plain verb isn't the word itself: "Couldn't look up your plan".
const PLAIN: Record<string, string> = {
  find: 'look for',
  get: 'look up',
  query: 'look up',
};
const known = (word: string) => Object.hasOwn(VERBS, word);

function stepLine(name: string) {
  // The app's own actions ('app_my_bookings'): one named without a verb looks something up.
  const app = isAppCall(name);
  const words = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)
    .slice(app ? 1 : 0);
  // A plain verb first, else a third-person one ('SLACK_SENDS_A_MESSAGE', 'fetches').
  const verbs = words.some(known)
    ? words
    : words.map(
        (w) => [w.replace(/s$/, ''), w.replace(/es$/, '')].find(known) ?? w
      );
  const at = verbs.findIndex(known);
  const rest = at < 0 ? words : words.slice(at + 1);
  const object = (rest.length ? rest : words.slice(0, at))
    .join(' ')
    .replace(/^(web|internet)$/, 'the $1');
  const verb = verbs[at] ?? (app ? 'get' : '');
  const [doing, did, icon] = VERBS[verb] ?? USED;
  return {
    doing: `${doing} ${object}`.trim(),
    did: `${did} ${object}`.trim(),
    failed:
      `Couldn't ${PLAIN[verb] ?? (known(verb) ? verb : 'use')} ${object}`.trim(),
    icon,
  };
}

function duration(seconds: number) {
  const s = Math.max(1, seconds);
  if (s < 60) return `${s} s`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
}

function SubmitButton({
  streaming,
  disabled,
  onStop,
  className,
}: {
  streaming: boolean;
  disabled: boolean;
  onStop: () => void;
  className?: string;
}) {
  return streaming ? (
    <Button
      type="button"
      size="icon"
      aria-label="Stop"
      className={className}
      onClick={onStop}
    >
      <SquareIcon className="size-3 fill-current" strokeWidth={1.75} />
    </Button>
  ) : (
    <Button
      type="submit"
      size="icon"
      aria-label="Send"
      disabled={disabled}
      className={className}
    >
      <ArrowUpIcon />
    </Button>
  );
}

function ChatList({
  chats,
  current,
  onOpen,
  onDelete,
}: {
  chats: ChatEntry[];
  current: string;
  onOpen: (chat: string) => void;
  onDelete: (chat: string) => void;
}) {
  const hydrated = useHydrated();
  const [now] = useState(() => Date.now());
  // Ages need the browser's clock, so the server render lists the chats without groups.
  const groups = hydrated
    ? groupChats(chats, now)
    : [{ label: null, items: chats }];
  return (
    <nav
      aria-label="Earlier chats"
      className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2"
    >
      {groups.map((group) => (
        <div key={group.label ?? 'all'} className="pb-3">
          {group.label ? (
            <p className="px-2.5 pt-2 pb-1 text-xs text-muted-foreground">
              {group.label}
            </p>
          ) : null}
          <ul className="flex flex-col">
            {group.items.map((c) => (
              <ChatRow
                key={c.chat}
                entry={c}
                active={c.chat === current}
                onOpen={onOpen}
                onDelete={onDelete}
              />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

// The chat service can delete a chat but not rename one yet, so the menu holds Delete only.
function ChatRow({
  entry,
  active,
  onOpen,
  onDelete,
}: {
  entry: ChatEntry;
  active: boolean;
  onOpen: (chat: string) => void;
  onDelete: (chat: string) => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = entry.title || 'New chat';
  return (
    <li className="group relative">
      <button
        type="button"
        aria-current={active || undefined}
        onClick={() => onOpen(entry.chat)}
        className="flex h-8 w-full items-center rounded-md px-2.5 text-left text-sm transition-colors outline-none group-focus-within:pr-8 group-hover:bg-accent/60 group-hover:pr-8 group-has-data-popup-open:pr-8 focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=true]:bg-accent pointer-coarse:pr-8"
      >
        <span className="truncate">{title}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          aria-label={`Options for ${title}`}
          className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity outline-none group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:opacity-100 pointer-coarse:opacity-100"
        >
          <EllipsisIcon className="size-4" strokeWidth={1.75} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" finalFocus={!deleting}>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setDeleting(true)}
          >
            <Trash2Icon strokeWidth={1.75} />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteChat
        title={title}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={() => onDelete(entry.chat)}
        returnTo={trigger}
      />
    </li>
  );
}

function DeleteChat({
  title,
  open,
  onOpenChange,
  onDelete,
  returnTo,
}: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  returnTo: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm" finalFocus={returnTo}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Delete “{title}”?
          </AlertDialogTitle>
          <AlertDialogDescription>This can’t be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              onOpenChange(false);
              onDelete();
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function groupChats(chats: ChatEntry[], now: number) {
  const today = new Date(now).setHours(0, 0, 0, 0);
  const label = (at: string | null) => {
    const time = at ? Date.parse(at) : now;
    if (time >= today) return 'Today';
    if (time >= today - DAY) return 'Yesterday';
    if (time >= today - 7 * DAY) return 'Previous 7 days';
    return 'Older';
  };
  const groups: { label: string | null; items: ChatEntry[] }[] = [];
  for (const c of chats) {
    const name = label(c.updatedAt);
    const last = groups[groups.length - 1];
    if (last?.label === name) last.items.push(c);
    else groups.push({ label: name, items: [c] });
  }
  return groups;
}

// A reply as formatted text, its new words fading in while it streams.
function Reply({
  text,
  streaming,
  className,
}: {
  text: string;
  streaming: boolean;
  className?: string;
}) {
  return (
    <Markdown
      streaming={streaming}
      className={cn(
        'space-y-2 break-words [&_a]:underline [&_a]:underline-offset-2 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.9em] [&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:w-auto [&_table]:min-w-1/2 [&_table]:text-left [&_table]:text-sm [&_td]:border-t [&_td]:py-1.5 [&_td]:pr-8 [&_td]:tabular-nums [&_th]:py-1.5 [&_th]:pr-8 [&_th]:text-xs [&_th]:font-medium [&_th]:whitespace-nowrap [&_th]:text-muted-foreground [&_thead]:border-b [&_ul]:list-disc [&_ul]:pl-5',
        className
      )}
    >
      {text}
    </Markdown>
  );
}

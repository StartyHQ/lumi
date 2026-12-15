import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ApprovalView } from '@/components/approve-prompt';
import type { ConnectPromptView } from '@/components/connect-prompt';
import {
  readChatStream,
  type ChatStep,
  type ChatStreamEvent,
} from '@/lib/agent-stream';
import { withFiles, type ChatFile } from '@/lib/chat-files';
import type { UploadedFile } from '@/lib/uploads';
import {
  forgetChat,
  myChat,
  myChats,
  stopChatTurn,
} from '@/lib/chats.functions';
import { uuidv7 } from '@/lib/uuidv7';

export type { ChatStep };

export type ChatMessage = {
  role: 'user' | 'assistant' | 'note';
  content: string;
  attached?: Pick<UploadedFile, 'fileId' | 'name' | 'contentType'>[]; // the person's files sent with it
  steps?: ChatStep[]; // the tools the agent used in this turn, by name
  files?: ChatFile[]; // what its tools made: pictures, decks, documents
  seconds?: number; // how long the turn took, once it ended
  stopped?: boolean;
  failed?: boolean; // it ended before it finished (shown when a chat is reopened)
};

// The turn being shown: its id once the service names it, so Stop can end it there.
type Live = {
  chat: string;
  runId: string | null;
  stopping: boolean;
  controller: AbortController;
};

const FAILED = "That didn't work this time. Please try again.";
const NOT_OPENED = "Couldn't open this chat. Please try again.";
const STOP_WAIT_MS = 4000;

// One AI agent's chats for the signed-in person (`agent` is its ref, 'coach@1'): the list, the open
// chat's messages, and sending, streamed as it's written with the tools it uses on the way; `stop` ends
// a reply early and keeps what it wrote. A turn runs on the service, not in the page: a reload or a
// closed tab never stops it. The open chat is remembered for the tab, so a reload opens it again, and a
// chat opened while its agent is still working follows the rest of that turn as it happens. What the agent asks to approve, or an account to connect,
// waits in `approval` / `connect` until answered. Used by <AgentChat>. Signed out it loads nothing;
// `onSignedOut` gets the message back when the server says the session has ended.
export function useAgentChat(
  agent: string,
  { onSignedOut }: { onSignedOut?: (message: string | null) => void } = {}
) {
  const id = agent.split('@')[0] ?? agent;
  const client = useQueryClient();
  const { viewer } = useRouteContext({ from: '__root__' });
  const viewerId = viewer?.id ?? null;
  const signedOut = useRef(onSignedOut);
  const [chat, setChat] = useState(() => `${id}:${uuidv7()}`);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [unopened, setUnopened] = useState(false);
  const [approval, setApproval] = useState<ApprovalView | null>(null);
  const [connect, setConnect] = useState<ConnectPromptView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(viewerId);
  const opened = useRef<string | null>(null);
  const turn = useRef<AbortController | null>(null);
  const live = useRef<Live | null>(null);
  const shown = useRef(chat);

  const chats = useQuery({
    queryKey: ['chats', id, viewerId],
    queryFn: () => myChats({ data: { agent: id } }),
    retry: 1,
    enabled: viewerId !== null,
  });

  useEffect(() => {
    signedOut.current = onSignedOut;
    shown.current = chat;
  });

  const clear = useCallback(() => {
    setStreaming(false);
    setLoading(false);
    setUnopened(false);
    setMessages([]);
    setApproval(null);
    setConnect(null);
    setError(null);
  }, []);

  // Leaving a chat stops following its reply (it goes on on the service), so it never writes into the next one.
  const reset = useCallback(() => {
    turn.current?.abort();
    turn.current = null;
    clear();
  }, [clear]);

  // Someone signed in or out: the open chat leaves the screen (a shared laptop) and a new one starts.
  if (seen !== viewerId) {
    setSeen(viewerId);
    setChat(`${id}:${uuidv7()}`);
    clear();
  }
  useEffect(() => {
    turn.current?.abort();
    turn.current = null;
    opened.current = null;
  }, [viewerId]);

  // The chat as the service kept it, once a followed turn ended: its final reply and steps.
  const refresh = useCallback(async (target: string) => {
    const found = await myChat({ data: { chat: target } }).catch(() => null);
    if (!found || shown.current !== target || turn.current) return;
    setMessages(found.messages);
    setApproval(found.approval);
  }, []);

  const run = useCallback(
    async (body: Record<string, unknown>, target: string) => {
      const controller = new AbortController();
      turn.current = controller;
      const current: Live = {
        chat: target,
        runId: null,
        stopping: false,
        controller,
      };
      live.current = current;
      const resuming = typeof body.resume === 'string';
      const started = Date.now();
      setStreaming(true);
      setError(null);
      setConnect(null);
      setMessages((all) => [...all, { role: 'assistant', content: '' }]);
      const change = (edit: (last: ChatMessage) => ChatMessage) =>
        setMessages((all) => {
          const last = all[all.length - 1];
          return last?.role === 'assistant'
            ? [...all.slice(0, -1), edit(last)]
            : all;
        });
      const grow = (content: string) => change((m) => ({ ...m, content }));
      const message = typeof body.message === 'string' ? body.message : null;
      let text = '';
      let ended = false;
      try {
        const response = await fetch('/api/agent-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agent, chat: target, ...body }),
          signal: controller.signal,
        });
        ended = response.status === 401;
        if (!response.ok) throw new Error(FAILED);
        await readChatStream(response, (event) => {
          if (event.type === 'run') {
            current.runId = event.runId;
            if (current.stopping) halt(current);
          } else if (event.type === 'text') grow((text += event.delta));
          else if (event.type === 'done') grow((text = event.reply || text));
          else if (event.type === 'tool')
            change((m) => ({
              ...m,
              steps: withStep(m.steps ?? [], event.name, event.status),
            }));
          else if (event.type === 'files')
            change((m) => ({ ...m, files: withFiles(m.files, event.files) }));
          else if (event.type === 'approval')
            setApproval(event.approval as ApprovalView);
          else if (event.type === 'connect')
            setConnect(event.connect as ConnectPromptView);
          else setError(event.message);
        });
      } catch {
        if (!controller.signal.aborted && !ended) setError(FAILED);
      } finally {
        if (live.current === current) live.current = null;
        if (turn.current === controller) {
          turn.current = null;
          const stopped = controller.signal.aborted;
          // A followed turn started before this page: its time isn't known here.
          const seconds = resuming
            ? undefined
            : Math.round((Date.now() - started) / 1000);
          // An empty bubble (the agent only asked to approve or connect) isn't kept.
          setMessages((all) => {
            const last = all[all.length - 1];
            if (last?.role !== 'assistant') return all;
            // Signed out: the message leaves the thread and waits for sign-in.
            if (ended) return all.slice(0, message ? -2 : -1);
            const steps = last.steps?.filter((s) => s.done);
            if (!last.content && !steps?.length && !stopped)
              return all.slice(0, -1);
            return [
              ...all.slice(0, -1),
              {
                ...last,
                steps: steps?.length ? steps : undefined,
                seconds,
                stopped,
              },
            ];
          });
          setStreaming(false);
          if (ended) {
            if (body.request) setApproval(body.request as ApprovalView);
            signedOut.current?.(message);
          }
          if (resuming && !stopped && !ended) void refresh(target);
        }
        void client.invalidateQueries({ queryKey: ['chats', id] });
      }
    },
    [agent, client, id, refresh]
  );

  const open = useCallback(
    async (next: string, saved = false) => {
      if (next === chat && !unopened) return; // already open: its reply goes on
      setChat(next);
      reset();
      opened.current = next;
      setLoading(true);
      try {
        const found = await myChat({ data: { chat: next } });
        if (opened.current !== next) return; // another chat was opened meanwhile
        setMessages(found.messages);
        setApproval(found.approval);
        remember(viewerId, id, next);
        setLoading(false);
        // The agent is still on its last turn: follow the rest of it here.
        if (found.running) void run({ resume: found.running.runId }, next);
      } catch {
        if (opened.current !== next) return;
        if (saved) {
          // The chat this tab had open is gone (deleted, or its first turn never started): a new one.
          opened.current = null;
          remember(viewerId, id, null);
          setChat(`${id}:${uuidv7()}`);
          reset();
          setLoading(false);
          return;
        }
        setUnopened(true);
        setError(NOT_OPENED);
      } finally {
        if (opened.current === next) setLoading(false);
      }
    },
    [chat, unopened, reset, run, viewerId, id]
  );

  const startNew = useCallback(() => {
    opened.current = null;
    remember(viewerId, id, null);
    setChat(`${id}:${uuidv7()}`);
    reset();
  }, [id, reset, viewerId]);

  const remove = useMutation({
    mutationFn: (gone: string) => forgetChat({ data: { chat: gone } }),
    onSuccess: (_, gone) => {
      if (gone === chat) startNew();
      void client.invalidateQueries({ queryKey: ['chats', id] });
    },
  });

  const send = useCallback(
    (
      text: string,
      {
        note = false,
        files = [],
      }: {
        note?: boolean;
        files?: Pick<UploadedFile, 'fileId' | 'name' | 'contentType'>[];
      } = {}
    ) => {
      const message = text.trim();
      if (!message || streaming || loading || approval) return;
      const attached = files.map(({ fileId, name, contentType }) => ({
        fileId,
        name,
        contentType,
      }));
      setMessages((all) => [
        ...all,
        {
          role: note ? 'note' : 'user',
          content: message,
          ...(attached.length ? { attached } : {}),
        },
      ]);
      remember(viewerId, id, chat);
      void run(
        attached.length
          ? { message, files: attached.map((f) => f.fileId) }
          : { message },
        chat
      );
    },
    [approval, chat, id, loading, run, streaming, viewerId]
  );

  const answer = useCallback(
    (approve: Record<string, boolean>) => {
      if (!approval || streaming) return;
      const request = approval;
      setApproval(null);
      void run({ request, approve }, chat);
    },
    [approval, chat, run, streaming]
  );

  // Ends the turn on the service too; until the service has named the turn, it ends once it does
  // (or the page just stops following it, if that takes too long).
  const stop = useCallback(() => {
    const current = live.current;
    if (!current) return;
    current.stopping = true;
    if (current.runId) halt(current);
    else setTimeout(() => current.controller.abort(), STOP_WAIT_MS);
  }, []);

  // Opening the page starts a new chat, or after a reload the one this tab had open; the list lets the
  // person go back to an earlier one.
  const reopen = useRef(open);
  useEffect(() => {
    reopen.current = open;
  });
  useEffect(() => {
    opened.current = null;
    const saved = remembered(viewerId, id);
    if (saved) void reopen.current(saved, true);
  }, [agent, id, viewerId]);

  return {
    chat,
    chats: chats.data ?? [],
    messages,
    streaming,
    loading,
    approval,
    connect,
    error,
    send,
    answer,
    stop,
    open: (next: string) => void open(next),
    startNew,
    remove,
  };
}

function halt(current: Live) {
  if (current.runId)
    void stopChatTurn({
      data: { chat: current.chat, runId: current.runId },
    }).catch(() => undefined); // it may have just ended: what it wrote stays either way
  current.controller.abort();
}

// The chat this tab has open, per person and agent, so a reload opens it again; nothing when storage is off.
// Browser-only on purpose: it only remembers which chat this tab shows; the chats themselves live on Starty.
function memoryKey(viewerId: string | null, id: string) {
  return viewerId ? `agent-chat:${viewerId}:${id}` : null;
}

function remember(viewerId: string | null, id: string, chat: string | null) {
  const key = memoryKey(viewerId, id);
  if (!key) return;
  try {
    if (chat) sessionStorage.setItem(key, chat);
    else sessionStorage.removeItem(key);
  } catch {
    // private mode or storage off: a reload starts a new chat, as before
  }
}

function remembered(viewerId: string | null, id: string): string | null {
  const key = memoryKey(viewerId, id);
  if (!key) return null;
  try {
    const chat = sessionStorage.getItem(key);
    return chat?.startsWith(`${id}:`) ? chat : null;
  } catch {
    return null;
  }
}

// A step starts as its own line; a finished or failed one ends the first of its name still running.
function withStep(
  steps: ChatStep[],
  name: string,
  status: Extract<ChatStreamEvent, { type: 'tool' }>['status']
): ChatStep[] {
  if (status === 'started') return [...steps, { name, done: false }];
  const ended: ChatStep =
    status === 'failed'
      ? { name, done: true, failed: true }
      : { name, done: true };
  const at = steps.findIndex((s) => s.name === name && !s.done);
  return at < 0
    ? [...steps, ended]
    : steps.map((s, i) => (i === at ? ended : s));
}

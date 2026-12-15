// An AI agent's turn, relayed from Agno to the browser as it happens: each Agno event (`event: X` /
// `data: {...}`) becomes one server-sent event the moment it arrives, with only what the page needs
// (text as it's written, each tool's name as it starts and finishes, the links of files a tool made, then
// how the turn ended), never Agno's internals (prompts, tool arguments or results). The browser reads it
// with readChatStream. Kept free of server-only imports so it can be tested alone.

import { appOutcome } from '@/lib/agent-actions-core';
import { filesOf, withFiles, type ChatFile } from '@/lib/chat-files';

export type ChatStep = { name: string; done: boolean; failed?: boolean };

export type ChatStreamEvent =
  | { type: 'run'; runId: string } // the turn's id, once: Stop ends it by this, since closing no longer does
  | { type: 'text'; delta: string }
  | { type: 'tool'; name: string; status: 'started' | 'completed' | 'failed' }
  | { type: 'files'; files: ChatFile[] }
  | { type: 'done'; reply: string }
  | { type: 'approval'; approval: unknown }
  | { type: 'connect'; connect: unknown }
  | { type: 'error'; message: string };

// One tool call as Agno reports it, live (ToolCallCompleted) or stored with the chat.
export type AgnoTool = {
  tool_name?: unknown;
  tool_call_error?: unknown;
  result?: unknown;
};

type AgnoEvent = {
  run_id?: string;
  content?: unknown;
  tools?: unknown[];
  tool?: AgnoTool;
};

export type PausedRun = AgnoEvent & { status: string };

/** Shows one of the app's own calls as a step: Agno sends no tool events for a call it paused on. */
export type StepOf = (
  tool: string,
  status: 'started' | 'completed' | 'failed'
) => void;

type Leg = ReadableStream<Uint8Array>;

export type RelayOptions = {
  runId?: string; // a continued or resumed run's id (its events may not repeat it)
  failed: string; // what the person reads when the turn fails
  connectOf: (tool: unknown) => unknown; // a finished tool call → an account to connect, if it asked
  // A paused run: going on, or what the person must answer first (the turn ends there).
  settle: (
    paused: PausedRun,
    step: StepOf
  ) => Promise<{ leg: Leg } | { approval: unknown } | null>;
};

const APP_CALL = 'app_';

export function isAppCall(tool: string): boolean {
  return tool.startsWith(APP_CALL);
}

// Events that only come once a paused run went on: a replay after a reload passes its old pause.
const WENT_ON = new Set(['RunContinued', 'RunContent', 'ToolCallStarted']);

export const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  // Nothing on the way may hold it back or rewrite it: proxies and CDNs pass event streams through.
  'Cache-Control': 'no-cache, no-transform',
  'X-Accel-Buffering': 'no',
};

export function relayAgentStream(
  first: (step: StepOf) => Promise<Leg>,
  options: RelayOptions
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let buffer = '';
  let reply = '';
  let part = false; // text written since the last tool call or pause
  let ended = false;
  let open = true;
  let announced = false;
  let paused: PausedRun | null = null;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: ChatStreamEvent) => {
        if (!open) return;
        controller.enqueue(
          encoder.encode(
            `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
          )
        );
      };
      const step: StepOf = (name, status) =>
        emit({ type: 'tool', name, status });
      // The first bytes at once, so nothing between here and the browser waits for more.
      controller.enqueue(encoder.encode(': stream open\n\n'));
      const announce = (runId: unknown) => {
        if (announced || typeof runId !== 'string' || !runId) return;
        announced = true;
        emit({ type: 'run', runId });
      };
      announce(options.runId);
      // Each part of the reply (before and after a tool call or pause) is its own paragraph, live and at the end.
      const write = (text: string) => {
        const delta = reply && !part ? `\n\n${text}` : text;
        part = true;
        reply += delta;
        emit({ type: 'text', delta });
      };
      const handle = (block: string) => {
        const name = /^event: *(.+)$/m.exec(block)?.[1]?.trim();
        const data = /^data: *(.+)$/m.exec(block)?.[1];
        if (!name || !data || ended) return;
        const event = JSON.parse(data) as AgnoEvent;
        announce(event.run_id);
        if (WENT_ON.has(name)) paused = null;
        const tool =
          typeof event.tool?.tool_name === 'string' ? event.tool.tool_name : '';
        if (name === 'RunContent' && typeof event.content === 'string') {
          if (event.content) write(event.content);
        } else if (name === 'ToolCallStarted' && tool) {
          part = false;
          emit({ type: 'tool', name: tool, status: 'started' });
        } else if (name === 'ToolCallCompleted' && event.tool) {
          // Agno sends this for a call that failed or asked for an account too: the page shows its step failed.
          const connect = options.connectOf(event.tool);
          if (connect) emit({ type: 'connect', connect });
          const { failed, files } = toolOutcome(event.tool, connect);
          if (files.length) emit({ type: 'files', files });
          if (tool)
            emit({
              type: 'tool',
              name: tool,
              status: failed ? 'failed' : 'completed',
            });
        } else if (name === 'RunPaused') {
          part = false;
          paused = {
            ...event,
            run_id: event.run_id ?? options.runId,
            status: 'PAUSED',
          };
        } else if (name === 'RunCompleted') {
          // Agno's content is only the last part: a part it never streamed is added, the rest stays.
          const full = typeof event.content === 'string' ? event.content : '';
          if (full && !part && !reply.endsWith(full)) write(full);
          emit({ type: 'done', reply });
          ended = true;
        } else if (name === 'RunCancelled') {
          // Stopped (here or in another tab): what it wrote stays, like a reply that ended.
          emit({ type: 'done', reply });
          ended = true;
        } else if (name === 'RunError') {
          emit({ type: 'error', message: options.failed });
          ended = true;
        }
      };
      try {
        for (let leg: Leg | null = await first(step); leg;) {
          if (!open) return void leg.cancel().catch(() => undefined);
          reader = leg.getReader();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';
            blocks.forEach(handle);
          }
          if (!open) return; // stopped: what's left is half an event
          if (buffer) handle(buffer);
          buffer = '';
          const run = ended ? null : paused;
          paused = null;
          const next = run && (await options.settle(run, step));
          leg = next && 'leg' in next ? next.leg : null;
          if (next && 'approval' in next) {
            emit({ type: 'approval', approval: next.approval });
            ended = true;
          }
        }
        if (!ended) emit({ type: 'done', reply });
      } catch (error) {
        console.error('agent stream failed', error);
        emit({ type: 'error', message: options.failed });
      } finally {
        if (open) controller.close();
      }
    },
    // The person pressed Stop (or left): stop reading Agno's stream too.
    cancel(reason) {
      open = false;
      return reader?.cancel(reason);
    },
  });
}

/** A finished tool call: failed (it erred, asked for an account, or the app refused it), else the files it made. */
export function toolOutcome(tool: AgnoTool, connect: unknown) {
  const name = typeof tool.tool_name === 'string' ? tool.tool_name : '';
  const app = isAppCall(name);
  const failed =
    Boolean(connect || tool.tool_call_error) ||
    (app && appOutcome(tool.result) === 'failed');
  // The app's own actions answer with its data, never with files the agent made.
  const made = failed || app ? [] : filesOf(tool.result, name);
  return { name, failed, files: made };
}

/** A stored turn's finished tool calls, as the live turn ended up showing them: its steps and its files. */
export function workOf(
  tools: AgnoTool[],
  connectOf: RelayOptions['connectOf']
): { steps: ChatStep[]; files: ChatFile[] } {
  const steps: ChatStep[] = [];
  let files: ChatFile[] = [];
  for (const tool of tools) {
    const { name, failed, files: made } = toolOutcome(tool, connectOf(tool));
    if (!name || (isAppCall(name) && appOutcome(tool.result) === 'declined'))
      continue;
    steps.push(failed ? { name, done: true, failed } : { name, done: true });
    files = withFiles(files, made);
  }
  return { steps, files };
}

/** The browser's side: each event of a relayed turn, as it arrives. */
export async function readChatStream(
  response: Response,
  onEvent: (event: ChatStreamEvent) => void
): Promise<void> {
  if (!response.body) throw new Error('no stream');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handle = (block: string) => {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (data) onEvent(JSON.parse(data) as ChatStreamEvent);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';
    blocks.forEach(handle);
  }
  if (buffer.trim()) handle(buffer);
}

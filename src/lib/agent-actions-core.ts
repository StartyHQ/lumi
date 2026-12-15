// An AI agent's app calls at a pause, without the database: how each answer reads, and how each change runs once.

export const FAILED = "it didn't work this time";
const UNFINISHED =
  "it was started but didn't finish: look again before trying it again";
const TOO_LONG = '(too long to keep)';
const MAX_KEPT = 4000; // a change's result kept for a second click or tab
const WAIT_MS = 30_000; // how long a pause waits for a change another click or tab is running
const POLL_MS = 500;
const STUCK_MS = 300_000; // a change still running after this never finished: its request ended

// What the app answers for a change the person said Not now to.
export const DECLINED = '{"ok":false,"reason":"declined by the person"}';

// Another click or tab answers the call: that one goes on with the run, this one follows it.
export const ELSEWHERE = { elsewhere: true } as const;
export type Elsewhere = typeof ELSEWHERE;

export function refused(reason: string): string {
  return JSON.stringify({ ok: false, reason });
}

/** One of the app's own calls by its result: done, failed (refused, or it didn't work) or declined by the person. */
export function appOutcome(result: unknown): 'done' | 'failed' | 'declined' {
  if (result === DECLINED) return 'declined';
  try {
    const said = JSON.parse(String(result)) as { ok?: unknown } | null;
    return said?.ok === true ? 'done' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Whether the person's answer is about what the pause asks now: one naming none of it is about older cards. */
export function answersNow(
  asks: readonly { id: string }[],
  approve: Record<string, boolean> | null
): boolean {
  return !asks.length || (!!approve && asks.some((a) => a.id in approve));
}

/** Whether a change waits for the person's card: always, unless the code and the owner's saved choice agree it's a small change that runs (a save may not have reached Starty yet). */
export function asksFirst(
  action: { kind: string; ask?: boolean },
  chosen: { kind?: string; mode?: string } | null | undefined
): boolean {
  const small = action.kind === 'change' && action.ask === false;
  return !(small && chosen?.kind === 'change' && chosen.mode === 'auto');
}

/** A run replayed from its start (/resume), from the pause that waited on these calls: what came before was shown already. The pause comes through, so a run still waiting there asks again; never found, the whole replay does. */
export function fromPause(
  replay: ReadableStream<Uint8Array>,
  calls: readonly string[]
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let held: string[] | null = [];
  return replay.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          if (held && pausedOn(block, calls)) held = null;
          if (held) held.push(block);
          else controller.enqueue(encoder.encode(`${block}\n\n`));
        }
      },
      flush(controller) {
        const rest = [...(held ?? []).map((b) => `${b}\n\n`), buffer].join('');
        if (rest) controller.enqueue(encoder.encode(rest));
      },
    })
  );
}

function pausedOn(block: string, calls: readonly string[]): boolean {
  if (!/^event: *RunPaused *$/m.test(block)) return false;
  try {
    const { tools } = JSON.parse(/^data: *(.+)$/m.exec(block)?.[1] ?? '') as {
      tools?: { tool_call_id?: unknown }[];
    };
    return (tools ?? []).some((t) => calls.includes(String(t.tool_call_id)));
  } catch {
    return false;
  }
}

export type ActionStatus = 'asked' | 'running' | 'done' | 'failed' | 'declined';

// The person's row of one call of a run in starty_agent_action (agent-action-rows.server.ts).
export type ActionRows = {
  read(callId: string): Promise<{
    status: ActionStatus;
    result: string | null;
    updatedAt: Date;
  } | null>;
  // From `from` only, in one statement: null when the row wasn't there.
  move(
    callId: string,
    from: ActionStatus,
    to: ActionStatus,
    result?: string
  ): Promise<{ args: Record<string, unknown> } | null>;
};

/** A recorded change at a pause: still asking the person (null), how it ended, or run by another click or tab now. */
export async function standing(
  rows: ActionRows,
  callId: string
): Promise<string | Elsewhere | null> {
  const until = Date.now() + WAIT_MS;
  for (let waited = false; ; waited = true) {
    const row = await rows.read(callId);
    if (!row || row.status === 'asked') return waited ? ELSEWHERE : null;
    if (row.status !== 'running')
      return waited ? ELSEWHERE : (row.result ?? refused(FAILED));
    if (Date.now() - row.updatedAt.getTime() > STUCK_MS)
      return refused(UNFINISHED);
    // Waits a while, so the run has gone on by the time this one follows it.
    if (Date.now() > until) return ELSEWHERE;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** asked → running, once: the args are the ones recorded at the pause, never the browser's. */
export async function claim(
  rows: ActionRows,
  callId: string
): Promise<Record<string, unknown> | null> {
  return (await rows.move(callId, 'asked', 'running'))?.args ?? null;
}

export async function finish(
  rows: ActionRows,
  callId: string,
  result: string
): Promise<void> {
  const done = appOutcome(result) === 'done';
  await rows.move(
    callId,
    'running',
    done ? 'done' : 'failed',
    kept(result, done)
  );
}

/** Not now: declined, unless another click or tab answered it first. */
export async function decline(
  rows: ActionRows,
  callId: string
): Promise<string | Elsewhere> {
  const declined = await rows.move(callId, 'asked', 'declined', DECLINED);
  return declined ? DECLINED : ELSEWHERE;
}

// Always JSON that reads as the call ended: done stays done, however long its data.
function kept(result: string, done: boolean): string {
  if (result.length <= MAX_KEPT) return result;
  return done ? JSON.stringify({ ok: true, data: TOO_LONG }) : refused(FAILED);
}

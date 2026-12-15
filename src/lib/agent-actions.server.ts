import { z } from 'zod';

import { actionRows } from '@/lib/agent-action-rows.server';
import {
  answersNow,
  appOutcome,
  asksFirst,
  claim,
  decline,
  ELSEWHERE,
  FAILED,
  finish,
  refused,
  standing,
  type Elsewhere,
} from '@/lib/agent-actions-core';
import type { StepOf } from '@/lib/agent-stream';
import { currentUser } from '@/lib/auth.server';
import { PublicError } from '@/lib/public-error';
import { readOnly } from '@/lib/read-only.server';

// `timezone`: the person's own (IANA), when the app's agentPerson gives one: localTime writes times in it.
export type Me = { id: string; name: string; email: string; timezone?: string };

// What a change's card says before the person approves it, and the word on its button.
export type Described = { sentence: string; confirm: string };

export type AppAction<
  I extends z.ZodObject = z.ZodObject,
  O extends z.ZodType = z.ZodType,
> = {
  name: string;
  title: string;
  description: string;
  kind: 'look' | 'change' | 'delete';
  ask?: boolean;
  input: I;
  output: O;
  describe?(input: z.output<I>, me: Me): Described | Promise<Described>;
  run(input: z.output<I>, me: Me): Promise<z.input<O>>;
};

export type AgentActions = Record<string, readonly AppAction[]>;

export type AgentPerson = {
  role?: string;
  timezone?: string;
  language?: string;
};

// A change the person approves first: `confirm` null when it can't be shown clearly (then `sentence` says why).
export type ActionCard = {
  title: string;
  sentence: string;
  confirm: string | null;
};

// external: one of the app's own calls, which the app answers; else a connector call the person approves.
export type WaitingCall = {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  external: boolean;
  card?: ActionCard;
};

export type ContinueTool =
  | { tool_call_id: string; confirmed: boolean }
  | { tool_call_id: string; result: string };

// The owner's choice per action, as Starty keeps it: `auto`, `ask` (the person approves first) or `deny`.
export type SavedModes = Record<string, { kind?: string; mode?: string }>;

// A pause: every call answered (the run goes on), what the person must answer first, or another tab answering it.
export type Settled =
  { tools: ContinueTool[] } | { ask: WaitingCall[] } | { follow: true };

type AppActionsFile = {
  agentActions?: AgentActions;
  agentPerson?: (userId: string) => Promise<AgentPerson>;
};

// Build's own file, once an agent has actions: a new app has none.
const [own = {}] = Object.values(
  import.meta.glob<AppActionsFile>('/src/lib/app-actions.server.ts', {
    eager: true,
  })
);

type Definition = {
  name: string;
  description: string;
  input: Record<string, unknown>;
};

// The runtime refuses the whole turn for one action past these.
const NAME = /^[a-z][a-z0-9_]{1,40}$/;
const MAX_ACTIONS = 12;
const MAX_DESCRIPTION = 500;
const MAX_INPUT_BYTES = 8192;
const MAX_ROLE = 60;
const MAX_LANGUAGE = 16;
const ZONE = /^[A-Za-z][A-Za-z0-9_+/-]*$/;
const MAX_SENTENCE = 300;
const MAX_CONFIRM = 24;
const GONE = 'this action is no longer in the app';
const NOBODY = 'nobody is signed in';
const OFF = "the app's owner switched this off";
const CHAT_ONLY = "it needs the person's OK, which only a chat can ask for";
const UNCLEAR = "This can't be shown clearly";

export function defineAction<I extends z.ZodObject, O extends z.ZodType>(
  action: AppAction<I, O>
): AppAction<I, O> {
  return action;
}

export function actionsOf(ref: string): readonly AppAction[] {
  const agent = ref.split('@')[0] ?? '';
  const listed = own.agentActions ?? {};
  // Only an agent the app lists: an inherited name ("constructor") is none of them.
  return Object.hasOwn(listed, agent) ? (listed[agent] ?? []) : [];
}

export function definitionsOf(actions: readonly AppAction[]): Definition[] {
  const { sent, left } = sendable(actions);
  for (const [action, why] of left)
    console.error(`app action ${action.name} left out: ${why}`);
  return sent;
}

function sendable(actions: readonly AppAction[]) {
  const sent = new Map<string, Definition>();
  const left = new Map<AppAction, string>();
  for (const action of actions) {
    const found = sent.has(action.name)
      ? 'another action has its name'
      : sent.size === MAX_ACTIONS
        ? `an agent takes at most ${MAX_ACTIONS}`
        : definitionOf(action);
    if (typeof found === 'string') left.set(action, found);
    else sent.set(action.name, found);
  }
  return { sent: [...sent.values()], left };
}

function definitionOf(action: AppAction): Definition | string {
  if (!NAME.test(action.name))
    return 'its name is lower_snake_case, 2 to 41 characters';
  const description = action.description.trim().slice(0, MAX_DESCRIPTION);
  if (!description) return 'it has no description';
  let input: Record<string, unknown>;
  try {
    input = z.toJSONSchema(action.input, {
      target: 'draft-2020-12',
      io: 'input',
    });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  delete input.$schema; // tool parameters carry no dialect: the runtime checks them as 2020-12
  const json = JSON.stringify(input);
  // The runtime counts it as ASCII JSON: every other character is a 6-byte \uXXXX there.
  const bytes = json.length + 5 * (json.match(/[\u0080-\uffff]/g)?.length ?? 0);
  if (bytes > MAX_INPUT_BYTES)
    return `its input is over ${MAX_INPUT_BYTES} bytes as JSON Schema`;
  return { name: action.name, description, input };
}

export async function personOf(userId: string): Promise<AgentPerson> {
  try {
    const found = (await own.agentPerson?.(userId)) ?? {};
    const timezone = zoneOf(found.timezone);
    const language = found.language?.trim();
    return {
      ...(found.role ? { role: found.role.slice(0, MAX_ROLE) } : {}),
      ...(timezone ? { timezone } : {}),
      ...(language && language.length <= MAX_LANGUAGE ? { language } : {}),
    };
  } catch (error) {
    console.error('agentPerson failed', error);
    return {};
  }
}

// Only an IANA name ("Europe/Berlin"): the runtime refuses every turn of a person with another one.
function zoneOf(timezone: string | undefined): string | undefined {
  if (!timezone) return undefined;
  try {
    const found = new Intl.DateTimeFormat('en', {
      timeZone: timezone,
    }).resolvedOptions().timeZone;
    return ZONE.test(found) ? found : undefined;
  } catch {
    return undefined;
  }
}

/** A time in the person's own time zone, as they read it ("Thursday, 10 December 2026 at 13:00 (America/New_York)"). */
export function localTime(at: Date | string, me: Me): string {
  const timeZone = me.timezone ?? 'UTC';
  const when = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(new Date(at));
  return `${when} (${timeZone})`;
}

type Turn = {
  runId: string;
  userId: string;
  mode: 'chat' | 'oneoff';
  modes: () => Promise<SavedModes>;
  step?: StepOf;
};

// One app call: its answer already known (refused, or a change that ran before), another tab's, or the action to run.
type Plan =
  | { call: WaitingCall; answered: string }
  | { call: WaitingCall; elsewhere: true }
  | { call: WaitingCall; action: AppAction; me: Me; card: boolean };

/** A pause's app calls: look-ups and small changes run as the person, any other change once they approve its card. */
export async function settle(
  ref: string,
  waiting: readonly WaitingCall[],
  approve: Record<string, boolean> | null,
  turn: Turn
): Promise<Settled> {
  const asked = waiting.filter((w) => !w.external);
  const calls = waiting.filter((w) => w.external);
  const me = calls.length ? await signedIn(turn.userId) : null;
  const saved = calls.length ? await turn.modes() : {};
  const actions = actionsOf(ref);
  const plans = await Promise.all(
    calls.map((call) => planOf(call, actions, me, saved, turn))
  );
  if (plans.some((p) => 'elsewhere' in p)) return { follow: true };
  const cards = plans.flatMap((p) => ('card' in p && p.card ? [p] : []));
  if (!answersNow([...asked, ...cards.map((p) => p.call)], approve)) {
    const carded = await Promise.all(
      cards.map(async (p) => ({
        ...p.call,
        card: await cardOf(p.action, p.call.args, p.me),
      }))
    );
    return { ask: [...asked, ...carded] };
  }
  const answered = new Map<string, string>();
  const change = (p: Plan) => 'action' in p && p.action.kind !== 'look';
  // Changes one at a time, in order: a tab that finds one taken by another stops there and follows the run.
  for (const plan of plans.filter(change)) {
    const result = await resultOf(plan, approve, turn);
    if (typeof result !== 'string') return { follow: true };
    answered.set(plan.call.id, result);
  }
  await Promise.all(
    plans
      .filter((p) => !change(p))
      .map(async (p) => {
        const result = await resultOf(p, approve, turn);
        if (typeof result === 'string') answered.set(p.call.id, result);
      })
  );
  return {
    tools: [
      ...asked.map((a) => ({
        tool_call_id: a.id,
        confirmed: approve?.[a.id] === true,
      })),
      ...plans.map(({ call }) => ({
        tool_call_id: call.id,
        result: answered.get(call.id) ?? refused(FAILED),
      })),
    ],
  };
}

async function planOf(
  call: WaitingCall,
  actions: readonly AppAction[],
  me: Me | null,
  saved: SavedModes,
  turn: Turn
): Promise<Plan> {
  const action = actions.find((a) => `app_${a.name}` === call.tool);
  if (!action) return { call, answered: refused(GONE) };
  if (!me) return { call, answered: refused(NOBODY) };
  const chosen = Object.hasOwn(saved, action.name) ? saved[action.name] : null;
  if (chosen?.mode === 'deny') return { call, answered: refused(OFF) };
  if (action.kind === 'look') return { call, action, me, card: false };
  if (turn.mode === 'oneoff') return { call, answered: refused(CHAT_ONLY) };
  try {
    const rows = actionRows(turn.runId, me.id);
    await rows.record(call.id, {
      action: action.name,
      kind: action.kind === 'delete' ? 'delete' : 'change',
      args: call.args,
    });
    const now = await standing(rows, call.id);
    if (typeof now === 'string') return { call, answered: now };
    if (now) return { call, elsewhere: true };
  } catch (error) {
    console.error(`app action ${action.name} couldn't be recorded`, error);
    return { call, answered: refused(FAILED) };
  }
  return { call, action, me, card: asksFirst(action, chosen) };
}

async function resultOf(
  plan: Plan,
  approve: Record<string, boolean> | null,
  turn: Turn
): Promise<string | Elsewhere> {
  const { call } = plan;
  const { runId, step } = turn;
  if ('elsewhere' in plan) return ELSEWHERE;
  if ('answered' in plan) return told(call, step, plan.answered);
  const { action, me } = plan;
  if (action.kind === 'look')
    return shown(call, step, () => perform(action, call.args, me));
  const rows = actionRows(runId, me.id);
  try {
    // Only a card with a button to approve: one that couldn't say what it does offered only Not now.
    const approved =
      !plan.card ||
      (approve?.[call.id] === true &&
        (await cardOf(action, call.args, me)).confirm !== null);
    if (!approved) return await decline(rows, call.id);
    const args = await claim(rows, call.id);
    if (!args) return ELSEWHERE;
    return await shown(call, step, async () => {
      const result = await perform(action, args, me);
      await finish(rows, call.id, result).catch((error: unknown) =>
        console.error(`app action ${action.name} ran but wasn't marked`, error)
      );
      return result;
    });
  } catch (error) {
    console.error(`app action ${action.name} failed`, error);
    return told(call, step, refused(FAILED));
  }
}

// The call's step line: running while it works, then done or failed.
async function shown(
  call: WaitingCall,
  step: StepOf | undefined,
  work: () => Promise<string>
): Promise<string> {
  step?.(call.tool, 'started');
  const result = await work();
  step?.(call.tool, appOutcome(result) === 'done' ? 'completed' : 'failed');
  return result;
}

// An answer already known (refused, or given before): its step line, none for a change the person declined.
function told(
  call: WaitingCall,
  step: StepOf | undefined,
  result: string
): string {
  if (appOutcome(result) === 'declined') return result;
  step?.(call.tool, 'started');
  step?.(call.tool, appOutcome(result) === 'done' ? 'completed' : 'failed');
  return result;
}

async function cardOf(
  action: AppAction,
  args: Record<string, unknown>,
  me: Me
): Promise<ActionCard> {
  const unclear = (why: string) => ({
    title: action.title,
    sentence: why,
    confirm: null,
  });
  const input = action.input.safeParse(args);
  if (!input.success)
    return unclear(`${UNCLEAR}: ${z.prettifyError(input.error)}`);
  const { describe } = action;
  if (!describe) return unclear(`${UNCLEAR}: it doesn't say what it will do.`);
  try {
    const said = await readOnly(async () => describe(input.data, me));
    const sentence = said.sentence.trim().slice(0, MAX_SENTENCE);
    const confirm = said.confirm.trim();
    if (!sentence || !confirm || confirm.length > MAX_CONFIRM)
      return unclear(`${UNCLEAR}.`);
    return { title: action.title, sentence, confirm };
  } catch (error) {
    console.error(`app action ${action.name} couldn't describe itself`, error);
    return unclear(
      error instanceof PublicError ? error.message : `${UNCLEAR}.`
    );
  }
}

// `try action:<name>`: the chat's answer, or why the chat can't run it at all (`missing`, a failed try).
export async function tryAction(
  name: string,
  args: unknown
): Promise<{ result: unknown } | { missing: string } | null> {
  for (const actions of Object.values(own.agentActions ?? {})) {
    const action = actions.find((a) => a.name === name);
    if (!action) continue;
    const { sent, left } = sendable(actions);
    const why = sent.some((d) => d.name === name) ? null : left.get(action);
    if (why) return { missing: `the chat leaves ${name} out: ${why}` };
    const user = await currentUser().catch(() => null);
    if (!user) return { missing: `${NOBODY}: try it with --as <name>` };
    const me = await meOf(user);
    const given = (args ?? {}) as Record<string, unknown>;
    // A change runs at once here, as the test account: its card shows what the person would approve.
    const card =
      action.kind === 'look' ? null : await cardOf(action, given, me);
    const result = JSON.parse(await perform(action, given, me)) as object;
    return { result: card ? { card, ...result } : result };
  }
  return null;
}

async function signedIn(userId: string): Promise<Me | null> {
  const user = await currentUser().catch(() => null);
  return user?.id === userId ? meOf(user) : null;
}

async function meOf(user: Me): Promise<Me> {
  const { timezone } = await personOf(user.id);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    ...(timezone ? { timezone } : {}),
  };
}

// A look-up runs read-only; a change in the person's normal scope, as the page's own server function would.
async function perform(
  action: AppAction,
  args: unknown,
  me: Me
): Promise<string> {
  const input = action.input.safeParse(args);
  if (!input.success) return refused(z.prettifyError(input.error));
  const work = () => action.run(input.data, me);
  try {
    const found = await (action.kind === 'look' ? readOnly(work) : work());
    const data = action.output.safeParse(found);
    if (data.success) return JSON.stringify({ ok: true, data: data.data });
    console.error(
      `app action ${action.name}: its output doesn't match`,
      data.error
    );
    // A change that ran stays done: only its details are left out.
    return action.kind === 'look'
      ? refused(FAILED)
      : JSON.stringify({ ok: true });
  } catch (error) {
    console.error(`app action ${action.name} failed`, error);
    return refused(error instanceof PublicError ? error.message : FAILED);
  }
}

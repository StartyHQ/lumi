import type { ChatFile } from '@/lib/chat-files';
import { env } from '@/env';
import { fromPause } from '@/lib/agent-actions-core';
import {
  actionsOf,
  definitionsOf,
  personOf,
  settle,
  type ContinueTool,
  type SavedModes,
  type WaitingCall,
} from '@/lib/agent-actions.server';
import {
  relayAgentStream,
  workOf,
  type AgnoTool,
  type ChatStep,
  type StepOf,
} from '@/lib/agent-stream';
import { PublicError } from '@/lib/public-error';
import { refuseInReadOnly } from '@/lib/read-only.server';

// Starty's capabilities: ready-made AI agents, pipelines and jobs, run by Starty's capabilities
// service, and the app's own connector calls (runConnector). Server only: call these from server
// functions (*.functions.ts) or *.server.ts files. Every ref used here ('food_snap@1') is listed in
// capabilities.json at the app's root, with each place it's used, and so is every connector tool
// runConnector calls (under "$connectors", at its pinned version); Build checks that they match.

export type Json =
  string | number | boolean | null | Json[] | { [key: string]: Json };
type Outputs = { [name: string]: Json };

// One call is one run: the service runs every step, waits for slow ones (video, file work) itself
// and keeps the final result, whether or not anyone is asking.
export type CapabilityJob = {
  job_id: string;
  status: 'pending' | 'done' | 'failed' | 'canceled' | 'expired';
  stage?: string; // the step it's on, while pending
  progress?: number; // 0..1
  outputs?: Outputs; // the capability's final outputs, once done
  url?: string; // its first file or media, once done
  error?: string;
  message?: string;
  poll_after_s?: number; // when to ask again
  connector?: string | ConnectorTrigger | null; // with error 'connector_auth_required'
  cause?: ConnectorTrigger & { code?: string };
};

// An account a capability acts in: their Gmail, Slack, Notion... AI agents use the person's own
// (`end_user`: they connect it in the app). A pipeline's step uses either the person's own or the
// app's own (`app`: the owner connects it once in Starty, and people never see it); the owner can
// switch that in Starty at any time, so the app never assumes which: it asks Starty each time.
export type Connector = {
  toolkit: string;
  name: string;
  logo_url: string;
  account: 'end_user' | 'app';
  used_by: string[];
  status: 'connected' | 'not_connected' | 'expired';
  connection_id: string | null;
  // The person's own accounts only: the AI agents that use it, each on unless the person switched
  // it off for that agent (they choose per agent; the owner chooses which connectors exist).
  agents?: { agent: string; name: string; enabled: boolean }[];
  // Features that stop and ask for it while it isn't connected: connect before using them.
  required_by?: string[];
};

/** What the person must connect before a capability can go on. */
export type ConnectPrompt = {
  toolkit: string;
  name: string;
  logoUrl: string;
  account: 'end_user' | 'app';
  reason: 'not_connected' | 'expired';
};

type ConnectorTrigger = {
  connector?: string;
  toolkit?: string;
  name?: string;
  logo_url?: string;
  account?: string;
  reason?: string;
};

const AUTH_REQUIRED = 'connector_auth_required';
const NOT_SET_UP = "This feature isn't set up yet.";
const SWITCHED_OFF = 'This feature is switched off right now.';
const BUSY = 'This is busy right now. Please try again in a moment.';

/** Thrown by runCapability and runConnector when the person must connect an account first: catch it
 * in the server function with connectPromptOf and return the prompt, so the page shows "Connect <Name>". */
export class ConnectRequired extends PublicError {
  override name = 'ConnectRequired';
  constructor(readonly prompt: ConnectPrompt) {
    super(`Connect ${prompt.name} to use this.`);
  }
}

export function connectPromptOf(error: unknown): ConnectPrompt | null {
  return error instanceof ConnectRequired ? error.prompt : null;
}

// `fallback`: whose account it is when the service doesn't say: the person's for an AI agent, the
// app's for a pipeline's step (so a pipeline never offers the person a Connect by mistake).
function promptOf(
  trigger: ConnectorTrigger,
  fallback: ConnectPrompt['account']
): ConnectPrompt | null {
  const toolkit = trigger.connector ?? trigger.toolkit;
  if (!toolkit) return null;
  const account =
    trigger.account === 'app' || trigger.account === 'end_user'
      ? trigger.account
      : fallback;
  return {
    toolkit,
    name: trigger.name || toolkit,
    logoUrl: trigger.logo_url ?? '',
    account,
    reason: trigger.reason === 'expired' ? 'expired' : 'not_connected',
  };
}

/** The account a failed run was waiting for, when it failed for want of one. */
export function connectPromptOfJob(job: CapabilityJob): ConnectPrompt | null {
  const cause = job.cause ?? {};
  if (job.error !== AUTH_REQUIRED && cause.code !== AUTH_REQUIRED) return null;
  if (job.connector && typeof job.connector === 'object')
    return promptOf(job.connector, 'app');
  const loose = job as CapabilityJob & ConnectorTrigger;
  return promptOf(
    {
      ...cause,
      ...(loose.name ? { name: loose.name } : {}),
      ...(loose.logo_url ? { logo_url: loose.logo_url } : {}),
      ...(loose.account ? { account: loose.account } : {}),
      ...(loose.reason ? { reason: loose.reason } : {}),
      connector:
        typeof job.connector === 'string' ? job.connector : cause.connector,
    },
    'app'
  );
}

const FAILED = "That didn't work this time. Please try again.";
// How long a chat waits for the person's connections before it goes without them.
const CONNECTIONS_MS = 2500;
const SLOW = 'This is taking longer than usual. Please try again in a moment.';
const WAIT_S = 25; // how long the service holds a request open for a quick result
const LIMIT_MS = 45_000;
const BUSY_TRIES = 3; // a continue the runtime finds between two steps of the run
const BUSY_WAIT_MS = 1000;
const MAX_FOLLOWS = 10; // a tab following a run another tab answers: about as long as a change may run

// The runtime's 409 run_busy: the run is between two steps (another tab's answer going in), so asking again soon works.
class RunBusy extends PublicError {}

function settings() {
  const url = env.STARTY_CAPABILITIES_URL;
  const key = env.STARTY_CAPABILITIES_KEY;
  const app = env.STARTY_APP_ID;
  if (!url || !key || !app)
    throw new PublicError("This feature isn't switched on yet.");
  return { url, key, app };
}

/** Whether the app can call Starty's capabilities yet (they're saved and switched on). */
export function capabilitiesOn(): boolean {
  return Boolean(
    env.STARTY_CAPABILITIES_URL &&
    env.STARTY_CAPABILITIES_KEY &&
    env.STARTY_APP_ID
  );
}

async function send(path: string, init: RequestInit): Promise<Response> {
  if ((init.method ?? 'GET') !== 'GET')
    refuseInReadOnly('Changing Starty data');
  const { url, key } = settings();
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, ...init.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { code?: string };
    console.error(
      `capability call failed: ${response.status} ${body.code ?? ''}`
    );
    throw body.code === 'run_busy'
      ? new RunBusy(FAILED)
      : new PublicError(FAILED);
  }
  return response;
}

async function call<T>(path: string, init: RequestInit): Promise<T> {
  return (await (await send(path, init)).json()) as T;
}

function tenant(userId: string) {
  return `${settings().app}:${userId}`;
}

/** Where the browser sends one of the person's files: PUT it to `uploadUrl` with `method` and exactly
 * `headers` (straight to Starty's file store, never through this app), then call finishUpload. */
export type UploadTicket = {
  fileId: string;
  uploadUrl: string;
  method: string;
  headers: Record<string, string>;
  expiresAt: string;
};

/** One of the person's files, ready: pass `fileId` to any capability input that takes a file (its
 * contract says "takes the person's file"), or attach it to a message for an AI agent. Only this
 * person's runs can pass it. It's kept for good at `url`, a lasting public link (anyone given it can
 * open it): keep it on the row to show the file later. */
export type UploadedFile = {
  fileId: string;
  name: string;
  contentType: string;
  size: number;
  url: string;
};

type FileView = {
  file_id: string;
  name: string;
  content_type: string;
  size: number;
  url?: string | null;
};

// The service's own words when it refuses a file ("a file must be at most 50 MB"); anything else is
// the usual message.
async function upload<T>(
  path: string,
  body: Record<string, unknown>
): Promise<T> {
  refuseInReadOnly('An upload');
  const { url, key } = settings();
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const found = (await response.json().catch(() => ({}))) as {
    code?: string;
    message?: string;
  };
  if (!response.ok) {
    console.error(`upload failed: ${response.status} ${found.code ?? ''}`);
    if (found.code === 'file_refused' && found.message)
      throw new PublicError(sentence(found.message));
    throw new PublicError(FAILED);
  }
  return found as T;
}

function sentence(text: string) {
  const first = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

/** Starts an upload of one of the person's files: what the browser needs to send it (uploadFile in
 * src/lib/uploads.ts does the rest). `size` is the file's exact size in bytes. */
export async function startUpload(
  file: { name: string; contentType: string; size: number },
  { userId }: { userId: string }
): Promise<UploadTicket> {
  const found = await upload<{
    file_id: string;
    upload_url: string;
    method: string;
    headers: Record<string, string>;
    expires_at: string;
  }>('/files', {
    user_id: tenant(userId),
    name: file.name,
    content_type: file.contentType,
    size: file.size,
  });
  return {
    fileId: found.file_id,
    uploadUrl: found.upload_url,
    method: found.method,
    headers: found.headers,
    expiresAt: found.expires_at,
  };
}

/** Finishes an upload once the browser has sent it: the service checks it's the file that was
 * announced, and it's ready to use. */
export async function finishUpload(
  fileId: string,
  { userId }: { userId: string }
): Promise<UploadedFile> {
  const found = await upload<FileView>(
    `/files/${encodeURIComponent(fileId)}/complete`,
    { user_id: tenant(userId) }
  );
  return {
    fileId: found.file_id,
    name: found.name,
    contentType: found.content_type,
    size: found.size,
    url: found.url ?? '',
  };
}

/** The connectors the app uses that this person connects (AI agents', and the app's own on the
 * person's account; never the organization's accounts), with their status. An empty list when
 * nothing the app uses has any (yet: the owner can turn some on later). */
export async function connectors({
  userId,
  signal,
}: {
  userId: string;
  signal?: AbortSignal;
}): Promise<Connector[]> {
  const user = encodeURIComponent(tenant(userId));
  const found = await call<{ connectors?: Connector[] }>(
    `/connectors?user_id=${user}`,
    { method: 'GET', ...(signal ? { signal } : {}) }
  );
  return (found.connectors ?? []).filter((c) => c.account === 'end_user');
}

/** Starts connecting one of the person's accounts: either it's connected already, or the page
 * opens redirect_url (the account's own sign-in) and comes back to callbackUrl. */
export async function connectConnector(
  toolkit: string,
  { userId, callbackUrl }: { userId: string; callbackUrl: string }
): Promise<
  | { status: 'connected'; connection_id: string }
  | { status: 'redirect'; redirect_url: string; connection_id: string }
> {
  return call(`/connectors/${encodeURIComponent(toolkit)}/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: tenant(userId),
      callback_url: callbackUrl,
    }),
  });
}

/** Lets one AI agent use one of the person's accounts, or stops it (the account stays connected
 * for everything else). Only connectors the owner gave that agent can be switched. */
export async function setAgentConnector(
  toolkit: string,
  agent: string,
  { userId, enabled }: { userId: string; enabled: boolean }
): Promise<void> {
  await call(
    `/connectors/${encodeURIComponent(toolkit)}/agents/${encodeURIComponent(agent)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: tenant(userId), enabled }),
    }
  );
}

/** Disconnects one of the person's accounts (they can connect it again later). */
export async function disconnectConnector(
  toolkit: string,
  { userId }: { userId: string }
): Promise<void> {
  const user = encodeURIComponent(tenant(userId));
  await call(`/connectors/${encodeURIComponent(toolkit)}?user_id=${user}`, {
    method: 'DELETE',
  });
}

// The person's connected accounts, toolkit -> connection id, sent with an AI agent's message or a
// run of an older pipeline with a step on the person's account (a pipeline on the app's own account
// needs none: the service finds the app's account itself). One short read: if it fails or is slow the
// run still goes without it (the service finds the person's connected accounts itself), so it
// never holds up a chat.
async function connections(userId: string): Promise<Record<string, string>> {
  const found = await connectors({
    userId,
    signal: AbortSignal.timeout(CONNECTIONS_MS),
  }).catch(() => [] as Connector[]);
  return Object.fromEntries(
    found
      .filter((c) => c.status === 'connected' && c.connection_id)
      .map((c) => [c.toolkit, c.connection_id as string])
  );
}

async function submit(
  ref: string,
  inputs: Record<string, unknown>,
  userId: string,
  waitS: number,
  withConnectors = false
): Promise<CapabilityJob> {
  const body = {
    capability: ref,
    user_id: tenant(userId),
    inputs,
    wait_s: waitS,
    ...(withConnectors ? { connections: await connections(userId) } : {}),
  };
  return call<CapabilityJob>('/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Starts a capability that takes a while (its contract says "background") and returns at once.
 * Keep the job_id (in the database, or the page's URL) and follow it with useCapabilityJob.
 * `connectors: true` whenever its contract lists any connector: the owner can make a step use the
 * person's own account at any time, and then it needs their connections. */
export async function startCapability(
  ref: string,
  inputs: Record<string, unknown>,
  { userId, connectors }: { userId: string; connectors?: boolean }
): Promise<CapabilityJob> {
  return submit(ref, inputs, userId, 0, connectors);
}

/** Where a started capability is now; once done, its final outputs. */
export async function capabilityJob(
  jobId: string,
  { userId }: { userId: string }
): Promise<CapabilityJob> {
  const user = encodeURIComponent(tenant(userId));
  return call<CapabilityJob>(
    `/jobs/${encodeURIComponent(jobId)}?user_id=${user}`,
    { method: 'GET' }
  );
}

/** The person's own runs of a capability (`id@version`, or its `id` for every version), newest first,
 * kept a week: what a page shows again after a reload, or in another tab, when it didn't keep the job ids.
 * `pending: true` lists only the ones still running. */
export async function capabilityJobs(
  capability: string,
  { userId, pending }: { userId: string; pending?: boolean }
): Promise<(CapabilityJob & { capability: string; created_at: string })[]> {
  const params = new URLSearchParams({
    user_id: tenant(userId),
    capability,
    status: pending ? 'pending' : 'all',
  });
  const found = await call<{
    jobs?: (CapabilityJob & { capability: string; created_at: string })[];
  }>(`/jobs?${params}`, { method: 'GET' });
  return found.jobs ?? [];
}

/** Runs a quick capability (its contract says "quick") and returns its final outputs.
 * `connectors: true` only when its contract lists a connector that's the person's own account (an
 * older pipeline version); then it may throw ConnectRequired. An app's own account that isn't
 * connected is never offered to the person: it throws "This feature isn't set up yet." */
export async function runCapability(
  ref: string,
  inputs: Record<string, unknown>,
  { userId, connectors }: { userId: string; connectors?: boolean }
): Promise<Outputs> {
  let job = await submit(ref, inputs, userId, WAIT_S, connectors);
  const deadline = Date.now() + LIMIT_MS;
  while (job.status === 'pending' && Date.now() < deadline) {
    const pause = Math.min((job.poll_after_s ?? 2) * 1000, 5000);
    await new Promise((resolve) => setTimeout(resolve, pause));
    job = await capabilityJob(job.job_id, { userId });
  }
  if (job.status === 'pending') {
    console.error(`capability ${ref} still running: use startCapability`);
    throw new PublicError(SLOW);
  }
  if (job.status !== 'done') {
    console.error(`capability ${ref} ended ${job.status}: ${job.error ?? ''}`);
    const connect = connectPromptOfJob(job);
    if (connect?.account === 'end_user') throw new ConnectRequired(connect);
    throw new PublicError(connect ? NOT_SET_UP : FAILED);
  }
  return job.outputs ?? (job.url ? { url: job.url } : {});
}

/** What a connector tool answered; the app reads its `data`, shaped as that tool's pinned version. */
type ConnectorResult = {
  successful?: boolean;
  data?: Json;
  error?: string | null;
  run_id?: string;
};

/** Calls one connector tool from the app's own code, with no AI in between: a tool listed under
 * "$connectors" in capabilities.json, on the account declared there, with `args` as the tool takes
 * them. `userId` is the signed-in person: required for an `end_user` tool (their own account, which
 * they connect in the app), left out for an `app` one doing the app's own work (the organization's
 * account, connected in Starty). Resolves to the tool's output (`data`): check it before use, as the
 * tool's own shape. Throws ConnectRequired when the person must connect their account first (catch
 * it with connectPromptOf), and "This feature isn't set up yet." while the organization's account
 * isn't connected. */
export async function runConnector(
  toolkit: string,
  tool: string,
  args: Record<string, unknown>,
  { userId, connectionId }: { userId?: string; connectionId?: string } = {}
): Promise<Json> {
  refuseInReadOnly('A connector call');
  const { url, key, app } = settings();
  const response = await fetch(
    `${url}/connectors/${encodeURIComponent(toolkit)}/tools/${encodeURIComponent(tool)}/execute`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...(userId ? { user_id: tenant(userId) } : { app_id: app }),
        arguments: args,
        ...(connectionId ? { connection_id: connectionId } : {}),
      }),
    }
  );
  const found = (await response.json().catch(() => ({}))) as ConnectorResult & {
    code?: string;
    connector?: ConnectorTrigger;
  };
  if (response.ok && found.successful !== false) return found.data ?? null;
  console.error(
    `connector ${toolkit} ${tool} failed: ${response.status} ${found.code ?? ''}`
  );
  if (found.code === AUTH_REQUIRED) {
    const connect = promptOf(
      { connector: toolkit, ...found.connector },
      userId ? 'end_user' : 'app'
    );
    if (connect?.account === 'end_user') throw new ConnectRequired(connect);
    throw new PublicError(NOT_SET_UP);
  }
  if (found.code === 'connector_off') throw new PublicError(SWITCHED_OFF);
  if (found.code === 'connector_busy') throw new PublicError(BUSY);
  throw new PublicError(FAILED);
}

type AgentOptions = {
  userId: string;
  session: string;
  firstName?: string;
  // The person's uploads sent with this message (their fileIds, at most 10): the agent sees pictures,
  // reads documents, and can hand any of them to the capabilities it uses.
  files?: string[];
};
type AgentTool = {
  result?: unknown;
  tool_call_id?: string;
  tool_name?: string;
  tool_args?: Record<string, unknown>;
  requires_confirmation?: boolean;
  confirmed?: boolean | null;
  external_execution_required?: boolean;
};
type AgentRun = {
  run_id?: string;
  status?: string;
  content?: unknown;
  tools?: AgentTool[];
};

/** What an AI agent stopped to ask the person: actions it wants to take in their accounts (send this
 * email) that the owner set to need their approval, and in <AgentChat> the app's own changes, which it
 * shows and answers itself (a one-off agent refuses those). Show it with <ApprovePrompt> and answer with
 * answerAgentApproval; until then the agent does nothing and the chat waits. */
export type ApprovalRequest = {
  runId: string;
  actions: WaitingCall[];
};

// As the service keeps it with a chat: only the app's own calls say external.
type StoredApproval = {
  runId: string;
  actions: (Omit<WaitingCall, 'external'> & { external?: boolean })[];
};

/** An AI agent's answer: its reply, an account to connect first, or actions to approve. */
export type AgentAnswer = {
  reply: string;
  connect: ConnectPrompt | null;
  approval: ApprovalRequest | null;
};

const FORM_HEADERS = { 'Content-Type': 'application/x-www-form-urlencoded' };

function waitingOf(run: AgentRun): WaitingCall[] {
  return (run.tools ?? []).flatMap((t) => {
    const external =
      !t.requires_confirmation && t.external_execution_required === true;
    const waiting = external
      ? t.result == null
      : t.requires_confirmation && t.confirmed == null;
    return waiting && t.tool_call_id
      ? [
          {
            id: t.tool_call_id,
            tool: t.tool_name ?? '',
            args: t.tool_args ?? {},
            external,
          },
        ]
      : [];
  });
}

function storedApproval(
  stored: StoredApproval | null | undefined
): ApprovalRequest | null {
  if (!stored) return null;
  const actions = stored.actions.map((a) => ({
    ...a,
    external: a.external === true,
  }));
  return { runId: stored.runId, actions };
}

function approvalOf(run: AgentRun): ApprovalRequest | null {
  if (run.status?.toUpperCase() !== 'PAUSED' || !run.run_id) return null;
  const actions = waitingOf(run);
  return actions.some((a) => !a.external)
    ? { runId: run.run_id, actions }
    : null;
}

function answerOf(run: AgentRun): AgentAnswer {
  const approval = approvalOf(run);
  // A paused run's own text ("I have tools to execute...") isn't for the person: the card says it.
  return {
    reply: approval ? '' : textOf(run),
    connect: agentPrompt(run),
    approval,
  };
}

type AgentTurn = ReturnType<typeof agentTurn>;

// A run and each of its continues send the same factory input: every continue builds the agent again.
function agentTurn(
  ref: string,
  options: AgentOptions,
  mode: 'chat' | 'oneoff'
) {
  const user = tenant(options.userId);
  let input: Promise<Record<string, unknown>> | undefined;
  let modes: Promise<SavedModes> | undefined;
  const form = async (files?: string[]) => ({
    user_id: user,
    session_id: `${user}/${options.session}`,
    factory_input: JSON.stringify({
      ...(await (input ??= inputOf(ref, options, mode))),
      ...(files?.length ? { files } : {}),
    }),
  });
  return {
    form,
    settle: (
      runId: string,
      waiting: readonly WaitingCall[],
      approve: Record<string, boolean> | null,
      step?: StepOf
    ) =>
      settle(ref, waiting, approve, {
        runId,
        userId: options.userId,
        mode,
        step,
        modes: () => (modes ??= savedModes(ref)),
      }),
    continue: async (runId: string, tools: ContinueTool[]) => {
      const path = `/agents/capability/runs/${encodeURIComponent(runId)}/continue`;
      const body = new URLSearchParams({
        ...(await form()),
        tools: JSON.stringify(tools),
      });
      for (let tries = 1; ; tries += 1) {
        try {
          return await send(path, {
            method: 'POST',
            headers: FORM_HEADERS,
            body,
          });
        } catch (error) {
          if (!(error instanceof RunBusy) || tries === BUSY_TRIES) throw error;
          await new Promise((wait) => setTimeout(wait, BUSY_WAIT_MS));
        }
      }
    },
    // The run as it goes on elsewhere, from the pause that waited on `calls` (from its start without them).
    follow: async (runId: string, calls: readonly string[]) => {
      const resumed = await send(
        `/agents/capability/runs/${encodeURIComponent(runId)}/resume`,
        {
          method: 'POST',
          headers: FORM_HEADERS,
          body: new URLSearchParams({
            session_id: `${user}/${options.session}`,
          }),
        }
      );
      return calls.length ? fromPause(legOf(resumed), calls) : legOf(resumed);
    },
  };
}

// What the owner chose for each of the agent's app actions (on, ask the person first, off); none if unknown.
async function savedModes(ref: string): Promise<SavedModes> {
  const params = new URLSearchParams({ capability: ref, app: settings().app });
  const found = await call<{ actions?: SavedModes }>(
    `/agents/capability/app-actions?${params}`,
    { method: 'GET' }
  ).catch(() => null);
  return found?.actions ?? {};
}

async function inputOf(
  ref: string,
  { userId, firstName }: AgentOptions,
  mode: 'chat' | 'oneoff'
): Promise<Record<string, unknown>> {
  const actions = actionsOf(ref);
  const [sent, person] = await Promise.all([
    connections(userId),
    personOf(userId),
  ]);
  const endUser = {
    ...(firstName ? { first_name: firstName } : {}),
    ...person,
  };
  return {
    capability: ref,
    ...(Object.keys(endUser).length ? { end_user: endUser } : {}),
    connections: sent,
    // A runtime from before app actions refuses these two: only an agent with actions sends them (end_user goes to every agent).
    ...(actions.length ? { app_actions: definitionsOf(actions), mode } : {}),
  };
}

function legOf(response: Response): ReadableStream<Uint8Array> {
  if (!response.body) throw new PublicError(FAILED);
  return response.body;
}

function relayTurn(
  agent: AgentTurn,
  runId: string | undefined,
  first: (step: StepOf) => Promise<ReadableStream<Uint8Array>>
): ReadableStream<Uint8Array> {
  let follows = 0;
  return relayAgentStream(first, {
    runId,
    failed: FAILED,
    connectOf,
    settle: async (paused, step) => {
      const run = paused as AgentRun;
      if (!run.run_id) return null;
      const waiting = waitingOf(run);
      const next = await agent.settle(run.run_id, waiting, null, step);
      if ('ask' in next)
        return { approval: { runId: run.run_id, actions: next.ask } };
      const going =
        'tools' in next
          ? await agent.continue(run.run_id, next.tools).catch(stillBusy)
          : null;
      if (going) return { leg: legOf(going) };
      // Another tab runs one of its changes, or is giving the run its answers: follow the run on from this pause.
      if (follows++ === MAX_FOLLOWS) return null;
      const calls = waiting.map((w) => w.id);
      return { leg: await agent.follow(run.run_id, calls) };
    },
  });
}

function stillBusy(error: unknown): null {
  if (error instanceof RunBusy) return null;
  throw error;
}

async function settled(agent: AgentTurn, run: AgentRun): Promise<AgentRun> {
  for (;;) {
    const paused = run.status?.toUpperCase() === 'PAUSED' ? run.run_id : null;
    const next = paused
      ? await agent.settle(paused, waitingOf(run), null)
      : null;
    if (!paused || !next || !('tools' in next)) return run;
    const response = await agent.continue(paused, next.tools);
    run = finalRun(await response.text(), paused);
  }
}

function textOf(run: AgentRun) {
  return typeof run.content === 'string' ? run.content : '';
}

// A connector tool answers {"connector_auth_required": {...}} when the person must connect first.
function agentPrompt(run: AgentRun): ConnectPrompt | null {
  for (const tool of run.tools ?? []) {
    if (typeof tool.result !== 'string' || !tool.result.includes(AUTH_REQUIRED))
      continue;
    try {
      const parsed = JSON.parse(tool.result) as Record<string, unknown>;
      const trigger = parsed[AUTH_REQUIRED];
      if (trigger && typeof trigger === 'object')
        return promptOf(trigger as ConnectorTrigger, 'end_user');
    } catch {
      // not a trigger
    }
  }
  return null;
}

const connectOf = (tool: unknown) =>
  agentPrompt({ tools: [tool as AgentTool] });

/** Sends a message to an AI agent capability and returns its reply. Every AI agent goes through
 * this, with connectors or not: the app's owner can turn connectors on for an agent at any time,
 * and the app then works with them as it is. Each use has its own session; the agent remembers
 * each person across sessions. Sends the person's connected accounts, and returns `connect` when
 * the agent needs one they haven't connected (always null for an agent without connectors). After
 * they connect, send `Connected <Name>.` in the same session and the agent picks the task up.
 * `approval` is set when it stopped to ask before acting (an email to send): show <ApprovePrompt>
 * and answer with answerAgentApproval; never send "yes" as a new message (the agent wouldn't see the
 * waiting action). */
export async function askConnectedAgent(
  ref: string,
  message: string,
  options: AgentOptions
): Promise<AgentAnswer> {
  const agent = agentTurn(ref, options, 'oneoff');
  const run = await call<AgentRun>('/agents/capability/runs', {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      message,
      stream: 'false',
      ...(await agent.form(options.files)),
    }),
  });
  return answerOf(await settled(agent, run));
}

/** The person's answer to an agent's approval request: `approve` per action id (true = do it, false =
 * don't). The agent then carries on in the same run, so it still has the whole request, and answers
 * as askConnectedAgent does (it may stop to ask again). Only the actions the agent asked for can be
 * approved: the service reads them from the run itself. */
export async function answerAgentApproval(
  ref: string,
  request: ApprovalRequest,
  approve: Record<string, boolean>,
  options: AgentOptions
): Promise<AgentAnswer> {
  // The run already has the message's files: an answer sends none.
  const agent = agentTurn(ref, options, 'oneoff');
  // No chat to read the run from: a one-off agent's app calls are look-ups only, run as the person.
  const next = await agent.settle(request.runId, request.actions, approve);
  const tools = 'tools' in next ? next.tools : [];
  const response = await agent.continue(request.runId, tools);
  return answerOf(
    await settled(agent, finalRun(await response.text(), request.runId))
  );
}

// The continue route answers with the run's events (`event: X` / `data: {...}`): the last one that
// ends it says how. RunCompleted carries the reply, RunPaused what to approve next.
function finalRun(stream: string, runId: string): AgentRun {
  let last: AgentRun | null = null;
  for (const block of stream.split('\n\n')) {
    const name = /^event: *(.+)$/m.exec(block)?.[1]?.trim();
    const data = /^data: *(.+)$/m.exec(block)?.[1];
    if (!name || !data) continue;
    if (name === 'RunError') throw new PublicError(FAILED);
    if (name !== 'RunCompleted' && name !== 'RunPaused') continue;
    const event = JSON.parse(data) as AgentRun;
    last = {
      ...event,
      run_id: event.run_id ?? runId,
      status: name === 'RunPaused' ? 'PAUSED' : 'COMPLETED',
    };
  }
  if (!last) throw new PublicError(FAILED);
  return last;
}

/** An AI agent's turn, streamed: the person's message (with the files they attached: fileIds from
 * finishUpload), or their answer to what it asked to approve.
 * Agno's events go on to the browser as server-sent events the moment they arrive (relayAgentStream),
 * for <AgentChat> to show as they come. `chat` is `<agent id>:<chat id>`: each chat with an agent is its own conversation. */
export async function streamAgentTurn(
  ref: string,
  turn:
    | { message: string; files?: string[] }
    | { request: { runId: string }; approve: Record<string, boolean> },
  options: AgentOptions
): Promise<ReadableStream<Uint8Array>> {
  const agent = agentTurn(ref, options, 'chat');
  if ('request' in turn) {
    const { request, approve } = turn;
    return relayTurn(agent, request.runId, (step) =>
      goOn(agent, request.runId, approve, options, step)
    );
  }
  // In the background: the turn goes on when the page closes or reloads, and the reopened
  // chat follows it again (resumeAgentTurn). Only Stop ends it (stopAgentTurn).
  const response = await send('/agents/capability/runs', {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      ...(await agent.form(turn.files)),
      message: turn.message,
      stream: 'true',
      background: 'true',
    }),
  });
  return relayTurn(agent, undefined, async () => legOf(response));
}

/** Follows a turn still going in one of the person's chats (after a reload, or from another tab): every
 * event from its start again, then the rest live, relayed like streamAgentTurn. `chat` is the chat it's in. */
export async function resumeAgentTurn(
  ref: string,
  runId: string,
  options: AgentOptions
): Promise<ReadableStream<Uint8Array>> {
  const agent = agentTurn(ref, options, 'chat');
  return relayTurn(agent, runId, (step) =>
    goOn(agent, runId, null, options, step)
  );
}

// A paused run goes on with the app's answers (and the person's, given `approve`); else its turn is followed.
async function goOn(
  agent: AgentTurn,
  runId: string,
  approve: Record<string, boolean> | null,
  options: AgentOptions,
  step: StepOf
): Promise<ReadableStream<Uint8Array>> {
  // What the run waits on comes from the chat itself: the browser only says what was approved.
  const waiting = await waitingCalls(runId, options);
  const next = waiting && (await agent.settle(runId, waiting, approve, step));
  const going =
    next &&
    'tools' in next &&
    (await agent.continue(runId, next.tools).catch(() => null));
  if (going) return legOf(going);
  // Answered elsewhere, or no longer this pause: the run from the pause the person answered, which this tab showed.
  return agent.follow(runId, Object.keys(approve ?? {}));
}

async function waitingCalls(
  runId: string,
  { userId, session }: AgentOptions
): Promise<WaitingCall[] | null> {
  const params = new URLSearchParams({ user_id: tenant(userId) });
  const found = await call<{ approval?: StoredApproval | null }>(
    `/agents/capability/chats/${encodeURIComponent(session)}?${params}`,
    { method: 'GET' }
  ).catch(() => null);
  const approval = storedApproval(found?.approval);
  return approval?.runId === runId ? approval.actions : null;
}

/** Stops a turn of one of the person's chats: it keeps what it wrote. A finished turn stays as it is. */
export async function stopAgentTurn(
  runId: string,
  { userId, session }: { userId: string; session: string }
): Promise<void> {
  const user = tenant(userId);
  await send(`/agents/capability/runs/${encodeURIComponent(runId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      user_id: user,
      session_id: `${user}/${session}`,
    }),
  });
}

/** One chat with an AI agent, as the list shows it. */
export type ChatSummary = {
  chat: string;
  title: string;
  updatedAt: string | null;
};

/** The person's chats with one AI agent (its capability id), newest first. */
export async function listChats(
  agent: string,
  { userId }: { userId: string }
): Promise<ChatSummary[]> {
  const params = new URLSearchParams({ user_id: tenant(userId), agent });
  const found = await call<{
    chats?: { chat: string; title: string; updated_at: string | null }[];
  }>(`/agents/capability/chats?${params}`, { method: 'GET' });
  return (found.chats ?? []).map((c) => ({
    chat: c.chat,
    title: c.title,
    updatedAt: c.updated_at,
  }));
}

/** A message of an earlier chat, as the live turn showed it: the tools' steps and files, never their results. */
export type ChatHistoryMessage = {
  role: 'user' | 'assistant';
  content: string;
  steps?: ChatStep[];
  files?: ChatFile[];
  seconds?: number;
  stopped?: boolean; // the person stopped it: it keeps what it wrote by then
  failed?: boolean; // it ended before it finished
};

type StoredMessage = {
  role?: unknown;
  content?: unknown;
  tools?: unknown;
  seconds?: unknown;
  status?: unknown;
};

/** A chat's messages so far, what it still waits to have approved, and the turn still going, if any
 * (`running`: follow it with resumeAgentTurn). */
export async function openChat(
  chat: string,
  { userId }: { userId: string }
): Promise<{
  messages: ChatHistoryMessage[];
  approval: ApprovalRequest | null;
  running: { runId: string } | null;
}> {
  const params = new URLSearchParams({
    user_id: tenant(userId),
    tools: 'true',
  });
  let found: {
    messages?: unknown;
    approval?: StoredApproval | null;
    running?: { runId?: unknown } | null;
  };
  try {
    found = await call(
      `/agents/capability/chats/${encodeURIComponent(chat)}?${params}`,
      { method: 'GET' }
    );
  } catch {
    return { messages: [], approval: null, running: null }; // a new chat has nothing yet
  }
  const stored = Array.isArray(found.messages) ? found.messages : [];
  const approval = storedApproval(found.approval);
  // Waiting on any of the app's own calls: following the turn answers them, or shows their cards (resumeAgentTurn).
  const answering = approval?.actions.some((a) => a.external)
    ? approval.runId
    : null;
  const runId = answering ?? found.running?.runId;
  return {
    messages: stored.flatMap((m) =>
      m && typeof m === 'object' ? historyOf(m as StoredMessage) : []
    ),
    approval: answering ? null : approval,
    running: typeof runId === 'string' && runId ? { runId } : null,
  };
}

// Built field by field, so nothing else the service stores with a turn reaches the page.
function historyOf(stored: StoredMessage): ChatHistoryMessage[] {
  const content = typeof stored.content === 'string' ? stored.content : '';
  if (stored.role === 'user') return [{ role: 'user', content }];
  if (stored.role !== 'assistant') return [];
  const tools = (Array.isArray(stored.tools) ? stored.tools : []).filter(
    (t): t is AgnoTool => Boolean(t) && typeof t === 'object'
  );
  const { steps, files } = workOf(tools, connectOf);
  const stopped = stored.status === 'stopped';
  const failed = stored.status === 'failed';
  if (!content && !steps.length && !stopped && !failed) return [];
  const { seconds } = stored;
  return [
    {
      role: 'assistant',
      content,
      ...(steps.length ? { steps } : {}),
      ...(files.length ? { files } : {}),
      ...(stopped ? { stopped } : {}),
      ...(failed ? { failed } : {}),
      // 0 is a run that kept no time: its step line leaves the time out.
      ...(typeof seconds === 'number' && seconds > 0 ? { seconds } : {}),
    },
  ];
}

/** Deletes one of the person's chats (its messages; what the agent remembers about them stays). */
export async function deleteChat(
  chat: string,
  { userId }: { userId: string }
): Promise<void> {
  const params = new URLSearchParams({ user_id: tenant(userId) });
  await send(`/agents/capability/chats/${encodeURIComponent(chat)}?${params}`, {
    method: 'DELETE',
  });
}

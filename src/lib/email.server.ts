import { env } from '@/env';
import { refuseInReadOnly } from '@/lib/read-only.server';

// The app's account emails (confirmations, receipts, reminders, the owner's copy of a form or an
// order) through the project's email. Never throws: whether an order or a booking worked is
// decided by saving it, never by its email.

export type Recipient = string | { address: string; name?: string };

export interface Email {
  to: Recipient | Recipient[];
  subject: string;
  html: string;
  text: string;
  /** Where replies go: the visitor's address on the owner's copy of a contact form. */
  replyTo?: string;
  /** The name people see as the sender. Default: the product's name. */
  fromName?: string;
  /** One key per message, e.g. `order-confirmed-${order.id}`: a retry never sends it twice. */
  key: string;
}

const SEND_MS = 20_000;
// The project's email is still being set up: one more try with the same key.
const NOT_READY = 'EMAIL_NOT_READY';
const NOT_READY_MAX_S = 5;

type Answer = {
  sent: boolean;
  status: number;
  code: string | null;
  retryAfter: string | null;
};

export async function sendEmail(email: Email): Promise<boolean> {
  // The one throw: an AI agent's look-up that tries to send is a bug, not a failed email.
  refuseInReadOnly('sendEmail');
  const url = env.STARTY_EMAIL_URL;
  const token = env.STARTY_EMAIL_TOKEN;
  if (!url || !token) {
    console.warn('email: skipped (not set up)', email.key);
    return false;
  }
  let answer = await post(url, token, email);
  if (answer.status === 503 && answer.code === NOT_READY) {
    const seconds = Number(answer.retryAfter);
    const wait =
      Number.isFinite(seconds) && seconds > 0
        ? Math.min(seconds, NOT_READY_MAX_S)
        : NOT_READY_MAX_S;
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    answer = await post(url, token, email);
  }
  if (answer.sent) return true;
  console.error('email: not sent', email.key, answer.status, answer.code);
  return false;
}

/** Everything people typed goes through this before it goes into `html`. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function post(url: string, token: string, email: Email): Promise<Answer> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': email.key,
      },
      body: JSON.stringify({
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        reply_to: email.replyTo,
        from_name: email.fromName,
      }),
      signal: AbortSignal.timeout(SEND_MS),
    });
    const result = (await res.json().catch(() => null)) as {
      status?: string;
      error?: { code?: string };
    } | null;
    return {
      // "rejected": every recipient is on the suppression list.
      sent: res.ok && result?.status === 'sent',
      status: res.status,
      code: result?.error?.code ?? result?.status ?? null,
      retryAfter: res.headers.get('Retry-After'),
    };
  } catch (error) {
    // No answer (a timeout or a network error): the same key is safe to send again later.
    return {
      sent: false,
      status: 0,
      code: error instanceof Error ? error.name : 'error',
      retryAfter: null,
    };
  }
}

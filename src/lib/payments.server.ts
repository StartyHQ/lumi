import { z } from 'zod';

import { env } from '@/env';
import { refuseInReadOnly } from '@/lib/read-only.server';

// Above the backend's own limit for one call (four Stripe calls of 20 s).
const TIMEOUT_MS = 90_000;
const TOLERANCE_S = 300;
const MAX_HEADER = 4096;
const MAX_BODY = 65_536;
const NOT_READY = new Set([
  'PAYMENTS_NOT_SET_UP',
  'PAYMENTS_NOT_PROVISIONED',
  'PAYMENTS_MODE_UNAVAILABLE',
  'PAYMENTS_NOT_CONNECTED',
  'PAYMENTS_NOT_READY',
  'UNAUTHORIZED',
]);

export type StripeReason = {
  type: string | null;
  code: string | null;
  decline_code: string | null;
  param: string | null;
  message: string | null;
};

export class PaymentsError extends Error {
  override name = 'PaymentsError';

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly stripe: StripeReason | null = null,
    readonly retryAfter: number | null = null
  ) {
    super(message);
  }

  // The owner hasn't finished connecting Stripe: the app says payments aren't available yet.
  get notReady() {
    return NOT_READY.has(this.code);
  }
}

// Which Stripe mode the account is in stays out on purpose: the app is the same in both.
export type PaymentsAccount = {
  status: string;
  ready: boolean;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  country: string | null;
  default_currency: string | null;
};

export type Interval = 'day' | 'week' | 'month' | 'year';

export type LineItem = {
  name: string;
  description?: string;
  unit_amount: number;
  currency: string;
  quantity: number;
  recurring?: { interval: Interval; interval_count?: number };
};

export type CheckoutRequest = {
  mode: 'payment' | 'subscription';
  line_items: LineItem[];
  success_url: string;
  cancel_url: string;
  customer?: string;
  customer_email?: string;
  client_reference_id?: string;
  metadata?: Record<string, string>;
  trial_period_days?: number;
  allow_promotion_codes?: boolean;
  billing_address_collection?: 'auto' | 'required';
  shipping_countries?: string[];
  phone_number_collection?: boolean;
};

export type CheckoutSession = {
  id: string;
  mode: 'payment' | 'subscription';
  status: 'open' | 'complete' | 'expired';
  payment_status: 'paid' | 'unpaid' | 'no_payment_required';
  amount_total: number;
  currency: string;
  customer: string | null;
  customer_email: string | null;
  client_reference_id: string | null;
  metadata: Record<string, string>;
  payment_intent: string | null;
  subscription: string | null;
};

export type Subscription = {
  id: string;
  status: string;
  customer: string;
  cancel_at_period_end: boolean;
  cancel_at: string | null;
  current_period_end: string | null;
  metadata: Record<string, string>;
};

export type Invoice = { id: string; subscription: string | null };

export type Charge = {
  id: string;
  refunded: boolean;
  payment_intent: string | null;
};

export type Refund = {
  id: string;
  status: string;
  amount: number;
  payment_intent: string | null;
};

export type RefundRequest = {
  payment_intent: string;
  amount?: number;
  reason?: 'duplicate' | 'fraudulent' | 'requested_by_customer';
  metadata?: Record<string, string>;
};

const eventSchema = z.object({
  seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  id: z.string().startsWith('evt_'),
  type: z.string(),
  created: z.string(),
  object: z.object({ id: z.string(), type: z.string() }),
});

export type PaymentsEvent = z.infer<typeof eventSchema>;

export function paymentsSetUp() {
  return Boolean(env.STARTY_PAYMENTS_URL && env.STARTY_PAYMENTS_TOKEN);
}

export function getPaymentsAccount() {
  return call<PaymentsAccount>('GET', '/account');
}

export function createCheckoutSession(
  request: CheckoutRequest,
  idempotencyKey?: string
) {
  return call<{ id: string; url: string; expires_at: string }>(
    'POST',
    '/checkout-sessions',
    request,
    idempotencyKey
  );
}

export function getCheckoutSession(id: string) {
  return call<CheckoutSession>('GET', `/checkout-sessions/${pathId(id)}`);
}

export function getSubscription(id: string) {
  return call<Subscription>('GET', `/subscriptions/${pathId(id)}`);
}

export function getInvoice(id: string) {
  return call<Invoice>('GET', `/invoices/${pathId(id)}`);
}

export function getCharge(id: string) {
  return call<Charge>('GET', `/charges/${pathId(id)}`);
}

export function getRefund(id: string) {
  return call<Refund>('GET', `/refunds/${pathId(id)}`);
}

export function cancelSubscription(id: string, atPeriodEnd = true) {
  return call<Subscription>('POST', `/subscriptions/${pathId(id)}/cancel`, {
    at_period_end: atPeriodEnd,
  });
}

export function resumeSubscription(id: string) {
  return call<Subscription>('POST', `/subscriptions/${pathId(id)}/resume`);
}

export function createRefund(request: RefundRequest, idempotencyKey: string) {
  return call<Refund>('POST', '/refunds', request, idempotencyKey);
}

export function createPortalSession(customer: string, returnUrl: string) {
  return call<{ url: string }>('POST', '/portal-sessions', {
    customer,
    return_url: returnUrl,
  });
}

export function listPaymentsEvents(after: number, limit = 100) {
  return call<{ events: PaymentsEvent[]; next: number | null }>(
    'GET',
    `/events?after=${after}&limit=${limit}`
  );
}

// Checks Starty-Signature on the raw body, like Stripe's: t=<seconds>,v1=<hex>[,v1=<hex>].
export async function verifyPaymentsWebhook(
  request: Request
): Promise<PaymentsEvent> {
  const secret = env.STARTY_PAYMENTS_WEBHOOK_SECRET;
  if (!secret) {
    throw new PaymentsError(0, 'PAYMENTS_NOT_SET_UP', 'No payments yet.');
  }
  const header = request.headers.get('Starty-Signature') ?? '';
  const size = Number(request.headers.get('Content-Length') ?? 0);
  if (header.length > MAX_HEADER || size > MAX_BODY) throw refused();
  const body = await request.text();
  let time: string | undefined;
  const signatures: string[] = [];
  for (const item of header.split(',')) {
    const at = item.indexOf('=');
    const name = item.slice(0, at);
    const value = item.slice(at + 1);
    if (name === 't') {
      if (time !== undefined) throw refused();
      time = value;
    } else if (name === 'v1') {
      signatures.push(value);
    }
  }
  if (!time || !/^\d{1,16}$/.test(time) || signatures.length === 0) {
    throw refused();
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signed = encoder.encode(`${time}.${body}`);
  let valid = false;
  for (const signature of signatures) {
    if (/^[0-9a-f]{64}$/.test(signature)) {
      const mac = Uint8Array.from(signature.match(/../g) ?? [], (pair) =>
        parseInt(pair, 16)
      );
      valid ||= await crypto.subtle.verify('HMAC', key, mac, signed);
    }
  }
  if (!valid || Math.abs(Date.now() / 1000 - Number(time)) > TOLERANCE_S) {
    throw refused();
  }
  const event = eventSchema.safeParse(JSON.parse(body));
  if (!event.success) throw refused();
  return event.data;
}

function refused() {
  return new PaymentsError(400, 'INVALID_SIGNATURE', 'Not from Starty.');
}

function pathId(id: string) {
  return encodeURIComponent(id);
}

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  idempotencyKey?: string
): Promise<T> {
  if (method === 'POST') refuseInReadOnly('A payments change');
  if (!env.STARTY_PAYMENTS_URL || !env.STARTY_PAYMENTS_TOKEN) {
    console.info('payments: skipped (not set up)');
    throw new PaymentsError(0, 'PAYMENTS_NOT_SET_UP', 'No payments yet.');
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.STARTY_PAYMENTS_TOKEN}`,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let response: Response;
  try {
    response = await fetch(`${env.STARTY_PAYMENTS_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new PaymentsError(0, 'PAYMENTS_UNREACHABLE', 'No answer.');
  }
  if (response.ok) return response.json<T>();
  const answer = await response
    .json<{
      error?: { code?: string; message?: string; stripe?: StripeReason };
    }>()
    .catch(() => null);
  const error = answer?.error;
  throw new PaymentsError(
    response.status,
    error?.code ?? 'INTERNAL',
    error?.message ?? response.statusText,
    error?.stripe ?? null,
    Number(response.headers.get('Retry-After')) || null
  );
}

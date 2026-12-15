import type {
  Item,
  Props,
  PropValue,
  ServerProps,
} from '@/lib/analytics-events';

// What the /api/a relay and trackServer keep of an event. No runtime imports: Node tests load it.

// Where an event came from: only 'server' events may start an email about a cart.
export const FROM = '$from';
export const MAX_ITEMS = 20;
export const MAX_ITEM_KEYS = 20;
export const MAX_SENT_AT = 64;
// The analytics service reads only RFC 3339 times: anything else would be no time at all.
export const RFC3339 =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
// The secret key would let a browser set who someone is, merge people, or pass as the server.
export const SERVER_ONLY =
  /^\$(ip|raw_user_agent|set|set_once|unset|create_alias|merge_dangerously|from)$/;
// Never stored, even if the app sends them.
export const PRIVATE = /^(email|password|phone|token|secret)$/i;
// The page the browser stamps on its events (analytics.ts), with $screen_width.
const PAGE_TEXT = [
  '$session_id',
  '$current_url',
  '$pathname',
  '$referrer',
] as const;
export const MAX_PAGE_TEXT = 2048;

// Strings, numbers, booleans and null; server events also keep one `items` list of flat objects.
export function kept(
  props: Record<string, unknown>,
  options: { items: boolean }
): ServerProps {
  const result: ServerProps = {};
  for (const [key, value] of Object.entries(props)) {
    if (SERVER_ONLY.test(key) || PRIVATE.test(key)) continue;
    if (isScalar(value)) {
      result[key] = value;
    } else if (options.items && key === 'items' && Array.isArray(value)) {
      result[key] = keptItems(value);
    }
  }
  return result;
}

// The browser's page for a sign-up the server counts (pageContext()): never who someone is.
export function pageProps(raw: unknown): Props {
  const result: Props = {};
  if (!isObject(raw)) return result;
  for (const key of PAGE_TEXT) {
    const value = raw[key];
    if (typeof value === 'string' && value.length <= MAX_PAGE_TEXT)
      result[key] = value;
  }
  const width = raw.$screen_width;
  if (typeof width === 'number' && Number.isSafeInteger(width) && width >= 0)
    result.$screen_width = width;
  return result;
}

// Last, so it replaces whatever the app or the browser sent.
export function stamped(
  props: ServerProps,
  from: 'browser' | 'server'
): ServerProps {
  return { ...props, [FROM]: from };
}

// The browser's own send time lets the analytics service correct its clock; else the server's.
export function sentAt(raw: unknown, nowMs: number): string {
  if (
    typeof raw === 'string' &&
    raw.length <= MAX_SENT_AT &&
    RFC3339.test(raw) &&
    Number.isFinite(Date.parse(raw))
  ) {
    return raw;
  }
  return new Date(nowMs).toISOString();
}

function keptItems(raw: unknown[]): Item[] {
  return raw
    .filter(isObject)
    .slice(0, MAX_ITEMS)
    .map(keptItem)
    .filter((item) => Object.keys(item).length > 0);
}

function keptItem(raw: Record<string, unknown>): Item {
  const item: Item = {};
  let keys = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (keys >= MAX_ITEM_KEYS) break;
    if (PRIVATE.test(key) || !isScalar(value)) continue;
    item[key] = value;
    keys++;
  }
  return item;
}

function isScalar(value: unknown): value is PropValue {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

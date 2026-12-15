import {
  createFileRoute,
  isNotFound,
  isRedirect,
} from '@tanstack/react-router';

import { tryAction } from '@/lib/agent-actions.server';
import { PublicError } from '@/lib/public-error';

type ServerFn = ((options: { data?: unknown }) => Promise<unknown>) & {
  method: string;
};

const ACTION = 'action:';
const ACTIONS = 'src/lib/app-actions.server.ts';

// Starty's `try` calls server functions here as a page would, with its cookies, and app actions as the chat does; published, a 404.
export const Route = createFileRoute('/api/try')({
  server: {
    handlers: {
      POST: ({ request }) =>
        import.meta.env.DEV
          ? run(request)
          : new Response(null, { status: 404 }),
    },
  },
});

async function run(request: Request) {
  const { fn, data } = (await request.json()) as {
    fn?: unknown;
    data?: unknown;
  };
  if (typeof fn !== 'string') {
    return answer({
      ok: false,
      missing: 'Name a server function: {"fn": "<name>"}.',
    });
  }
  if (fn.startsWith(ACTION)) {
    const name = fn.slice(ACTION.length);
    const tried = await tryAction(name, data ?? {});
    if (!tried)
      return answer({
        ok: false,
        missing: `No app action ${name} in ${ACTIONS}.`,
      });
    return answer({ ok: !('missing' in tried), ...tried });
  }
  const found = await find(fn);
  if (typeof found === 'string') return answer({ ok: false, missing: found });
  try {
    return answer({ ok: true, result: await found({ data }) });
  } catch (error) {
    if (isRedirect(error)) {
      const to =
        error.headers.get('Location') ?? error.options.to ?? error.options.href;
      return answer({ ok: false, redirect: String(to) });
    }
    if (isNotFound(error)) return answer({ ok: false, notFound: true });
    return answer({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      public: error instanceof PublicError,
    });
  }
}

async function find(fn: string): Promise<ServerFn | string> {
  const at = fn.lastIndexOf(':');
  const file = at < 0 ? '' : fn.slice(0, at);
  const name = fn.slice(at + 1);
  const modules = import.meta.glob<Record<string, unknown>>(
    '/src/**/*.functions.ts'
  );
  const found: Array<[string, ServerFn]> = [];
  for (const [path, load] of Object.entries(modules)) {
    if (file && !path.endsWith(`/${file}`)) continue;
    const value = (await load())[name];
    if (typeof value === 'function' && 'method' in value) {
      found.push([path, value as ServerFn]);
    }
  }
  const [only, ...more] = found;
  if (only && more.length === 0) return only[1];
  if (!only) return `No server function ${name} in a *.functions.ts file.`;
  const files = found.map(([path]) => path.slice(1)).join(' and ');
  return `${name} is in ${files}: name it as <file>:${name}.`;
}

function answer(value: unknown) {
  return new Response(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === 'bigint'
        ? item.toString()
        : item instanceof Map
          ? Object.fromEntries(item)
          : item instanceof Set
            ? [...item]
            : item
    ),
    { headers: { 'content-type': 'application/json' } }
  );
}

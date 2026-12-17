# AGENTS.md

Guidance for coding agents working in this repository.

## Overview

A [TanStack Start](https://tanstack.com/start) app: React 19 with server-side rendering, file-based routing (TanStack Router) and server functions, built with Vite 8 and deployed to Cloudflare Workers (`@cloudflare/vite-plugin`; static files are served by Workers Static Assets). The UI is [shadcn/ui](https://ui.shadcn.com) (`base-nova` style on [Base UI](https://base-ui.com)) with Tailwind CSS 4 and Lucide icons. Server data goes through TanStack Query, client state through Zustand, and environment variables are validated with t3-env and Zod.

Lumi is a license storefront for a Windows desktop app. It issues a 72-hour trial to each verified account and a non-expiring lifetime key after a confirmed $9.99 USD payment. It does not distribute or build the desktop app. To verify a key from the desktop app, send `POST /api/license/validate` over HTTPS with the key in the `Authorization: Bearer …` header; no account cookie or body is needed. HTTP 200 returns `{ valid: false }` for invalid, revoked, expired, and refunded keys. A valid response contains `valid: true`, `kind` (`trial` or `lifetime`), and `expiresAt` (an ISO timestamp for trials, `null` for lifetime). HTTP 429 limits a source to 60 requests per minute; honor `Retry-After`. HTTP 503 means verification is temporarily unavailable. Responses are not cached. Do not log keys or place them in URLs.

Requires Node `>=24.15 <25` (`engines` in package.json), pnpm 10 (`packageManager`) and a POSIX shell (macOS, Linux or WSL) for the package scripts.

## Commands

```bash
pnpm dev                     # Dev server on http://localhost:3000 (server code runs in workerd, as in production)
pnpm build                   # Production build into dist/ (vite build, then tsc --noEmit); regenerates src/routeTree.gen.ts
pnpm preview                 # Serve the built Worker locally in workerd on http://localhost:4173 (run pnpm build first)
pnpm check                   # Prettier check, ESLint, tsc and the Worker types check (Starty's verify runs it)
pnpm format                  # Prettier write
pnpm lint:fix                # ESLint with --fix
pnpm ui:add <component>      # Add shadcn/ui components without overwriting existing files, then run pnpm format
pnpm cf-typegen              # Regenerate worker-configuration.d.ts after editing wrangler.jsonc (not plain `wrangler types`)
pnpm run deploy              # Build and deploy with Wrangler (not `pnpm deploy`, which is a pnpm built-in)
pnpm db:generate --name=<x>  # Write the SQL for your src/db/schema.ts changes as a new file in db/migrations
pnpm db:migrate              # Apply the new files in db/migrations to the database in STARTY_DATABASE_URL
pnpm db:status               # Whether the app has a database, and which migrations have run
pnpm db:seed                 # Run db/seed.sql on the development database: only sample rows the user asked for
pnpm db:reset                # Rebuild the development database from this version's migrations (its rows are lost)
pnpm db:sql "<statement>"    # Run one SELECT, INSERT, UPDATE or DELETE on the development database
pnpm db:test-rows            # List rows that test accounts (@simulator.amazonses.com) left in the development database
pnpm db:confirm-test-accounts # Confirm test accounts' email in the development database, so they can sign in
```

There is no test runner. Verify a change with `pnpm check` and by loading the page (on Starty, with the `verify-site` skill).

Add dependencies with `pnpm add <package>`; versions are pinned exactly. A library the browser uses also goes into `PREBUNDLED` in `vite.config.ts` in the same step, then restart the dev server: one found mid-session can load a second copy of React ("Invalid hook call"). pnpm runs install scripts only for the packages listed under `onlyBuiltDependencies` in `pnpm-workspace.yaml`: if an install prints "Ignored build scripts" for a package that needs its script, add it there and run `pnpm install` again. `patches/` fixes `@neondatabase/auth` 0.7.0-beta for Cloudflare (`patchedDependencies` there): keep that version and its patch.

Browser automation should wait for `html[data-hydrated]` (set by `RootLayout` once React has hydrated) before it clicks or types: until then the template holds clicks on buttons and form submits and presses the last one once ready, if it's under 10 s old (`src/lib/until-ready.ts`), and shows buttons as loading with a bar at the top (`src/styles.css`); keep both, and in `pnpm dev` the first load of a page compiles on demand. Never wait for `networkidle`: in `pnpm dev` the TanStack devtools keep a server-sent-events connection open (`/__tsd/console-pipe/sse`).

Starty previews the app in a cross-origin iframe. `useStartyPreviewRouteReports` (`src/hooks/use-starty-preview-route-reports.ts`, called in `RootLayout`) posts `{ source: 'starty-preview', type: 'route', path, title }` to the parent window on load, when a navigation starts (the new path, without a title, so Starty's route bar changes on the click as a browser's address bar does) and when it resolves (the final path and the page title), so Starty's route bar shows the page the person is on. `useStartyPreviewPicker` (`src/hooks/use-starty-preview-picker.ts`, also in `RootLayout`) lets the person pick parts of the page for Starty: it posts each picked element's `data-tsd-source` (the file, line and column the TanStack devtools plugin adds in `pnpm dev`), so keep `devtools()` in `vite.config.ts`. Keep both hooks in `RootLayout`; outside a frame they do nothing.

The preview reaches the browser over a slow remote link, so `compressDevFiles` in `vite.config.ts` compresses its code files: keep that plugin when you change the config, or the app takes much longer to become clickable.

## Layout

```text
src/
  routes/            File-based routes. __root.tsx is the HTML shell (head, theme script, providers)
  routeTree.gen.ts   Generated from src/routes by pnpm dev / pnpm build. Commit it, never edit it
  components/ui/     shadcn/ui components (the design system)
  components/        App components: theme provider, mode toggle, error and not-found pages, devtools
  hooks/             React hooks
  lib/               Utilities, server functions (*.functions.ts) and server-only modules (*.server.ts)
  stores/            Zustand stores
  env.ts             The validated env object; env.schema.ts holds its schemas
  styles.css         Tailwind entry and design tokens
  router.tsx         Router and per-request QueryClient
  start.ts           Request and server-function middleware (CSRF checks, error masking)
  server.ts          Worker entry: validates server env at startup, then hands requests to TanStack Start
public/              Static files served as-is (_headers sets cache headers for /assets/*)
wrangler.jsonc       Cloudflare Worker configuration
worker-configuration.d.ts   Generated Worker types (pnpm cf-typegen)
```

Files are kebab-case. Keep a page's private components next to it in `src/routes/<segment>/-components/`: the router ignores paths that start with `-`. Shared code goes in `src/components`, `src/hooks` or `src/lib`.

## Routing

- A page is a file in `src/routes`: `src/routes/about.tsx` exports `export const Route = createFileRoute('/about')({ component: About })`. Dynamic segments are `$id.tsx`; a `route.tsx` in a folder is that folder's layout (render `<Outlet />`); a `_name` prefix makes a pathless layout.
- A dot nests too: `invoices.new.tsx` and `invoices.$id.tsx` render inside `invoices.tsx`, which must render `<Outlet />` or they never show. For a list page next to them, name it `invoices.index.tsx` and keep `invoices.tsx` as their layout (or leave it out).
- After adding, renaming or deleting a route file, the running `pnpm dev` (or `pnpm build`) regenerates `src/routeTree.gen.ts`: commit it with the route. A type error like `'"/about"' is not assignable to parameter of type '"/"'` means the route tree is stale.
- Navigate with `<Link to="/about">` or `useNavigate()`; both are type-checked against the route tree.
- Set per-page metadata with `head: () => ({ meta: [{ title: 'About' }] })`. The default title, description and favicon live in `src/routes/__root.tsx`. Its head also carries the share picture and the app icon Starty makes from each version (`shareMeta`, `siteLinksQueryOptions`): keep them when you change the title or description.
- An API endpoint is a server route: `createFileRoute('/api/health')({ server: { handlers: { GET: () => Response.json({ ok: true }) } } })`.
- Route options must follow the order that `@tanstack/router/create-route-property-order` enforces; `pnpm lint:fix` reorders them. A route file exports only `Route`.

## Server code and data

- Every route renders on the server, then hydrates in the browser. There are no React Server Components: do not add `'use server'` or `'use client'`. Browser-only APIs (`window`, `localStorage`, `matchMedia`) belong in effects or event handlers, never in render. Values that differ between server and browser (`Date.now()`, `Math.random()`, locale formatting) cause hydration mismatches: get them from a server function, or render them in a component wrapped in `<ClientOnly fallback={…}>` from `@tanstack/react-router` that computes them in a lazy initializer (`const [now] = useState(() => Date.now())`), or behind `useHydrated()`. Calling `setState` directly in an effect fails lint (`react-hooks/set-state-in-effect`).
- State kept only in the browser (a cart, favourites, a draft) is a Zustand store in `src/stores/` with `persist` and `skipHydration: true`, like `theme-store.ts`. The shared layout calls `useCartStore.persist?.rehydrate()` once, in a `useEffect`, and nothing reads it during the server render. Keep the `?.`: when storage is blocked, Zustand leaves out `persist`, and a bare call breaks the whole layout.
- Never wrap a whole page, form or cart in `ClientOnly`: render its empty state on the server.
- Server functions are `createServerFn` calls in `*.functions.ts` files. The handler runs only on the server; the browser calls it over RPC. Route loaders run on the server and in the browser, so a loader does server work by calling a server function.
- Server-only modules (database clients, secrets, third-party SDKs) go in `*.server.ts` files and are imported only by server function handlers or server routes. Importing a `*.server.ts` file from browser code fails `pnpm build` (`pnpm dev` only stubs the import, so check with a build); `import type` from one is fine, so types can live next to the server code that produces them.
- The server is only for what needs it: the database, secrets, AI and other outside services, and checking who is signed in. Do everything else in the browser, on data the page already has: filtering, sorting and searching a list, tabs, totals and other sums, checking a form, and anything that only changes what is shown. Never call a server function on a keystroke or a click that only changes the view.
- A page with nothing personal or changing (a landing page, about, pricing) needs no loader and no server function.
- A `queryFn`, a loader and a component never call a `*.server.ts` function directly, not even in a `*.functions.ts` file: on the server it works, but in the browser (after any in-app navigation) it hangs. They call a server function, which calls the server code in its handler.
- Read data with TanStack Query: data fetched during SSR streams to the browser and is not refetched until it is stale (30 s by default, set in `src/router.tsx`). A loader passes `staleTime: (query) => (query.state.isInvalidated ? 0 : 'static')`, so a page opened again shows its cached data at once while `useSuspenseQuery` refreshes it, and data a change invalidated is waited for (plain `'static'` would show the list from before the save); a loader for money (a balance, a payment) leaves it out and waits for fresh data.

  ```ts
  // src/lib/todos.functions.ts
  export const getTodos = createServerFn({ method: 'GET' }).handler(() =>
    listTodos()
  );
  export const todosQueryOptions = queryOptions({
    queryKey: ['todos'],
    queryFn: () => getTodos(),
  });

  // src/routes/todos.tsx
  export const Route = createFileRoute('/todos')({
    loader: ({ context }) =>
      context.queryClient.query({
        ...todosQueryOptions,
        staleTime: (query) => (query.state.isInvalidated ? 0 : 'static'),
      }),
    component: Todos,
  });
  function Todos() {
    const { data } = useSuspenseQuery(todosQueryOptions);
    // ...
  }
  ```

- Write data with a validated server function and a mutation:

  ```ts
  export const newTodoSchema = z.object({ title: z.string().min(1) });
  export type NewTodo = z.infer<typeof newTodoSchema>;
  export const addTodo = createServerFn({ method: 'POST' })
    .validator(newTodoSchema)
    .handler(({ data }) => insertTodo(data));

  // In a component:
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: (data: NewTodo) => addTodo({ data }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['todos'] }),
    onError: (error) => setError(errorMessage(error)),
  });
  ```

- Every action shows how it went, so nothing ever just does nothing. While it runs, its button is disabled and says so ("Saving…", or a `Spinner`), so a second click can't send it twice. When it fails, the person sees why in plain words from `errorMessage(error)` (`@/lib/public-error`: a `PublicError`'s own words, else a calm sentence): next to the form (`Alert` with `variant="destructive"`, or `FieldError` under a field), or in a toast for a quick action (`toast.add({ title, description, type: 'error' })`), and the form keeps what they typed. When it works, the page shows the result at once, or a toast says so. Never show a status code, "Failed to fetch" or an error's raw text.
- Every page or part that loads data has three states: loading (`Skeleton`s shaped like what is coming, "Motion and loading" says where), empty (one short line and the action that adds the first item, with `Empty`), and failed (the route's error page with "Try again", already set up in `src/router.tsx`). A link to a record that doesn't exist (deleted or mistyped) throws `notFound()` from `@tanstack/react-router` in its loader, which shows the not-found page instead of an error.

- After a change, refresh only what it changed: put what the mutation returns into the cache with `queryClient.setQueryData`, or invalidate just the query keys it affects, never all of them. For quick actions (ticking off, liking, renaming), show the change at once with an optimistic update and undo it if the server refuses.
- Input that `.validator()` rejects throws before the handler runs, so the browser sees `Internal server error` in production (and the Zod issues in `pnpm dev`). Validate forms in the browser with the same schema (`newTodoSchema.safeParse(values)`) before calling the server function, and keep `.validator()` as the server-side guard. For problems only the server can detect, throw `PublicError` or return them as data.
- Everything a loader or server function returns or throws is serialized into the page or the RPC response. `src/start.ts` therefore replaces errors thrown by server functions with `Internal server error` in production; the original is logged on the server, and `pnpm dev` shows the real message. Throw `PublicError` (`@/lib/public-error`) for a message the user should see: it reaches the browser as a `PublicError` (`error instanceof PublicError` works, e.g. in a mutation's `onError`), and the default error page shows its message. Never return secrets.
- `src/start.ts` also rejects cross-site browser requests to server functions and to non-GET server routes (CSRF). A server route still accepts requests that carry no `Origin` / `Sec-Fetch-Site` header, such as webhooks, so verify webhook signatures in the route. Keep these middlewares when you add your own.
- `src/routes/api/try.ts` lets Starty call server functions in `pnpm dev` as a signed-in test account, the way a page does; the published app answers 404 there. Keep it as it is.

## Database

- The app's data lives in Postgres (Neon), used through **Drizzle ORM** over HTTP. `STARTY_DATABASE_URL` is a server variable; when it is not set, the app has no database yet. `pnpm db:status` says whether there is one and which migrations have run, without printing the URL.
- The tables are defined once, in `src/db/schema.ts`. Write property names in camelCase: the columns are created in snake_case (`glazeId` → `glaze_id`). Use the business's own words.
  ```ts
  // src/db/schema.ts
  import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

  export const glazes = pgTable('glazes', {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    name: text().notNull().unique(),
    cone: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  });

  export const firings = pgTable('firings', {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    glazeId: integer()
      .notNull()
      .references(() => glazes.id),
    result: text().notNull(),
  });
  ```
- After changing `schema.ts`, run `pnpm db:generate --name=add_firing_notes`: it writes the SQL for the change as a new file in `db/migrations`. Then `pnpm db:migrate` applies the new files, each in a transaction (a failing file changes nothing). Never edit or delete a file that has run, never touch `db/migrations/meta`, and never create or change tables from app code.
- To change a name only in the code, rename the property and keep the column: `title: text('name')`. `db:generate` can't tell a database rename from a drop plus an add, and stops saying so. Rename in three generated steps instead: add the new column or table and generate; `pnpm db:generate --custom --name=copy_x` and write the `UPDATE` (or `INSERT … SELECT`) that copies the data into that empty file; then remove the old one and generate.
- Query only in `*.server.ts` files, with `db()` from `@/lib/db.server`, called inside a server function handler or server route: Workers allow no I/O outside a request, so the client is made per request. Server functions in `*.functions.ts` call those files, as in "Server code and data". The result types come from the schema: never cast them.
  ```ts
  // src/lib/glazes.server.ts
  import { asc, eq } from 'drizzle-orm';

  import { firings, glazes } from '@/db/schema';
  import { db } from '@/lib/db.server';

  export async function listGlazes() {
    return db().select().from(glazes).orderBy(asc(glazes.name));
  }

  export async function addGlaze(glaze: typeof glazes.$inferInsert) {
    const [row] = await db()
      .insert(glazes)
      .values(glaze)
      .returning({ id: glazes.id });
    return row;
  }

  export async function firingsOf(glazeId: number) {
    return db()
      .select({ result: firings.result, glaze: glazes.name })
      .from(firings)
      .innerJoin(glazes, eq(firings.glazeId, glazes.id))
      .where(eq(firings.glazeId, glazeId));
  }
  ```
- `db().transaction()` doesn't work over HTTP: it throws. Writes that must all succeed or all fail go in one `batch`: `const d = db(); await d.batch([d.insert(…), d.update(…)])`. Its queries can't use each other's results; when a write depends on a check (a packet still in stock), make it one guarded statement: ``.set({ count: sql`${t.count} - 1` }).where(and(eq(t.id, id), gt(t.count, 0))).returning()``, and treat no returned row as "not possible".
- For SQL the query builder can't express, use the `sql` template from `drizzle-orm`; it sends every `${value}` as a parameter. Never build SQL from strings.
- After going back to an earlier version, the database can be ahead of the code: `db:migrate` and `db:status` then name the files that ran but are gone or changed. Run `pnpm db:reset` only then: it rebuilds the development database from this version's migrations, and its rows are lost. The live app's database is never touched.
- Prefer changes that keep existing data: new tables, new columns that are nullable or have a default. Dropping or renaming a table or column, or changing a column's type, can lose live data, so the owner must approve it before it reaches production.
- An app starts empty: its owner adds the first records. `db/seed.sql` (`pnpm db:seed`) holds only sample rows the user asked for (the `database` skill has how) and runs on the development database only. Migrations reach production, so keep rows out of them.
- `pnpm db:sql "SELECT …"` runs one `SELECT`, `INSERT`, `UPDATE` or `DELETE` on the development database and prints what it returns or how many rows it changed: for looking at the data and removing rows you made while testing. Tables change only through migrations.
- `pnpm db:test-rows` lists the tables that still hold rows from test accounts (`@simulator.amazonses.com`): rows with their email, or pointing at their user id.
- `pnpm db:confirm-test-accounts` confirms the email of test accounts (`@simulator.amazonses.com`) in the development database: their code goes to an inbox nobody reads, so this is how they sign in while you test. Real addresses are never touched.
- Column types: `integer().generatedAlwaysAsIdentity()` for ids, `timestamp({ withTimezone: true })` for times (`Date` values), `date()` for days (strings), `numeric({ precision: 10, scale: 2 })` for money (strings), `text()`, `boolean()`, `jsonb()`. Add `.references(() => other.id)` and `.notNull()` where the data requires them.
- A database that has been idle for a few minutes takes a second or two to answer its first query.
- Never write to the `_migrations` table or change `scripts/db.ts`: publishing runs the same migrations on the live database and reads that table.

## Sign-in

- The sign-in and sign-up pages are `<AuthFlow start="sign-in" next="/…" />` and `start="sign-up"` from
  `@/components/auth-flow`: "Continue with Google", the form, the emailed 6-digit code (with a box to enter it and "Send a new code"),
  "Forgot password?" and the sign-in change, done. Build pages around it, never these screens by hand; the rest of
  this section is what it relies on, for anything else that needs sign-in. Its look: `entry="email-first"` asks for
  the email alone, then the rest (`"full"` shows all fields); `google="last"` puts "Continue with Google" under the
  form; `labels="hidden"` keeps labels for screen readers and shows placeholders; `align="center"` centres it;
  `className` and `headingClassName` size it and its heading. Its words: `title` heads "Sign in" and `signUpTitle`
  "Sign up" (pass both on both pages, so switching changes the heading), `description` is one line under it, and
  `aside` sits beside "No account? Sign up" (a way in without an account). It carries the marketing box itself
  ("Marketing contacts"), before the first button that signs someone up: "Continue with Google" when it comes
  first, else the form's. Never add another box to it.
- The app's visitors sign in with email and password, or with Google, through Neon Auth. It comes with the database: when `pnpm db:status` says "Database connected", sign-in works too. Accounts live in the database (Neon's `neon_auth` schema): test accounts in the preview, real ones once published.
- Every sign-in request goes through the app's own `/api/auth` route (`src/routes/api/auth/$.ts`, already there), so the session cookie belongs to the app. Never call Neon Auth's address from the browser.
- In the browser, use the helpers from `@/lib/auth-client`, never `authClient.signUp.email` or `authClient.signIn.email` on their own (the helpers see that exactly one code is emailed: Neon sends sign-up's itself, so never call `sendEmailCode` after them, as a second code voids the first):
  ```tsx
  import {
    authClient,
    signInOrSendCode,
    signUpAndSendCode,
  } from '@/lib/auth-client';

  await signUpAndSendCode({ name, email, password });
  await signInOrSendCode({ email, password }); // 'signed_in', or 'code'
  await authClient.signOut();
  ```
  A call that fails throws, also for the person's own mistakes (a wrong password, an email already in use, a wrong code), and a few return `{ error }` instead. Handle both with `authErrorMessage(error)` from `@/lib/auth-client`: one plain sentence for each mistake, and for sign-in being down or the connection gone. Show it next to the form, keep what they typed, and keep the button's `loading` on only while the call runs.
- Who is signed in is loaded in `__root.tsx` (`viewerQueryOptions` from `@/lib/auth.functions`), and every page reads it without asking the server itself: `Route.useRouteContext().viewer` in a route component, `useRouteContext({ from: '__root__' }).viewer` elsewhere. It is `null` when nobody is signed in, else `{ id, name, email, emailVerified, isOwner }` (`isOwner`: they own this app, below). `useViewerCheck()` (already in `__root.tsx`, keep it) asks again when the person comes back to the tab or opens another page, so signing out in another tab or a session that ended updates the page too.
- Every header and menu shows who is signed in from `viewer`, on every page: signed in, their name (or an avatar menu) with "Sign out" and their own pages; signed out, "Sign in". Never a "Sign in" button that shows whoever is signed in. A button that needs an account (choose a plan, save, book) checks `viewer` first: signed out, it opens sign-in with `next` back to this page instead of calling the server.
- After every call that changes who is signed in (the right email code, sign-in, sign-out), call `useSignInChange()` from `@/hooks/use-sign-in-change` with what happened (`'signed_up'` for the right email code, `'signed_in'`, `'signed_out'`) and the page to go to. It counts the event for analytics, saves the person as a marketing contact after sign-up and sign-in ("Marketing contacts") and, on the published app, in Starty's Users and CRM, forgets what was loaded for the previous person and reloads who is signed in, so the menu and the pages update without a reload. Navigating without it leaves the old state on screen and keeps a newly signed-in person on "Sign in".
  ```tsx
  const signInChange = useSignInChange();
  setPending(true);
  try {
    const result = await signInOrSendCode({ email, password });
    if (result === 'code') setStep('code');
    else await signInChange('signed_in', '/dashboard');
  } catch (error) {
    setError(authErrorMessage(error));
  } finally {
    setPending(false);
  }
  ```
- Nobody gets into the app before the 6-digit code emailed to them. `signUpAndSendCode` makes the account and emails the code without signing them in; `signInOrSendCode` answers `'code'` for an address not confirmed yet and emails a new one. Both then show "Check your email" with the code and "Send a new code" (`sendEmailCode(email)`). The right code signs them in (`verifyEmail` returns their session) and is always the account's first: then call `signInChange('signed_up', …)`, after a sign-in's code too. The sign-up form carries the marketing box before its first button, and the person's choice goes with that call as its third argument; "Continue with Google" leaves the page, so a sign-up form that offers it keeps the choice in the tab just before (`/auth/callback` hands it on):
  ```tsx
  import { MarketingConsent } from '@/components/marketing-consent';
  import {
    keepMarketingChoice,
    NO_MARKETING,
    type MarketingChoice,
  } from '@/lib/marketing-choice';

  const [marketing, setMarketing] = useState<MarketingChoice>(NO_MARKETING);
  // in the sign-up form, before its first button (Google's when it comes first):
  <MarketingConsent value={marketing} onChange={setMarketing} />;
  // after the right code:
  await authClient.emailOtp.verifyEmail({ email, otp });
  await signInChange('signed_up', '/dashboard', { marketing });
  // "Continue with Google" on the sign-up form (null on a sign-in form, which has no box):
  keepMarketingChoice(marketing);
  await signInWithGoogle('/dashboard');
  ```
  The same codes reset a forgotten password:
  ```tsx
  await authClient.emailOtp.verifyEmail({ email, otp });
  await authClient.emailOtp.requestPasswordReset({ email });
  await authClient.emailOtp.resetPassword({ email, otp, password });
  ```
  Still check `user.emailVerified` on the server before anything that relies on the address: owner and staff pages, sending invitations, taking payments.
- On the server, `currentUser()` (the user, or `null`: also before they enter the emailed code) and `requireUser()` (the user, or an error) from `@/lib/auth.server`, inside server function handlers. Take the user's id only from them, never from what the browser sends.
  ```ts
  // src/lib/orders.functions.ts
  export const getMyOrders = createServerFn({ method: 'GET' }).handler(
    async () => {
      const user = await requireUser();
      return listOrders(user.id);
    }
  );
  ```
- A page only for signed-in people checks `context.viewer` in `beforeLoad`, with no server call, and throws `redirect({ to: '/sign-in', search: { next: location.href } })` from `@tanstack/react-router` when it is `null`, so they come back to it after signing in. That only keeps people off the page: its server functions still call `requireUser()`. When `requireUser()` refuses a tab that still shows someone signed in (they signed out in another tab), the app reloads who is signed in, so that page sends them to sign in: show its error as usual, never catch it to sign them in your own way. An AI agent's chat is never redirected: it stays open to everyone (`<AgentChat signIn=…>`, "Capabilities"). The sign-in and sign-up pages pass that `next` on (`<AuthFlow>` follows only the app's own paths):
  ```tsx
  // src/routes/settings.tsx
  beforeLoad: ({ context, location }) => {
    if (!context.viewer)
      throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  // src/routes/sign-in.tsx
  validateSearch: (search): { next?: string } => ({
    next: typeof search.next === 'string' ? search.next : undefined,
  }),
  // in its component:
  <AuthFlow start="sign-in" next={Route.useSearch().next ?? '/dashboard'} />;
  ```
- Pages only for the business (orders to manage, every customer's requests, the app's settings) belong to its owner: the owner of its Starty project, who signs in here like anyone else with the email address of their Starty account. The platform gives that address as `STARTY_OWNER_EMAILS` (in the preview and on the published app); nothing in the app sets it, and there is never a "claim it" or first-come owner. `src/lib/owner.server.ts` (server only) has `isOwner(user)`, `requireOwner()` and, for the staff the owner adds by email to the app's own `staff` table, `requireStaff(onStaffList)`, where `onStaffList(email)` (a lowercase address) is the app's query of that table. Both throw for anyone else, with words the page shows (`errorMessage(error)`). Guard the page in its route and every server function it uses:
  ```tsx
  // src/lib/orders.functions.ts
  import { requireOwner, requireStaff } from '@/lib/owner.server';

  export const getAllOrders = createServerFn({ method: 'GET' }).handler(
    async () => {
      await requireOwner();
      return listAllOrders();
    }
  );
  export const getBookings = createServerFn({ method: 'GET' }).handler(
    async () => {
      await requireStaff(onStaffList);
      return listBookings();
    }
  );
  // src/routes/orders.tsx
  beforeLoad: ({ context, location }) => {
    if (!context.viewer)
      throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  loader: ({ context }) =>
    context.viewer?.isOwner
      ? context.queryClient.ensureQueryData(allOrdersQueryOptions)
      : null,
  // in its component, for anyone else: one line, "This page is for Crumb's owner", and a link home.
  ```
  `viewer.isOwner` decides only what pages and menus show (the owner's links, for the owner only); the server functions decide who gets the data. The viewer never carries the owner's address. Without `STARTY_OWNER_EMAILS` (a local run) nobody is the owner. Never edit `src/lib/owner-core.ts` or `src/lib/owner.server.ts`.
  `verify` finds these pages by the words in their routes: one named admin, staff, owner, desk, reception, manage, management, manager, customers, clients, inbox, leads or submissions is the owner's and must reach `requireOwner()`/`requireStaff()`. One named orders, bookings, appointments, reservations, requests, messages or tickets must too, unless it only ever shows the signed-in person's own records (every server function it uses filtered by their user id) and says so at the top of its file with `// Each person's own: <why>`. A page anyone may open says `// Open to everyone on purpose: <why>`.
- To link the app's data to its people, reference `users` from `@/db/auth-users` (Neon's table: link to it, never write to it, never copy it into `schema.ts`), and filter every query by the signed-in user:
  ```ts
  // src/db/schema.ts
  import { users } from '@/db/auth-users';

  export const orders = pgTable('orders', {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    item: text().notNull(),
  });
  ```
- Google sign-in ("Continue with Google" in `<AuthFlow>`, `signInWithGoogle` in `@/lib/auth-client`) comes back through
  `/auth/callback`, part of the template: never change it, link to it or put another page under `/auth`. No other
  providers, and no sign-in links by email. While it finishes it shows the app's background and its icon
  (`/favicon.svg`, or the published app icon), so give the app its own favicon.

## Analytics

Every app counts its visits for its owner, already wired: page visits and who is signed in (`useAnalytics()` in `__root.tsx`), sign-up, sign-in and sign-out (`useSignInChange`; the server counts a sign-up once the address is confirmed). Browser events go to the app's own `/api/a` route (`src/routes/api/a.ts`), which checks them and adds the key on the server; with no key (`STARTY_ANALYTICS_*` unset) it answers 204 and the browser stops sending.

- An app's own events are listed in `src/lib/analytics-events.ts` (`appEvents`), each with `from`, a one-line `about` and its `props` types. Only listed events are accepted:
  ```ts
  export const appEvents = {
    table_booked: {
      from: 'browser',
      about: 'A visitor booked a table',
      props: {} as { party_size: number },
    },
    order_paid: {
      from: 'server',
      about: 'A payment went through',
      props: {} as { revenue: number; currency: string },
    },
  } satisfies Record<string, AppEvent>;
  ```
- In components, `track('table_booked', { party_size: 4 })` from `@/lib/analytics`, after the action succeeded. In server function handlers, `await trackServer(user.id, 'order_paid', { revenue: 49.5, currency: 'USD' })` from `@/lib/analytics.server`: a browser can never send a `server` event, so payments and orders are counted only there.
- Guests have no user id: the component sends `visitorId()` (from `@/lib/analytics`) with the action, and the server counts it for them. Validate it in the server function as `z.string().regex(VISITOR_ID).nullable().catch(null)` (`VISITOR_ID` from `@/lib/contacts-core`), and count a guest only when it is set: an id the browser makes up, or another person's account id, is never counted. Store it with the order when a webhook confirms the payment later, and pass `{ fromVisitor: false }` there: the webhook's address isn't the customer's. On Starty the payment webhook is a copied file you never edit: the `analytics` skill says where `order_paid` is counted instead.
  ```ts
  // the component
  await placeOrder({ data: { ...cart, visitorId: visitorId() } });
  // the server function
  const user = await currentUser();
  const who = user?.id ?? data.visitorId;
  if (who) {
    await trackServer(who, 'order_placed', {
      revenue: total,
      currency: 'USD',
    });
  }
  // the payment webhook
  await trackServer(
    order.visitorId,
    'order_paid',
    { revenue: order.total, currency: 'USD' },
    { fromVisitor: false }
  );
  ```
  Never make one up (`'anonymous'`, an order id): it would count everyone as one person, or one person per order.
- Names are `object_verb` in the past tense. Props are strings, numbers, booleans or `null`: never emails, names, free text, passwords or tokens (count them instead, `message_length`). A prop's type can't change once it was sent.
- The relay marks each browser event as coming from the browser, and `trackServer` marks its own as coming from the server (`$from`), so a browser can never pass for the server. Server events can also carry one `items` prop: a list of at most 20 flat objects (`Item` from `@/lib/analytics-events`) whose values are strings, numbers, booleans or `null`. Browser events can't: the relay drops lists.
- An event listed with `purchase: true` (`order_placed`, `order_paid`) also records the purchase on the signed-in buyer's marketing contact when `trackServer` sends it.
- An app that sells from a cart counts the four commerce events (`cart_updated`, `checkout_started`, `order_placed`, `order_paid`) exactly as the `analytics` skill's "Commerce events" lists them, from the server only: Starty's cart emails start from them.
- Visitors of the published app in the EU, the UK and Brazil are asked before their visits are counted (the preview never asks; it counts every visit): `<PrivacyBanner />` in `__root.tsx` (pass `cookiesHref="/cookies"` once the app has a cookies page). Everyone else is counted until they turn it off. Until a visitor's answer allows it, nothing is counted or kept for analytics, in the browser or by `trackServer` and `trackSignUp`. Every app's footer has `<PrivacyChoices />` (from `@/components/privacy-choices`), where anyone turns counting on or off at any time. Their words may be put in the app's language; never pre-tick an answer, make one button stand out, hide the banner or count around it.
- Never edit `src/lib/analytics.ts`, `analytics.server.ts`, `analytics-props.ts`, `privacy.ts`, `privacy.server.ts`, `privacy.functions.ts`, `uuidv7.ts`, `src/hooks/use-analytics.ts` or `src/routes/api/a.ts`, or send events anywhere else.

## Marketing contacts

Starty sends the app's marketing emails, only to people who said yes to them, or who bought something when the owner allows that; the app keeps those people as contacts. `src/lib/contacts.server.ts` (server only) gives `upsertContact`, `upsertContacts` (at most 100 at once), `consentFrom`, `saveFormContact`, `unsubscribeContact`, `eraseContacts` and `marketingSettings`. None of them ever throws, and they do nothing until the owner switches marketing on, except `unsubscribeContact` and `eraseContacts`, which always reach Starty. A preview never saves contacts: the published app does.

- Sign-up carries `<MarketingConsent />` (`@/components/marketing-consent`) before its first button, "Continue with Google" included, ticked by default (people can untick it), and passes the choice with the sign-in change after the right code: `signInChange('signed_up', to, { marketing })`. Google leaves the page, so the form keeps the choice in the tab first (`keepMarketingChoice(marketing)`) and `/auth/callback` hands it on for a new account only ("Sign-in" shows both; `<AuthFlow>` does all of it). Sign-ins save the contact without touching their choice. The box shows nothing until the owner switches marketing on, and its words are the owner's.
- Checkout and forms that take an address (a newsletter, a lead form) carry the same box and, in their server function after saving, call `saveFormContact({ source, email, visitorId, marketing, timezone })` (`source` is `'checkout'` or `'form'`). For a signed-in person it uses their account and its confirmed address, never a typed one; a guest needs the browser's `visitorId()`, validated as `z.string().regex(VISITOR_ID).nullable().catch(null)` (`VISITOR_ID` from `@/lib/contacts-core`). A guest is saved only under that anonymous id, never another one: an account's id sent by a stranger would re-address that person's emails. Never send a typed address for a signed-in person, and never make an id up.
- An account page can stop someone's marketing emails with `unsubscribeContact(user.id)`; deleting an account also calls `eraseContacts([user.id])` and `erasePerson(user.id)` (from `@/lib/crm.server`).
- `POST /api/starty/contacts/sync` (`src/routes/api/starty/contacts/sync.ts`) exists for Starty, which calls it, signed, to bring the app's existing users into its contacts. The app never calls it.
- `src/lib/email.server.ts` is the app's own account email helper (`sendEmail`; the `email` skill).
- The published app also tells Starty's Users and CRM who signed up and who signed in (their address, name and the country Cloudflare saw the request from), from the same sign-in change (`savePerson` in `src/lib/crm.server.ts`, server only, with `src/lib/crm-core.ts`): never fails or slows a sign-in, and does nothing in the preview (`STARTY_CRM_URL` and `STARTY_CRM_TOKEN` are set on the published site only).
- Never edit `src/lib/contacts-core.ts`, `contacts.server.ts`, `contacts.functions.ts`, `marketing-choice.ts`, `email.server.ts`, `crm-core.ts`, `crm.server.ts`, `src/components/marketing-consent.tsx`, `src/routes/api/starty/contacts/sync.ts` or `src/hooks/use-sign-in-change.ts`: they come with the app and are replaced as they are.

## Capabilities (AI features)

AI features come from Starty's capabilities, never from an AI service or key of the app's own:
`src/lib/capabilities.server.ts` has `runCapability` (quick pipelines and jobs: text and vision answers),
`startCapability` (background ones: anything that makes an image, a video, audio or a file; the page follows one with
`useCapabilityJob`, and a page that keeps no job ids shows the person's runs with `useCapabilityJobs`, so a reload
never loses what they made) and `askConnectedAgent` (AI agents), server only. Every
AI agent's chat is `<AgentChat agent=…>` (`src/components/agent-chat.tsx`: the person's chats, streamed replies as
formatted text, suggestions that send, the agent's accounts behind a plug icon by Send, approvals and connect
prompts, what its tools make as cards that open beside the thread; `layout="page"` makes the conversation the page; its server end is `src/routes/api/agent-chat.ts`), never
built by hand. Its page is open to everyone: signed out, people type in it, and Send or a suggestion opens `signIn`
(`(flow) => <AuthFlow {...flow} title=… />` with the sign-in pages' props) in a dialog, keeps the text and sends it
once they're in; its chat list says `signInNote` with a Sign in button. The agent itself answers only signed-in people. Under its composer it tells people they are chatting with AI (`aiNote`, which the law asks for): put it in the app's language if needed, never remove it. Other markdown, like a document an agent writes, is `<Markdown streaming={…}>` (`src/components/markdown.tsx`):
while `streaming`, text that arrives in bursts shows at a steady pace and each new word fades in, as in AgentChat's replies. While the agent works, the tools it uses show as quiet step lines (names only) that fold into
'Worked for 14 s · 5 steps', Send turns into Stop (what it wrote stays; each turn runs on Starty, so a reload never
stops it and the chat this tab had open reopens and follows the rest), and a Scroll to bottom button shows when
the person reads further up; chats in the side list have a '…' menu with Delete. An app with one has a Connected
accounts area (`<ConnectedAccounts />` on the settings page, never a page of its own: each account's logo, name, one
line and Connect or a '…' menu, accounts in use first, six then 'See all') and keeps `src/routes/connected.tsx` (where
an account's sign-in comes back; never link to it),
even while the agent acts in no account: the owner can give it connectors (their Gmail, Slack) later, and they then
show with no change, while until then these show nothing. A pipeline's connector step acts in the person's own
account or the organization's, as the owner chooses in Starty (and can change at any time), so every capability whose
contract lists Connectors is called with `connectors: true` and its form sits in `<ConnectGate capability=…>`, which
asks for the accounts it can't run without first and shows nothing extra otherwise. People connect and disconnect
their own accounts and switch each on or off per AI agent in Connected accounts; they never add connectors (the owner
does, in Starty). The organization's accounts are connected in the Starty dashboard (Capabilities → Connected
accounts), never offered in the app; if one isn't, the helper says "This feature isn't set up yet." The skill's
step 5.
Every capability the code calls is declared, with each place that uses it, in `capabilities.json` at the root. The
`capabilities` skill has the whole workflow.
An AI agent sees and changes the app's data through its app actions (the skill's step 6), listed per agent in
`src/lib/app-actions.server.ts` (`agentActions = { coach: [findBookings, bookClass] }`), each a `defineAction({ name,
title, description, kind, input, output, run })` whose `run(input, me)` calls the page's own server function or uses
`me` (the signed-in person, never an input). The chat runs them as that person: look-ups read-only (`db()` and the
helpers that send refuse), a change or delete only once the person approves its card (`describe`), and never twice
(`src/db/agent-actions.ts`). `try action:<name>` runs one as the chat does. Never edit
`src/lib/agent-actions.server.ts`, `agent-actions-core.ts`, `agent-action-rows.server.ts`, `read-only.server.ts` or
`src/db/agent-actions.ts`.

## Environment variables

- Declare every variable in `src/env.schema.ts` and read it through `import { env } from '@/env'`.
- Browser variables need the `VITE_` prefix and go in `clientEnvSchema`. Vite inlines them at build time, so they are public and a change needs a rebuild.
- Server variables go in `serverEnvSchema`. They are read at runtime from the Worker's environment, and reading one in the browser throws. `src/server.ts` validates them when the Worker starts, so a missing or invalid value stops the Worker (and fails a deploy) rather than breaking single requests.
- In this workspace `.env.local` is written for you: the user's project variables, the database's, the analytics key, the project's email (`STARTY_EMAIL_URL`, `STARTY_EMAIL_TOKEN`) and the owner's address (`STARTY_OWNER_EMAILS`). Some `STARTY_*` variables exist only on the published app (`STARTY_CRM_URL`, `STARTY_CRM_TOKEN`, `STARTY_SITE_URL`, …): keep the code that reads them working without them. Never create or edit it, or any other `.env` file; tell the user which variable to add instead. Elsewhere, put values in `.env.local` (gitignored). `pnpm dev` validates all of them, `pnpm build` the `VITE_*` ones and `pnpm preview` the server ones, and each stops on a missing or invalid value. `pnpm build` copies the local values into `dist/server/.dev.vars` for `pnpm preview`, so rebuild after changing them and never upload `dist/` anywhere but Cloudflare (`wrangler deploy` does not upload that file).
- On Starty, the live app's values come from the project's settings, and it gets its own database and sign-in under the same `STARTY_*` names. A `VITE_*` change takes effect at the next publish. A required server variable the user hasn't set stops the live app when it starts, so keep a new key optional until the user adds it. A random secret the app needs for itself (sign-in sessions, signed links) comes from `make_secret`: the preview has it at once and the live app gets its own at publish, but keep it optional too, so the app still starts if it's ever missing and only the feature that uses it says it isn't ready.
- Outside Starty, set server values as Worker secrets or variables (`pnpm exec wrangler secret put NAME`, or the Cloudflare dashboard; `keep_vars: true` keeps dashboard values across deploys). Set every required one before the first deploy, or the upload fails startup validation: before the Worker exists only `wrangler secret put` (or `wrangler secret bulk <file>` for several) works, creating an empty placeholder Worker, and the dashboard works afterwards.
- Outside Starty, `pnpm run deploy` builds with your local files, and Vite reads `.env.local` for production builds too: put production `VITE_*` values in `.env.production.local`, which takes precedence in production builds.

## Cloudflare bindings

On Starty, a published app gets no bindings (KV, D1, R2, Durable Objects, queues, services, AI, …) and no cron triggers or workflows: publishing refuses an app that declares any. Keep the app's data in its database, and every `vars` value in `wrangler.jsonc` a string (`"20"`, not `20`). Work at a set time or every so often (a reminder the day before a booking, a morning summary) is a scheduled job: Starty calls the published app for each one, signed, so list it in `jobs.json` and write it with `defineJob` from `src/lib/jobs.server.ts` (the `jobs` skill). Never edit `src/lib/jobs-core.ts`, `jobs.server.ts`, `src/db/jobs.ts` or `src/routes/api/starty/jobs/$name.ts`.

Outside Starty, add bindings (KV, D1, R2, Durable Objects, …) to `wrangler.jsonc` and run `pnpm cf-typegen`. Leave out the resource id (`id` for KV, `database_id` for D1, `bucket_name` for R2): the first `wrangler deploy` creates the resource and binds it, later deploys reuse it, and `pnpm dev` / `pnpm preview` use local storage. Never invent an id; to use an existing resource, copy its id from `pnpm exec wrangler kv namespace list` (or `d1 list`, `r2 bucket list`). The deploy token must be allowed to create that resource type. Read them in server function handlers or server routes, never in loaders or components: `import { env as cloudflareEnv } from 'cloudflare:workers'` (renamed so it does not clash with `env` from `@/env`), then `cloudflareEnv.MY_KV`. Workers allow no I/O at module scope. `worker-configuration.d.ts` types bindings and `wrangler.jsonc` vars only; it deliberately ignores `.env` files, and app variables are typed by `src/env.schema.ts`.

## Design system

The design system is shadcn's, and `src/styles.css` holds all of it. The app's owner changes its tokens from Starty's design settings (like shadcn's [create](https://ui.shadcn.com/create) page), and only what is a token follows: nothing else in the app sets a colour, font, radius or shadow.

- Components live in `src/components/ui` and belong to the app: edit them freely.
- Add more with `pnpm ui:add <name>` (it reads `components.json`), then run `pnpm format`. The shadcn CLI asks before overwriting each existing file it depends on, and every local file differs from the registry at least in formatting; `ui:add` answers "no" to each question, so existing and customized files are kept. Without a terminal, plain `pnpm shadcn add` stops at that question, writes nothing and still exits 0. Never pass `--overwrite`: it replaces existing files and drops the local changes below.
- Local changes from upstream shadcn: `button` takes its corners from the `--button-radius` token (`rounded-(--button-radius,9999px)`; `rounded-lg` inside a `ButtonGroup`), has wider padding (`px-2.5` xs, `px-3` sm, `px-3.5` default, `px-5` lg, `px-6` xl), a 40 px `lg` and a 44 px `xl`, its `outline` variant uses the `--input` border in both modes, and it takes `loading` (below); `toast` shows toasts at the top center (the viewport is pinned to the top, toasts stack downward and enter and leave from above, and `swipeDirection` defaults to `up`); the `dialog`, `alert-dialog`, `sheet` and `drawer` overlays are `bg-black/30` without blur; dialogs, popovers, menus, `select` and `sheet` open with the `open-style` class, and `accordion` and `collapsible` panels grow to their height; `dropdown-menu` and `select` lists have 32 px rows, open 6 px below their trigger (`select` never over it) and fit their longest item, at least 160 px (a `select` list at least its trigger's width); `sidebar`'s `SidebarMenuSkeleton` derives its width from `useId` instead of `Math.random` so the server render and hydration agree.
- A form's button that sends it needs `type="submit"`: Base UI's `Button` renders `type="button"`, so without it the form never sends.
- A button's look comes from its `size` and `variant` and the `--button-radius` token, never from classes. Pick the size by place: `default` (32 px) inside the app (toolbars, cards, lists, dialogs), `sm` (28 px) in dense rows and tables, `lg` (40 px) for a page's main action and the button beside it, `xl` (44 px) for the home page's opening and a form's full-width send button (`AuthFlow` sizes its own buttons); the app's button style can make the page action smaller. Never put a height (`h-*`, `min-h-*`; `h-auto` is fine), `px-*`, a text size (`text-xs`, `text-[13px]`), `font-*` or `rounded-*` on a `Button` or after `buttonVariants(…)`; colours such as `text-muted-foreground`, `w-full`, margins, `self-*` and `rounded-full` on an `icon` size or an `sm` suggestion chip are fine. Buttons side by side share one size. `verify` checks it.
- One filled button (the `default` variant) per area of the screen; the one beside it is `outline` or `secondary`, the rest `ghost` or `link`.
- A picker is `Select` with `items={[{ value, label }, …]}` (without `items` it shows the raw value, 'warm' for 'Warm & friendly'); never a raw `<select>`, whose arrow and list the browser draws.
- The components are built on Base UI, not Radix: compose with the `render` prop instead of `asChild`, e.g. `<DropdownMenuTrigger render={<Button variant="outline" />}>`. For a link that looks like a button, put the classes on the link, `<Link to="/" className={buttonVariants({ variant: 'outline' })}>`: `<Button render={<Link />}>` gives the link `role="button"`. To add classes, use `cn(buttonVariants({ variant: 'outline' }), 'hidden md:inline-flex')`; never join strings onto `buttonVariants()`.
- Merge classes with `cn` (`import { cn } from 'cn'`, as the components do; `@/lib/utils` re-exports it for registry code that imports it from there). Put conditional classes in its object form: `cn('base', { 'opacity-50': isDisabled })`.
- `RootLayout` in `src/routes/__root.tsx` mounts `TooltipProvider` and `Toaster`. Show a toast with `toast.add({ title, description, type })` from `@/components/ui/toast`; do not add `sonner`, which brings `next-themes` and ignores this app's theme store.
- Blocks side by side line up on purpose: every flex row and two-column grid names its vertical alignment, because the default lines them up at the top and a shorter block looks dropped. `items-center` for things of different heights next to each other (text beside a picture, an icon beside its label, a logo beside the menu and a button), `md:items-center` when the row stacks on phones; `items-stretch` for cards that share one height (their buttons at the bottom with `mt-auto` in a `flex flex-col` card); `items-start` for a long column beside a short one; `items-baseline` for text of different sizes on one line. `verify` checks it.

### Tokens

- `:root` holds the look: shadcn's tokens `--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent` (each with its `-foreground`), `--destructive`, `--border`, `--input`, `--ring`, `--chart-1`…`--chart-5`, the `--sidebar-*` set and `--radius`, and the template's `--button-radius` (the corners of buttons, as `rounded-(--button-radius)`: `9999px` for pills, or a step of `--radius` such as `calc(var(--radius) * 0.8)`). Every one stays: the components read them. Any CSS colour format works; shadcn uses `oklch()`. It also holds the template's motion tokens (`--reveal-duration`, `--reveal-distance`, `--ease-reveal`, `--change-duration` and the five `--open-*`, below).
- `@theme inline` holds the fonts (`--font-sans` for text, `--font-heading` for headings, `--font-display` for a display face, which is the heading face until the app sets one, `--font-mono` if the app needs one) and turns tokens into Tailwind classes: `--color-primary: var(--primary)` gives `bg-primary`, `text-primary`, `border-primary`, and the `--radius-*` steps give `rounded-sm` … `rounded-4xl`.
- `.dark` exists only when the app has dark mode, and then sets every `:root` colour (shadows included); radius, sizes and motion carry over.
- A token the app adds keeps the same shape: its value in `:root` (and `.dark`), its class in `@theme inline`, and a comment on its line saying what it styles, which the owner reads in the design settings. A value that holds a colour, shadows included, goes in `:root`, so dark mode and the owner can change it. Tailwind's namespaces give the classes: `--color-*`, `--font-*`, `--shadow-*`, `--text-*`, `--ease-*`, `--animate-*`.
  ```css
  :root {
    --ticket: oklch(0.95 0.03 90); /* Order slips on the dashboard */
    --ticket-foreground: oklch(0.28 0.03 60); /* Text on order slips */
    --lifted: 0 12px 32px oklch(0.25 0.03 60 / 14%); /* Cards that float over a photo */
  }
  @theme inline {
    --color-ticket: var(--ticket);
    --color-ticket-foreground: var(--ticket-foreground);
    --shadow-lifted: var(--lifted);
    --font-display:
      'Fraunces Variable', serif; /* The home page's big headings */
    --text-hero: clamp(3rem, 8vw, 7rem); /* The home page's opening line */
    --animate-rise: rise 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) both; /* How the opening line arrives */
    @keyframes rise {
      from {
        opacity: 0;
        transform: translateY(1.5rem);
      }
    }
  }
  ```
  Then `bg-ticket text-ticket-foreground shadow-lifted`, `font-display text-hero motion-safe:animate-rise`.
- Fonts are served by the app: find the face's package with `pnpm view @fontsource-variable/<name> version` (no variable version: `@fontsource/<name>`), `pnpm add` it, `@import` it at the top of `styles.css`, and name its family (from the package's README) in the font token. Never link Google Fonts.
- In the code, use the classes (`bg-primary`, `text-muted-foreground`, `border-border`, `rounded-lg`, `font-heading`) or `var(--name)`. Never a colour value (`#333`, `rgb()`, `oklch()`), a Tailwind palette colour (`bg-amber-100`, `text-slate-600`), an arbitrary colour, shadow, radius or font (`text-[#333]`, `shadow-[0_2px_8px_…]`, `rounded-[13px]`, `font-[Georgia]`), or a colour or `fontFamily` in `style`. A drawn SVG uses `currentColor` or `var(--name)`. `black` and `white` are fine for overlays and text on photos; sizes and spacing may be arbitrary (`max-w-[68ch]`, `text-[clamp(…)]`).
- Your own CSS rules go inside `@layer base { … }` in `styles.css`, with colours from `var(--name)`: a rule outside a layer beats every Tailwind class (a bare `a { color: inherit; }` makes `text-white` on a link do nothing). There are no other CSS files.
- Text stays readable: each `-foreground` on its token, and `--foreground` and `--muted-foreground` on `--background`, at least 4.5 to 1.
- One look by default: `DEFAULT_THEME` in `src/lib/theme.ts` is `light`, so `:root` is the app's look on every device, there is no `.dark` and no light/dark switch. Add dark mode only when the user asks for it: set `DEFAULT_THEME` to `system`, add `.dark` with every colour token, and put `ModeToggle` in the header. A product that is dark only (a media studio): `DEFAULT_THEME` is `dark`, its dark palette is `:root`, and there is no `.dark` and no `ModeToggle`. The theme is held by `useThemeStore` (`src/stores/theme-store.ts`), saved in `localStorage` under `theme` and applied by an inline script before the page paints. The store hydrates after mount, so style theme-dependent UI with `dark:` classes rather than reading the store during render.
- Tailwind scans `src/` only (`source('.')` in `styles.css`).

### Motion and loading

- Pages cross-fade into each other when people navigate (`defaultViewTransition` in `src/router.tsx`; off for reduced motion in `styles.css`). Loading has two layers. Every page change gets the app's one cue, after 150 ms so quick pages show nothing: `python -m agentic.sandbox_service loading-look` deals it from frontend-design's `loading-styles.md` (the template's `RouteProgress` bar in `RootLayout`, or from `@/components/page-pending` the nav icon `PendingIcon`, the logo mark `PendingMark` or the dimmed page `PendingContent`). Never two cues. A page that waits on the network also gets its skeletons for a long wait (next lines). An app dealt the Skeleton cue has no 150 ms cue: its skeletons are the cue.
- `--change-duration` with `--ease-reveal` is how fast the app answers a click: the page cross-fade, the bar finishing, `animate-change`. Set it from the business: slower for a calm brand, quicker for a tool, `0s` for none.
- Dialogs, menus, sheets, accordions and the chat's file viewer open in the app's opening style: run `python -m agentic.sandbox_service open-look` once, which deals two of frontend-design's `opening-styles.md` (Glide, Spring, Zoom, Focus, Snap), and set the five `--open-*` tokens of the one that fits in `:root`. A popup or panel of the app's own opens with the `open-style` class (plus `open-rise` for one that rises like a dialog): it starts from `--open-scale` and `--open-blur` at its transform origin and closes quicker.
- `<Reveal>` from `@/components/reveal` brings a section in as its page opens: wrap the opening's parts and stagger them with `delay` (milliseconds). `<Reveal inView>` brings in a section further down as it scrolls into view. It is pure CSS: it starts before hydration, always ends fully visible, and shows nothing moving to people who ask for reduced motion. Its speed, distance and easing are the `--reveal-duration`, `--reveal-distance` and `--ease-reveal` tokens, and `animate-reveal` / `reveal-in-view` are the classes behind it.
  ```tsx
  <Reveal><h1>…</h1></Reveal>
  <Reveal delay={120}><p>…</p></Reveal>
  <Reveal inView><section>…</section></Reveal>
  ```
- A landing page gets scroll effects and animation only when the owner asks for them: then follow frontend-design's `landing-motion.md`, which names the moments that fit and the ready parts they use (`Marquee`, `TypedText`, `LoopVideo`, `ScrollStory`, `scroll-grow`, `scroll-part`). A video that plays by itself is always `<LoopVideo>`.
- `tw-animate-css` is installed too: `animate-in fade-in slide-in-from-bottom-4 duration-500 fill-mode-both`, with `delay-*`; `animate-out` and `fade-out` for leaving. The ready parts (dialog, sheet, popover, menus, select, accordion, collapsible, toast) already animate their opening and closing. A named animation the app adds is a token (`--animate-*` above). Put motion behind `motion-safe:` so people who ask for reduced motion get none.
- Motion (`motion`) is for what CSS can't do, and only in an app that needs it: things that move when the layout changes (a list reordering, a card opening into a page), drag and swipe, something leaving the screen, a sequence tied to scrolling (`useScroll`). `pnpm add motion --prefer-offline` adds the tested version already on this machine; import from `motion/react`, never `framer-motion`. Entrances, hovers and fades stay `<Reveal>` and CSS. Never hide the opening's headline or biggest picture with `initial`: the server sends them hidden. Wrap the app in `<MotionConfig reducedMotion="user">`, and animate colours only through tokens (`var(--primary)`). `verify` asks to remove it when nothing imports it.
- A button whose work takes a moment shows it: `<Button loading={save.isPending}>Save</Button>` shows a spinner, sets `aria-busy`, ignores clicks and keeps keyboard focus, so a second click can't send twice. `Spinner` is the same spinner on its own.
- A page whose loader waits on the network (lists, records, results) gets a `pendingComponent` on its route: `Skeleton`s in that page's own layout. It shows after 1 s (the router's default; `pendingMs: 300` in an app dealt the Skeleton cue) and cross-fades into the page. A frame shared by several pages (header, sidebar) lives in a layout route with `<Outlet />`, so a loading page draws only its content, never the frame again. No `defaultPendingComponent`: it is the same spinner on every page.
- Slow, secondary data (a chart, suggestions) starts in the loader without waiting, `void context.queryClient.query(chartQueryOptions).catch(() => {})`, and is read inside `<Suspense fallback={<ChartSkeleton />}>`, so the page opens without it.
- A search or page that the server runs (its text or page number is in the query key) keeps the old list while the next one loads: read that list with `useQuery({ ...ordersQueryOptions(search), placeholderData: keepPreviousData })` and dim it while `isPlaceholderData`. `useSuspenseQuery` drops `placeholderData`, so a new key there flashes the page's skeletons. A filter on data the page already has needs none of this.
- A part that changes after a click (a form's next step, a swapped panel, the row just added) arrives with `motion-safe:animate-change`, a short fade and rise. It answers the click: never on a page's first render or a list's first rows.

## Libraries

- None of these is required: use one when the app needs what it does. A short list, a one-field search or a single date shown as text needs none of them.
- A table people sort, filter or page through (orders, members, bookings): `@tanstack/react-table` with the ready `Table` parts. It is version 9, newer than what you may remember: load its `getting-started` skill first; `table-state` and `table-features` cover the rest.
- A form with several fields or rules to check: `@tanstack/react-form` with a Zod schema and the ready `Field` parts, so each field shows its own error and the button shows the form is busy:
  ```tsx
  const form = useForm({
    defaultValues: { name: '' },
    validators: {
      onSubmit: z.object({ name: z.string().min(1, 'Add a name') }),
    },
    onSubmit: ({ value }) => saveBooking({ data: value }),
  });

  <form
    onSubmit={(event) => {
      event.preventDefault();
      void form.handleSubmit();
    }}
  >
    <form.Field name="name">
      {(field) => (
        <Field data-invalid={!field.state.meta.isValid}>
          <FieldLabel htmlFor={field.name}>Name</FieldLabel>
          <Input
            id={field.name}
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.value)}
            aria-invalid={!field.state.meta.isValid}
          />
          <FieldError errors={field.state.meta.errors} />
        </Field>
      )}
    </form.Field>
    <form.Subscribe selector={(state) => state.isSubmitting}>
      {(busy) => (
        <Button type="submit" loading={busy}>
          Save
        </Button>
      )}
    </form.Subscribe>
  </form>;
  ```
- Dates the app formats or works out: `date-fns` (`format`, `formatDistanceToNow`, `addDays`, ...) and `@date-fns/tz` (`TZDate`) for a place's own time zone. The database keeps times in UTC.
- On this machine, ready for the app that needs one (`pnpm add <name> --prefer-offline` gives the tested version): `@dnd-kit/core` with `@dnd-kit/sortable` (drag to reorder, boards), `@tanstack/react-virtual` (long lists and feeds), `qrcode.react` (tickets, table menus), `canvas-confetti` with `@types/canvas-confetti` (one celebration), `maplibre-gl` with `react-map-gl` (maps on OpenFreeMap's free tiles, `https://tiles.openfreemap.org/styles/liberty`, inside `<ClientOnly>` on the page with the map only), `shiki` (code highlighting in an assistant's answers, with the `css-variables` theme so colours stay tokens), `wavesurfer.js` (an audio waveform to play, seek or trim), `@xyflow/react` (a canvas of connected steps, like an agent's workflow), `@paper-design/shaders-react` (`MeshGradient`, a slow shader behind a landing page's opening, the Ambient field moment, coloured with `useTokenColors`) and `motion` (Motion and loading, above). Use these rather than another library for the same job, and add one only for what the app does: `verify` asks to remove a library nothing uses.

## Code style

- TypeScript strict (plus `noUncheckedIndexedAccess`, `noUnusedLocals`, `verbatimModuleSyntax`: write `import type` for type-only imports). The `@/*` alias maps to `src/*`.
- Prettier (single quotes, semicolons, Tailwind class sorting) and ESLint (typescript-eslint, React Hooks including the React Compiler rules, TanStack Router and Query, jsx-a11y) with zero warnings allowed. Outside `src/components/ui` and `src/routes`, a file exports only components or only non-components, so Fast Refresh keeps working.

## Deployment

- On Starty, publishing is the owner's Publish button: it builds the app and puts it live at its own address. Never deploy, run `wrangler deploy`, or add `routes`, `custom_domain` or bindings for it.
- Outside Starty, `wrangler.jsonc` describes the Worker: its `name` (`app`, rename it per app), the entry (`src/server.ts`), compatibility date and flags, the `workers.dev` URL, and observability. `pnpm build` writes `dist/client` (static assets) and `dist/server` (the Worker and a generated `wrangler.json`); `wrangler deploy` run from the project root picks up that build.
- To serve a custom domain, add `"routes": [{ "pattern": "app.example.com", "custom_domain": true }]` to `wrangler.jsonc`. Once the domain works, set `"workers_dev": false` so the `workers.dev` URL stops serving a second copy.

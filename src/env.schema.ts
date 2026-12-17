import { z, type ZodType } from 'zod';

type EnvSchema = Record<string, ZodType>;

export const CLIENT_ENV_PREFIX = 'VITE_';

// Browser-safe variables. Each name must start with VITE_; Vite inlines the
// values at build time, so they ship in the client bundle. Never put secrets here.
// Example: VITE_API_URL: z.url(),
export const clientEnvSchema = {} satisfies EnvSchema;

// Server-only variables, read at runtime from the Worker's environment
// (.env.local locally; Worker variables and secrets once deployed).
export const serverEnvSchema = {
  // The app's Postgres database (Neon). Not set until the app has one.
  STARTY_DATABASE_URL: z.url().optional(),
  // Sign-in for the app's visitors (Neon Auth). Set together with the database.
  STARTY_NEON_AUTH_BASE_URL: z.url().optional(),
  STARTY_NEON_AUTH_COOKIE_SECRET: z.string().min(32).optional(),
  // The app's analytics (where events go, and the key that sends them). Server-only.
  STARTY_ANALYTICS_INGEST_URL: z.url().optional(),
  STARTY_ANALYTICS_KEY: z.string().min(1).optional(),
  // Payments through Starty (the owner's Stripe). Not set until the app asks for them.
  STARTY_PAYMENTS_URL: z.url().optional(),
  STARTY_PAYMENTS_TOKEN: z.string().min(1).optional(),
  STARTY_PAYMENTS_WEBHOOK_SECRET: z.string().min(1).optional(),
  // Signs Lumi license keys without storing them as reusable credentials.
  LUMI_LICENSE_SECRET: z.string().min(32).optional(),
  // Customer support through Starty (the support chat). Set for every app; the chat is added on request.
  STARTY_SUPPORT_URL: z.url().optional(),
  STARTY_SUPPORT_TOKEN: z.string().min(1).optional(),
  STARTY_SUPPORT_SECRET: z.string().min(1).optional(),
  // The address customers email for support, support@<slug>.starty.app: set on the published site only.
  STARTY_SUPPORT_EMAIL: z.email().optional(),
  // Starty's capabilities service (src/lib/capabilities.server.ts). Set once the app uses a
  // capability.
  STARTY_CAPABILITIES_URL: z.url().optional(),
  STARTY_CAPABILITIES_KEY: z.string().min(1).optional(),
  STARTY_APP_ID: z.string().min(1).optional(),
  // The project's email (set by the platform): where the app sends, and its token. Server-only.
  STARTY_EMAIL_URL: z.url().optional(),
  STARTY_EMAIL_TOKEN: z.string().min(1).optional(),
  // Starty's Users and CRM (src/lib/crm.server.ts): where the app says who signed up or in, and
  // its token. Server-only; set on the published site only.
  STARTY_CRM_URL: z.url().optional(),
  STARTY_CRM_TOKEN: z.string().min(1).optional(),
  // The project owner's Starty addresses, comma-separated (src/lib/owner.server.ts): who opens the
  // owner pages. Set by the platform on the published site and in the preview; never set it yourself.
  STARTY_OWNER_EMAILS: z.string().optional(),
  // Starty signs each call of the app's scheduled jobs with it (src/lib/jobs.server.ts). Set by the platform.
  STARTY_JOBS_SECRET: z.string().min(1).optional(),
  // Set when the app is published: its address, its share picture and its icon (src/lib/site.functions.ts).
  STARTY_SITE_URL: z.url().optional(),
  STARTY_OG_IMAGE_URL: z.url().optional(),
  STARTY_FAVICON_URL: z.url().optional(),
} satisfies EnvSchema;

import { createEnv } from '@t3-oss/env-core';
import {
  CLIENT_ENV_PREFIX,
  clientEnvSchema,
  serverEnvSchema,
} from './env.schema';

// One typed, validated env object for server and browser code. Server
// variables are only readable on the server; reading one in the browser throws.
export const env = createEnv({
  server: serverEnvSchema,
  clientPrefix: CLIENT_ENV_PREFIX,
  client: clientEnvSchema,
  runtimeEnv: {
    ...(import.meta.env.SSR ? process.env : {}),
    ...import.meta.env,
  },
  isServer: import.meta.env.SSR,
  emptyStringAsUndefined: true,
});

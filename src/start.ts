import {
  createSerializationAdapter,
  isNotFound,
  isRedirect,
} from '@tanstack/react-router';
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start';
import { PublicError, SIGNED_OUT, SignedOutError } from '@/lib/public-error';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Keeps a PublicError a PublicError on its way to the browser, so components
// and the default error page can tell it apart from masked errors.
const publicErrorAdapter = createSerializationAdapter({
  key: 'public-error',
  test: (value): value is PublicError => value instanceof PublicError,
  toSerializable: (error) => ({
    message: error.message,
    signedOut: error instanceof SignedOutError,
  }),
  fromSerializable: ({ message, signedOut }) =>
    signedOut ? new SignedOutError() : new PublicError(message),
});

// A tab loads who is signed in once; this tells it the server signed them out (useViewerCheck).
const noticeSignOut = createMiddleware({ type: 'function' }).client(
  async ({ next }) => {
    try {
      return await next();
    } catch (error) {
      if (error instanceof SignedOutError && typeof window !== 'undefined') {
        window.dispatchEvent(new Event(SIGNED_OUT));
      }
      throw error;
    }
  }
);

// Errors thrown by server functions are serialized into the page and the RPC
// response. In production, replace unexpected ones with a generic error so
// internal details (queries, upstream responses, credentials) stay on the
// server, where they are logged.
const maskServerErrors = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    try {
      return await next();
    } catch (error) {
      if (
        import.meta.env.DEV ||
        isRedirect(error) ||
        isNotFound(error) ||
        error instanceof PublicError
      ) {
        throw error;
      }
      console.error(error);
      // eslint-disable-next-line preserve-caught-error -- the cause must not reach the browser
      throw new Error('Internal server error');
    }
  }
);

export const startInstance = createStart(() => ({
  serializationAdapters: [publicErrorAdapter],
  requestMiddleware: [
    // Reject cross-site browser calls to server functions.
    createCsrfMiddleware({
      filter: (ctx) => ctx.handlerType === 'serverFn',
    }),
    // Same for state-changing server routes. Requests without Origin or
    // Sec-Fetch-Site headers come from non-browser clients (webhooks, curl)
    // and are let through.
    createCsrfMiddleware({
      filter: (ctx) =>
        ctx.handlerType === 'router' && !SAFE_METHODS.has(ctx.request.method),
      allowRequestsWithoutOriginCheck: true,
    }),
  ],
  functionMiddleware: [noticeSignOut, maskServerErrors],
}));

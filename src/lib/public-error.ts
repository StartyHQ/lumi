// Throw this from a server function when its message is meant for the user
// (e.g. "That email is already registered"). Any other error thrown on the
// server reaches the browser as "Internal server error" in production; see
// src/start.ts.
export class PublicError extends Error {
  override name = 'PublicError';
}

// The server no longer knows who is calling: they signed out in another tab, or their session ended.
export class SignedOutError extends PublicError {
  override name = 'SignedOutError';
  constructor() {
    super('Sign in to continue.');
  }
}

export const SIGNED_OUT = 'starty:signed-out';

// Browsers word a request that never reached the server differently.
const OFFLINE = /failed to fetch|load failed|networkerror/i;

// What to show when something a person did fails: a PublicError's own words,
// never a status code or what went wrong inside.
export function errorMessage(error: unknown): string {
  if (error instanceof PublicError) return error.message;
  if (error instanceof TypeError && OFFLINE.test(error.message)) {
    return "Can't reach the app right now. Check your connection and try again.";
  }
  return 'Something went wrong. Please try again.';
}

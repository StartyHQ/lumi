// Neon's React client for the app's own /api/auth; despite the entry's name, nothing from Next.js.
import { createAuthClient } from '@neondatabase/auth/next';

import { errorMessage } from '@/lib/public-error';

export const authClient = createAuthClient();

const WRONG_PASSWORD =
  "That email and password don't match. Check them and try again.";
const TAKEN = 'There is already an account with this email. Sign in instead.';
const TOO_MANY = 'Too many tries. Wait a minute, then try again.';
const UNCONFIRMED = 'Confirm your email first: enter the code we sent you.';
const GOOGLE_UNFINISHED = "Google sign-in didn't finish. Try again.";
const NOT_CONFIRMED = new Set(['email_not_confirmed', 'email_not_verified']);

// Neon's codes (thrown) and Better Auth's (returned), lower-cased.
const BY_CODE: Record<string, string> = {
  invalid_credentials: WRONG_PASSWORD,
  invalid_email_or_password: WRONG_PASSWORD,
  invalid_password: WRONG_PASSWORD,
  user_already_exists: TAKEN,
  user_already_exists_use_another_email: TAKEN,
  email_exists: TAKEN,
  weak_password: 'That password is too short. Choose a longer one.',
  password_too_short: 'That password is too short. Choose a longer one.',
  email_address_invalid: 'Enter a valid email address.',
  invalid_email: 'Enter a valid email address.',
  user_not_found: 'No account uses this email.',
  session_expired: 'You were signed out. Sign in again.',
  email_not_confirmed: UNCONFIRMED,
  email_not_verified: UNCONFIRMED,
  over_request_rate_limit: TOO_MANY,
  over_email_send_rate_limit: TOO_MANY,
  account_not_linked:
    'This email already has an account. Sign in with your email and password.',
  access_denied: GOOGLE_UNFINISHED,
};
// The email code's errors come only as words.
const BY_WORDS: [RegExp, string][] = [
  [/expired/i, 'That code has expired. Send a new code.'],
  [/too many attempts/i, 'Too many wrong codes. Send a new code.'],
  [
    /invalid otp|invalid code/i,
    "That code isn't right. Check the email and try again.",
  ],
];
// Google's popup (in the preview's frame) fails only in words, with no status.
const POPUP_WORDS: [RegExp, string][] = [
  [/popup blocked/i, 'Allow pop-ups for this site, then try again.'],
  [/popup timed out/i, 'Google sign-in took too long. Try again.'],
  [/popup was closed|no session verifier/i, GOOGLE_UNFINISHED],
];

// One plain sentence for a sign-in form, whatever failed: Neon's client throws
// for every failed call (a wrong password, an email in use, a wrong code,
// sign-in down) and a few calls return { error } instead.
export function authErrorMessage(error: unknown): string {
  const { status, code, message } = details(error);
  if (status === undefined) {
    const popup = POPUP_WORDS.find(([words]) => words.test(message));
    return popup?.[1] ?? errorMessage(error);
  }
  if (status === 429) return TOO_MANY;
  if (status >= 500) {
    return "Sign-in isn't answering right now. Try again in a moment.";
  }
  const known =
    (code ? BY_CODE[code] : undefined) ??
    BY_WORDS.find(([words]) => words.test(message))?.[1];
  return known ?? 'Something went wrong. Please try again.';
}

// Signs in, or signs up, with Google: no email code. Google comes back to /auth/callback, which
// opens `next`, or this page again with a message when it didn't work.
export async function signInWithGoogle(next = '/') {
  const callbackURL = new URL('/auth/callback', window.location.origin);
  callbackURL.search = new URLSearchParams({
    next,
    back: window.location.pathname + window.location.search,
  }).toString();
  // In the preview's frame Google runs in a pop-up, which reports a failure only by closing.
  let failure: string | undefined;
  const heard = (
    event: MessageEvent<{ type?: string; error?: string } | null>
  ) => {
    if (
      event.origin === window.location.origin &&
      event.data?.type === GOOGLE_FAILED
    )
      failure = event.data.error;
  };
  window.addEventListener('message', heard);
  try {
    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: callbackURL.href,
      errorCallbackURL: callbackURL.href,
    });
    if (error) throw error;
  } catch (error) {
    throw failure ? googleError(failure) : error;
  } finally {
    window.removeEventListener('message', heard);
  }
  // The page is on its way to Google: the caller's button keeps waiting.
  await new Promise<never>(() => {});
}

export const GOOGLE_FAILED = 'starty:google-failed';

// Where to go after signing in, as the address gave it: only this app's own paths, never another site.
export function ownPath(path: string | null | undefined, fallback = '/') {
  return path && /^\/(?![/\\])/.test(path) ? path : fallback;
}

// What Google's return address says went wrong (`?error=`), as authErrorMessage reads it.
export function googleError(code: string) {
  return Object.assign(new Error(code), {
    status: 400,
    code: code.toLowerCase(),
  });
}

// Each new code replaces the last one, so only the newest email's code works.
export async function sendEmailCode(email: string) {
  const { error } = await authClient.emailOtp.sendVerificationOtp({
    email,
    type: 'email-verification',
  });
  if (error) throw error;
}

// Neon emails the sign-up's code itself: asking for another would send a second email and void the first.
export async function signUpAndSendCode(input: {
  name: string;
  email: string;
  password: string;
}) {
  const { error } = await authClient.signUp.email(input);
  if (error) throw error;
}

// 'code': the address isn't confirmed yet and a new code is on its way.
export async function signInOrSendCode(input: {
  email: string;
  password: string;
}): Promise<'signed_in' | 'code'> {
  try {
    const { data, error } = await authClient.signIn.email(input);
    if (error) throw error;
    // Some sign-in settings let an unconfirmed address in: it still needs the code.
    if (data?.user.emailVerified) return 'signed_in';
  } catch (error) {
    if (!NOT_CONFIRMED.has(details(error).code ?? '')) throw error;
  }
  await sendEmailCode(input.email);
  return 'code';
}

function details(error: unknown) {
  const found =
    typeof error === 'object' && error !== null
      ? (error as Record<string, unknown>)
      : {};
  return {
    status: typeof found.status === 'number' ? found.status : undefined,
    code: typeof found.code === 'string' ? found.code.toLowerCase() : undefined,
    message: typeof found.message === 'string' ? found.message : '',
  };
}

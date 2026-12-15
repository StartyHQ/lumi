// The EU and EEA, the UK and Brazil ask first: the visitor id follows a signed-in person.
const ASK_FIRST = new Set(
  'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK IS LI NO GB BR'.split(
    ' '
  )
);
// Cloudflare's "unknown" and Tor codes.
const NO_COUNTRY = new Set(['XX', 'T1']);

export const CHOICE_COOKIE = 'privacy_choice';
export const CHOICE_DAYS = 182;

export type Choice = 'yes' | 'no';

export interface Privacy {
  // The app counts visits at all (it has an analytics key).
  counts: boolean;
  askFirst: boolean;
}

// No country (an unknown address) is asked first.
export function asksFirst(country: string | null | undefined) {
  const code = country?.toUpperCase() ?? '';
  return (
    !/^[A-Z]{2}$/.test(code) || NO_COUNTRY.has(code) || ASK_FIRST.has(code)
  );
}

export function choiceIn(cookies: string | null | undefined): Choice | null {
  for (const part of (cookies ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === CHOICE_COOKIE && (value === 'yes' || value === 'no'))
      return value;
  }
  return null;
}

export function counted(choice: Choice | null, askFirst: boolean) {
  return choice === 'yes' || (choice === null && !askFirst);
}

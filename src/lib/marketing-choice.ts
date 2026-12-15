import { z } from 'zod';

import {
  KEPT_CHOICE_KEY,
  keptChoiceRecord,
  readKeptChoice,
} from '@/lib/contacts-core';

// What a person chose in <MarketingConsent />: whether they ticked the box, and which wording
// they saw (the owner's consent text version, such as v3). No wording yet: the box starts ticked.
export const TEXT_VERSION = /^v[1-9][0-9]{0,8}$/;
export const marketingChoiceSchema = z.object({
  optedIn: z.boolean(),
  textVersion: z.string().regex(TEXT_VERSION).nullable(),
});
export type MarketingChoice = z.infer<typeof marketingChoiceSchema>;
export const NO_MARKETING: MarketingChoice = {
  optedIn: false,
  textVersion: null,
};

// "Continue with Google" leaves the page. Just before it goes, the sign-up screen keeps the box's
// choice in this tab, ticked or not (null from a screen without the box: nothing is kept), and
// the sign-in change after Google's return takes it (/auth/callback, useSignInChange).
// Browser-only on purpose: it holds one choice across one redirect; the consent itself is Starty's.
export function keepMarketingChoice(choice: MarketingChoice | null): void {
  try {
    if (choice) {
      sessionStorage.setItem(
        KEPT_CHOICE_KEY,
        keptChoiceRecord(choice, Date.now())
      );
    } else {
      sessionStorage.removeItem(KEPT_CHOICE_KEY);
    }
  } catch {
    // No storage here (blocked site data, a server render): nothing is carried, so no consent.
  }
}

// The kept choice, once: it is gone after this, whatever it was.
export function takeMarketingChoice(): MarketingChoice | undefined {
  try {
    const kept = readKeptChoice(
      sessionStorage.getItem(KEPT_CHOICE_KEY),
      Date.now()
    );
    sessionStorage.removeItem(KEPT_CHOICE_KEY);
    return kept;
  } catch {
    return undefined;
  }
}

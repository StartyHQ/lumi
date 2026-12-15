import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { trackSignUp } from '@/lib/analytics.server';
import { currentUser, signInReady } from '@/lib/auth.server';
import { cleanTimezone, firstName } from '@/lib/contacts-core';
import {
  consentFrom,
  marketingSettings,
  requestLocale,
  upsertContact,
} from '@/lib/contacts.server';
import { savePerson } from '@/lib/crm.server';
import { marketingChoiceSchema } from '@/lib/marketing-choice';

// Saves the person who just signed up or signed in as a marketing contact, with their choice in
// <MarketingConsent /> when they saw it, counts a sign-up, and tells Starty's Users and CRM who
// they are (the published site only). Called by useSignInChange.
export const syncContact = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      source: z.enum(['signup', 'signin']),
      marketing: marketingChoiceSchema.optional(),
      timezone: z.string().max(64).optional(),
      // The page of a sign-up (pageContext()): trackSignUp keeps only its page keys.
      page: z.unknown().optional(),
    })
  )
  .handler(async ({ data }): Promise<null> => {
    try {
      if (!signInReady()) return null;
      // Fresh: the session cookie can be minutes old right after the email code, and this call
      // carries the only record of the box being ticked.
      const user = await currentUser({ fresh: true });
      // Checked here too: older apps' currentUser() also returns accounts not verified yet.
      if (!user || user.emailVerified !== true) return null;
      await Promise.all([
        data.source === 'signup' ? trackSignUp(user.id, data.page, user) : null,
        upsertContact({
          external_id: user.id,
          address: user.email,
          first_name: firstName(user.name),
          locale: requestLocale(),
          timezone: cleanTimezone(data.timezone),
          source: data.source,
          consent: consentFrom(data.marketing),
        }),
        savePerson(user, data.source),
      ]);
    } catch (error) {
      console.warn(
        '[contacts] sign-in contact not saved',
        error instanceof Error ? error.name : 'error'
      );
    }
    return null;
  });

export type MarketingOffer = { text: string; textVersion: string };

// The owner's consent wording for the box, or null while marketing is off for this project.
export const getMarketingOffer = createServerFn({ method: 'GET' }).handler(
  async (): Promise<MarketingOffer | null> => {
    const settings = await marketingSettings();
    return (
      settings && {
        text: settings.consent_text,
        textVersion: settings.consent_text_version,
      }
    );
  }
);

export const marketingOfferQueryOptions = queryOptions({
  queryKey: ['starty', 'marketing-offer'],
  queryFn: () => getMarketingOffer(),
  staleTime: 300_000,
});

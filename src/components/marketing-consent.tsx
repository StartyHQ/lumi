import { useQuery } from '@tanstack/react-query';
import { useEffect, useId } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { marketingOfferQueryOptions } from '@/lib/contacts.functions';
import type { MarketingChoice } from '@/lib/marketing-choice';

// The "send me emails" box of sign-up and checkout forms, in the owner's own words. Shows nothing
// while marketing is off for this project. Starts ticked; the person can untick it.
export function MarketingConsent({
  value,
  onChange,
  disabled,
  className,
}: {
  value: MarketingChoice;
  onChange: (value: MarketingChoice) => void;
  disabled?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const id = useId();
  const { data: offer } = useQuery(marketingOfferQueryOptions);
  const untouched = value.textVersion === null;
  useEffect(() => {
    if (offer && untouched)
      onChange({ optedIn: true, textVersion: offer.textVersion });
  }, [offer, untouched, onChange]);
  if (!offer) return null;
  return (
    <Field orientation="horizontal" className={className}>
      <Checkbox
        id={id}
        checked={untouched || value.optedIn}
        disabled={disabled}
        onCheckedChange={(checked) =>
          onChange({
            optedIn: checked === true,
            textVersion: offer.textVersion,
          })
        }
      />
      <FieldLabel htmlFor={id} className="font-normal">
        {offer.text}
      </FieldLabel>
    </Field>
  );
}

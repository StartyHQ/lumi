import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { setResponseHeader } from '@tanstack/react-start/server';
import { z } from 'zod';

import {
  beginLicenseCheckout,
  finishLicenseCheckout,
  getLicensesForViewer,
  issueTrialForViewer,
  revokeLicenseForViewer,
  viewerHasTrialOffer,
} from '@/lib/lumi-licenses.server';

export const getHeroTrialOffer = createServerFn({ method: 'GET' }).handler(
  () => {
    setResponseHeader('Cache-Control', 'private, no-store');
    return viewerHasTrialOffer();
  }
);

export const getMyLicenses = createServerFn({ method: 'GET' }).handler(() => {
  setResponseHeader('Cache-Control', 'private, no-store');
  return getLicensesForViewer();
});

export const claimHomepageTrial = createServerFn({ method: 'POST' }).handler(
  () => {
    setResponseHeader('Cache-Control', 'private, no-store');
    return issueTrialForViewer();
  }
);

export const revokeMyLicense = createServerFn({ method: 'POST' })
  .validator(z.uuid())
  .handler(({ data }) => revokeLicenseForViewer(data));

export const startLumiCheckout = createServerFn({ method: 'POST' }).handler(
  () => beginLicenseCheckout()
);

export const checkoutLicenseResult = createServerFn({ method: 'GET' })
  .validator(z.string().regex(/^cs_[a-zA-Z0-9_]{8,200}$/))
  .handler(({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store');
    return finishLicenseCheckout(data);
  });

export const licensesQuery = queryOptions({
  queryKey: ['lumi', 'licenses'],
  queryFn: () => getMyLicenses(),
});

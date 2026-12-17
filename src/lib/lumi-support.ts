import { z } from 'zod';

const licenseKey = /LUMI-[0-9a-f-]{36}\.[0-9a-f]{64}/i;
const noKey = (value: string) => !licenseKey.test(value);
const keyWarning = 'Remove the full license key before sending.';

export const supportMessage = z
  .string()
  .trim()
  .min(1, 'Enter a message.')
  .max(4000, 'Keep your message to 4,000 characters or less.')
  .refine(noKey, keyWarning);

export const supportRequestInput = z.object({
  subject: z
    .string()
    .trim()
    .min(1, 'Enter a subject.')
    .max(120, 'Keep your subject to 120 characters or less.')
    .refine(noKey, keyWarning),
  message: supportMessage,
});

export const supportReplyInput = z.object({
  requestId: z.uuid(),
  message: supportMessage,
});

export const supportArchiveInput = z.object({
  requestId: z.uuid(),
  archived: z.boolean(),
});

import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';

import { requireUser } from '@/lib/auth.server';
import { finishUpload, startUpload } from '@/lib/capabilities.server';

// The signed-in person's uploads for Starty's capabilities: always the person from the session, never
// a user id from the browser. The bytes go from the browser straight to Starty's file store (uploadFile
// in src/lib/uploads.ts); these only start and finish each upload.
// Part of every app: keep it as it is.
const fileId = z.string().regex(/^file_[A-Za-z0-9_-]{22}$/);

export const startFileUpload = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      name: z.string().min(1).max(200),
      contentType: z.string().min(1).max(200),
      size: z.number().int().positive(),
    })
  )
  .handler(async ({ data }) => {
    const user = await requireUser();
    return startUpload(data, { userId: user.id });
  });

export const finishFileUpload = createServerFn({ method: 'POST' })
  .validator(z.object({ fileId }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    return finishUpload(data.fileId, { userId: user.id });
  });

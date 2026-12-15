import { useMutation } from '@tanstack/react-query';

import { uploadFile } from '@/lib/uploads';

// Uploads one of the signed-in person's files (a photo, a PDF, a video) for a capability:
// `upload.mutateAsync(file)` resolves with its `fileId`, ready to send to a server function that passes
// it to the capability's file input. `isPending` while it goes up; `error` is a PublicError to show.
export function useFileUpload() {
  return useMutation({ mutationFn: uploadFile });
}

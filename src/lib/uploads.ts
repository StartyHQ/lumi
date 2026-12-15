import { PublicError } from '@/lib/public-error';
import { finishFileUpload, startFileUpload } from '@/lib/uploads.functions';

/** One of the person's files, ready: `fileId`, `name`, `contentType`, `size`. */
export type UploadedFile = Awaited<ReturnType<typeof finishFileUpload>>;

// Up to 50 MB a file: images, PDF, text, Markdown, CSV, JSON, Word, Excel, PowerPoint, MP3, WAV, M4A,
// MP4, MOV and WebM. Use it as an <input type="file">'s `accept`.
export const UPLOAD_TYPES =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif,application/pdf,' +
  'text/plain,text/markdown,text/csv,application/json,' +
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document,' +
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,' +
  'application/vnd.openxmlformats-officedocument.presentationml.presentation,' +
  'audio/mpeg,audio/wav,audio/mp4,audio/webm,video/mp4,video/quicktime,video/webm';
export const UPLOAD_MAX_BYTES = 50 * 1024 * 1024;

const FAILED = "That file didn't upload. Please try again.";
const TOO_BIG = 'That file is too big: 50 MB at most.';

// Browsers leave some types out (a .md file); the service checks the real type either way.
const BY_EXTENSION: Record<string, string> = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  heic: 'image/heic',
  heif: 'image/heif',
};

/** Uploads one of the signed-in person's files, in the browser: the file goes straight to Starty's file
 * store, never through this app's server. Resolves with its `fileId`, which a server function passes to
 * a capability input that takes a file, or that <AgentChat> attaches to a message. Throws PublicError. */
export async function uploadFile(file: File): Promise<UploadedFile> {
  if (file.size > UPLOAD_MAX_BYTES) throw new PublicError(TOO_BIG);
  const contentType =
    file.type ||
    BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] ||
    'application/octet-stream';
  const ticket = await startFileUpload({
    data: { name: file.name.slice(0, 200), contentType, size: file.size },
  });
  const sent = await fetch(ticket.uploadUrl, {
    method: ticket.method,
    headers: ticket.headers,
    body: file,
  }).catch(() => null);
  if (!sent?.ok) throw new PublicError(FAILED);
  return finishFileUpload({ data: { fileId: ticket.fileId } });
}

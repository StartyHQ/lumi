import { cn } from 'cn';
import {
  FileIcon,
  FileTextIcon,
  FilmIcon,
  MusicIcon,
  PaperclipIcon,
  XIcon,
} from 'lucide-react';
import { useRef } from 'react';

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { Attachments } from '@/hooks/use-attachments';
import { UPLOAD_TYPES } from '@/lib/uploads';

// Files the person attaches to a message for an AI agent (<AgentChat> uses these, with useAttachments):
// the paperclip, what's attached while writing, and what a sent message carried.
// Part of every app with an AI agent: keep it as it is.

/** The paperclip by Send: picks files to attach (several at once). */
export function AttachButton({
  onPick,
  disabled,
  className,
}: {
  onPick: (files: FileList | null) => void;
  disabled?: boolean;
  className?: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept={UPLOAD_TYPES}
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = '';
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Attach files"
        title="Attach files"
        disabled={disabled}
        className={cn('text-muted-foreground', className)}
        onClick={() => picker.current?.click()}
      >
        <PaperclipIcon strokeWidth={1.5} />
      </Button>
    </>
  );
}

/** What's attached to the message being written, each with a way to take it off. */
export function AttachedFiles({
  attachments,
  className,
}: {
  attachments: Attachments;
  className?: string;
}) {
  if (!attachments.items.length) return null;
  return (
    <AttachmentGroup className={className}>
      {attachments.items.map((item) => (
        <Attachment key={item.key} size="sm" state={item.state}>
          <AttachmentMedia variant={item.preview ? 'image' : 'icon'}>
            {item.state === 'uploading' && !item.preview ? (
              <Spinner />
            ) : item.preview ? (
              <img src={item.preview} alt="" />
            ) : (
              <KindIcon contentType={item.contentType} />
            )}
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>{item.name}</AttachmentTitle>
            <AttachmentDescription>
              {item.state === 'uploading'
                ? 'Uploading…'
                : item.state === 'error'
                  ? item.error
                  : kindName(item.contentType)}
            </AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            <AttachmentAction
              aria-label={`Remove ${item.name}`}
              onClick={() => attachments.remove(item.key)}
            >
              <XIcon />
            </AttachmentAction>
          </AttachmentActions>
        </Attachment>
      ))}
    </AttachmentGroup>
  );
}

/** The files a sent message carried, above it in the thread. */
export function SentFiles({
  files,
  className,
}: {
  files: { fileId: string; name: string; contentType: string }[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex max-w-[85%] flex-wrap justify-end gap-1.5 self-end',
        className
      )}
    >
      {files.map((f) => (
        <Attachment key={f.fileId} size="xs">
          <AttachmentMedia>
            <KindIcon contentType={f.contentType} />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>{f.name}</AttachmentTitle>
          </AttachmentContent>
        </Attachment>
      ))}
    </div>
  );
}

function KindIcon({ contentType }: { contentType: string }) {
  const Icon = contentType.startsWith('video/')
    ? FilmIcon
    : contentType.startsWith('audio/')
      ? MusicIcon
      : contentType.startsWith('text/') || contentType.includes('pdf')
        ? FileTextIcon
        : FileIcon;
  return <Icon strokeWidth={1.5} />;
}

function kindName(contentType: string) {
  if (contentType.startsWith('image/')) return 'Image';
  if (contentType.startsWith('video/')) return 'Video';
  if (contentType.startsWith('audio/')) return 'Audio';
  if (contentType.includes('pdf')) return 'PDF';
  return 'File';
}

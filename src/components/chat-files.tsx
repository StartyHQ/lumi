import type { LucideIcon } from 'lucide-react';
import { cn } from 'cn';
import {
  AudioLinesIcon,
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  ImageIcon,
  PlayIcon,
  PresentationIcon,
  Table2Icon,
  VideoIcon,
  XIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ChatFile, FileKind } from '@/lib/chat-files';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { fileFormat, saveFile } from '@/lib/chat-files';

// What an AI agent's tools made in a turn, under its answer: pictures and videos as tiles, audio with its
// player, decks and documents as a card with their cover. Tapping one opens it in a FilePanel.

const ICONS: Record<FileKind, LucideIcon> = {
  image: ImageIcon,
  video: VideoIcon,
  audio: AudioLinesIcon,
  pdf: FileTextIcon,
  slides: PresentationIcon,
  document: FileTextIcon,
  sheet: Table2Icon,
};

const MEDIA = new Set<FileKind>(['image', 'video']);
// One picture keeps its shape, never taller than a grid of them.
const SINGLE = 'h-auto max-h-[min(28rem,60svh)] w-auto max-w-full';

export function ChatFiles({
  files,
  onOpen,
}: {
  files: ChatFile[];
  onOpen: (file: ChatFile, from: HTMLElement) => void;
}) {
  // Files that share a title are numbered, so each card and viewer has its own name.
  const named = files.map((f) => {
    const same = files.filter((g) => g.title === f.title);
    return same.length > 1
      ? { ...f, title: `${f.title} ${same.indexOf(f) + 1}` }
      : f;
  });
  const media = named.filter((f) => MEDIA.has(f.kind));
  const rest = named.filter((f) => !MEDIA.has(f.kind));
  return (
    <div className="flex flex-col gap-2">
      {media.length > 0 ? (
        <div
          className={cn(
            'grid max-w-md gap-2',
            media.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
          )}
        >
          {media.map((f) => (
            <MediaTile
              key={f.url}
              file={f}
              square={media.length > 1}
              onOpen={(from) => onOpen(f, from)}
            />
          ))}
        </div>
      ) : null}
      {rest.map((f) =>
        f.kind === 'audio' ? (
          <AudioCard key={f.url} file={f} />
        ) : (
          <FileCard key={f.url} file={f} onOpen={(from) => onOpen(f, from)} />
        )
      )}
    </div>
  );
}

// Held at a shape while it loads, then faded in; a picture that fails to load leaves the set.
function MediaTile({
  file,
  square,
  onOpen,
}: {
  file: ChatFile;
  square: boolean;
  onOpen: (from: HTMLElement) => void;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (state === 'failed') return null;
  const video = file.kind === 'video';
  return (
    <button
      type="button"
      onClick={(e) => onOpen(e.currentTarget)}
      aria-label={`Open ${file.title}`}
      className={cn(
        'group/tile relative overflow-hidden rounded-xl bg-muted ring-1 ring-foreground/8 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        square || state === 'loading'
          ? 'aspect-square'
          : 'w-fit max-w-full justify-self-start',
        { 'motion-safe:animate-pulse': state === 'loading' }
      )}
    >
      {video ? (
        <video
          src={`${file.url}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          onLoadedData={() => setState('ready')}
          onError={() => setState('failed')}
          className={cn(
            'block transition-opacity duration-200',
            square || state === 'loading' ? 'size-full object-cover' : SINGLE,
            state === 'ready' ? 'opacity-100' : 'opacity-0'
          )}
        />
      ) : (
        <img
          src={file.url}
          alt={file.title}
          loading="lazy"
          onLoad={() => setState('ready')}
          onError={() => setState('failed')}
          className={cn(
            'block transition-[opacity,transform] duration-200 group-hover/tile:scale-[1.02]',
            square || state === 'loading' ? 'size-full object-cover' : SINGLE,
            state === 'ready' ? 'opacity-100' : 'opacity-0'
          )}
        />
      )}
      {video && state === 'ready' ? (
        <span className="absolute inset-0 m-auto flex size-10 items-center justify-center rounded-full bg-black/45 text-white">
          <PlayIcon className="size-4 fill-current" strokeWidth={1.75} />
        </span>
      ) : null}
    </button>
  );
}

function FileCard({
  file,
  onOpen,
}: {
  file: ChatFile;
  onOpen: (from: HTMLElement) => void;
}) {
  const Icon = ICONS[file.kind];
  const cover = file.pages?.[0];
  const { state, seen, ready, failed } = useLoad();
  return (
    <button
      type="button"
      onClick={(e) => onOpen(e.currentTarget)}
      className={cn(
        'group/card flex w-full flex-col overflow-hidden rounded-xl bg-card text-left ring-1 ring-foreground/8 transition-colors outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50',
        cover ? 'max-w-md' : 'max-w-xl'
      )}
    >
      <span className="flex h-12 w-full items-center gap-2.5 px-3.5">
        <Icon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
          strokeWidth={1.75}
        />
        <span
          title={file.title}
          className="min-w-0 flex-1 truncate text-sm font-medium"
        >
          {file.title}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {meta(file)}
        </span>
        <ChevronRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/card:translate-x-0.5"
          strokeWidth={1.75}
        />
      </span>
      {cover ? (
        <img
          ref={seen}
          src={cover}
          alt=""
          loading="lazy"
          onLoad={ready}
          onError={failed}
          className={cn(
            'block w-full border-t border-border bg-muted object-cover object-top transition-opacity duration-(--open-duration)',
            file.kind === 'slides' ? 'aspect-video' : 'aspect-[4/3]',
            { 'opacity-0': state === 'loading' }
          )}
        />
      ) : null}
    </button>
  );
}

function AudioCard({ file }: { file: ChatFile }) {
  return (
    <div className="flex w-full max-w-md flex-col gap-2 rounded-xl bg-card px-3.5 py-3 ring-1 ring-foreground/8">
      <span className="flex items-center gap-2.5">
        <AudioLinesIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
          strokeWidth={1.75}
        />
        <span
          title={file.title}
          className="min-w-0 flex-1 truncate text-sm font-medium"
        >
          {file.title}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Download ${file.title}`}
          className="text-muted-foreground"
          onClick={() => void saveFile(file)}
        >
          <DownloadIcon strokeWidth={1.75} />
        </Button>
      </span>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- made audio has no caption track; the answer is its text */}
      <audio
        src={file.url}
        controls
        preload="metadata"
        className="h-9 w-full"
      />
    </div>
  );
}

function meta(file: ChatFile) {
  const count = file.pages?.length ?? 0;
  if (count < 2) return fileFormat(file);
  return `${count} ${file.kind === 'slides' ? 'slides' : 'pages'}`;
}

/** One file opened beside the chat (or over it on a phone): its title, Open in a new tab, Download and close,
 * then the file.
 * `focus`: take focus when it opens beside the chat (a sheet takes it by itself). */
export function FilePanel({
  file,
  onClose,
  focus = false,
  className,
}: {
  file: ChatFile;
  onClose: () => void;
  focus?: boolean;
  className?: string;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) close.current?.focus();
  }, [focus]);
  return (
    <section
      aria-label={file.title}
      className={cn('flex min-h-0 min-w-0 flex-col bg-background', className)}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 pr-2 pl-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium">{file.title}</h2>
        </div>
        {meta(file) === file.title ? null : (
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {meta(file)}
          </span>
        )}
        <a
          href={file.pdf ?? file.url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open in a new tab"
          className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
        >
          <ExternalLinkIcon strokeWidth={1.75} />
        </a>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Download ${file.title}`}
          onClick={() => void saveFile(file)}
        >
          <DownloadIcon strokeWidth={1.75} />
        </Button>
        <Button
          ref={close}
          variant="ghost"
          size="icon-sm"
          aria-label="Close"
          onClick={onClose}
        >
          <XIcon strokeWidth={1.75} />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <FileView file={file} />
      </div>
    </section>
  );
}

/** The file itself, at its own shape: also what a page puts in an ArtifactPanel of type "app". */
export function FileView({ file }: { file: ChatFile }) {
  const pdf = file.kind === 'pdf' ? file.url : file.pdf;
  const pages = file.pages ?? [];
  // Keyed by link: a page that swaps the file starts the next one loading afresh.
  if (file.kind === 'image') return <PictureView key={file.url} file={file} />;
  if (file.kind === 'video') return <VideoView key={file.url} file={file} />;
  // One cover beside a PDF is only its cover: the PDF is the whole thing.
  if (pages.length > 1 || (pages.length && !pdf))
    return (
      <div className="flex flex-col items-center gap-4 bg-muted/40 p-4 md:p-8">
        {pages.map((page, i) => (
          <PageView
            key={page}
            src={page}
            alt={`${file.kind === 'slides' ? 'Slide' : 'Page'} ${i + 1}`}
            slide={file.kind === 'slides'}
            eager={i < 2}
          />
        ))}
      </div>
    );
  if (pdf) return <PdfView key={pdf} file={file} pdf={pdf} />;
  return <Elsewhere file={file} />;
}

type Load = 'loading' | 'ready' | 'failed';

// A picture or video the browser already has is ready at once, so it never flashes its placeholder.
function useLoad() {
  const [state, setState] = useState<Load>('loading');
  const seen = useCallback(
    (media: HTMLImageElement | HTMLVideoElement | null) => {
      if (!media) return;
      const done =
        media instanceof HTMLImageElement
          ? media.complete && media.naturalWidth > 0
          : media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      if (done) setState('ready');
    },
    []
  );
  return {
    state,
    seen,
    ready: () => setState('ready'),
    failed: () => setState('failed'),
  };
}

// A file still on its way: the app's skeleton at its shape, with a spinner that names it.
function Placeholder({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Skeleton className="size-full rounded-lg" />
      <Spinner
        aria-label={`Loading ${title}`}
        className="absolute inset-0 m-auto size-5 text-muted-foreground"
      />
    </div>
  );
}

const SHOWN = 'transition-opacity duration-(--open-duration)';

function PictureView({ file }: { file: ChatFile }) {
  const { state, seen, ready, failed } = useLoad();
  if (state === 'failed') return <Elsewhere file={file} broken />;
  return (
    <div className="grid min-h-full place-items-center bg-muted/40 p-4 md:p-8">
      {state === 'loading' ? (
        <Placeholder
          title={file.title}
          className="aspect-square w-full max-w-md [grid-area:1/1]"
        />
      ) : null}
      <img
        ref={seen}
        src={file.url}
        alt={file.title}
        onLoad={ready}
        onError={failed}
        className={cn(
          'max-h-[calc(100svh-8rem)] max-w-full rounded-lg object-contain [grid-area:1/1]',
          SHOWN,
          { 'opacity-0': state === 'loading' }
        )}
      />
    </div>
  );
}

function VideoView({ file }: { file: ChatFile }) {
  const { state, seen, ready, failed } = useLoad();
  if (state === 'failed') return <Elsewhere file={file} broken />;
  return (
    <div className="grid min-h-full place-items-center bg-black p-2">
      {state === 'loading' ? (
        <Spinner
          aria-label={`Loading ${file.title}`}
          className="size-5 text-white/70 [grid-area:1/1]"
        />
      ) : null}
      <video
        ref={seen}
        src={file.url}
        controls
        autoPlay
        muted
        playsInline
        onLoadedData={ready}
        onError={failed}
        className={cn(
          'max-h-[calc(100svh-6rem)] w-full [grid-area:1/1]',
          SHOWN,
          {
            'opacity-0': state === 'loading',
          }
        )}
      />
    </div>
  );
}

// A slide or page holds its shape (16:9, or a sheet of paper) and pulses until its picture arrives.
function PageView({
  src,
  alt,
  slide,
  eager,
}: {
  src: string;
  alt: string;
  slide: boolean;
  eager: boolean;
}) {
  const { state, seen, ready, failed } = useLoad();
  return (
    <img
      ref={seen}
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      onLoad={ready}
      onError={failed}
      className={cn(
        'w-full max-w-3xl rounded-md bg-background shadow-sm ring-1 ring-foreground/8',
        {
          'aspect-video object-cover': slide,
          'aspect-[1/1.414]': !slide && state !== 'ready',
          'bg-muted motion-safe:animate-pulse': state === 'loading',
        }
      )}
    />
  );
}

// A browser that can't show a PDF in the page (most phones) shows the link instead; the skeleton waits under it.
function PdfView({ file, pdf }: { file: ChatFile; pdf: string }) {
  const [drawn, setDrawn] = useState(false);
  return (
    <div className="relative grid size-full min-h-[70svh]">
      {drawn ? null : (
        <Placeholder
          title={file.title}
          className="absolute inset-x-0 top-8 mx-auto aspect-[1/1.414] w-[min(36rem,85%)]"
        />
      )}
      <object
        data={`${pdf}#navpanes=0&view=FitH`}
        type="application/pdf"
        aria-label={file.title}
        onLoad={() => setDrawn(true)}
        className="relative size-full min-h-[70svh]"
      >
        <Elsewhere file={file} pdf={pdf} />
      </object>
    </div>
  );
}

// A file the page can't show: a PDF, or a picture or video that didn't load, opens in a new tab; others download.
function Elsewhere({
  file,
  pdf,
  broken = false,
}: {
  file: ChatFile;
  pdf?: string;
  broken?: boolean;
}) {
  const link = broken ? file.url : pdf;
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 bg-background p-8 text-center">
      <p className="text-sm text-muted-foreground">
        {broken
          ? "This file didn't load here."
          : pdf
            ? 'This PDF opens in a new tab.'
            : `${fileFormat(file)} files open in their own app.`}
      </p>
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: 'outline' })}
        >
          {broken ? 'Open it in a new tab' : 'Open the PDF'}
        </a>
      ) : (
        <Button variant="outline" onClick={() => void saveFile(file)}>
          <DownloadIcon data-icon="inline-start" strokeWidth={1.75} />
          Download the file
        </Button>
      )}
    </div>
  );
}

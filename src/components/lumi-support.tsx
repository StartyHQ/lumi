import type { ReactNode } from 'react';

import { LumiFrame } from '@/components/lumi-frame';
import { Reveal } from '@/components/reveal';
import { Skeleton } from '@/components/ui/skeleton';
import type { SupportThread } from '@/lib/lumi-support.functions';

export function SupportPage({
  title,
  description,
  wide = false,
  children,
}: {
  title: string;
  description?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <LumiFrame account>
      <main
        className={`mx-auto w-full flex-1 px-5 py-12 sm:px-6 sm:py-16 ${wide ? 'max-w-5xl' : 'max-w-2xl'}`}
      >
        <Reveal>
          <h1 className="font-heading text-4xl font-semibold tracking-tight sm:text-5xl">
            {title}
          </h1>
          {description && (
            <p className="mt-3 text-muted-foreground">{description}</p>
          )}
        </Reveal>
        {children}
      </main>
    </LumiFrame>
  );
}

export function SupportPending({ wide = false }: { wide?: boolean }) {
  return (
    <LumiFrame account>
      <main
        aria-label={wide ? 'Support inbox' : 'Lumi support'}
        aria-busy="true"
        className={`mx-auto w-full flex-1 px-5 py-12 sm:px-6 sm:py-16 ${wide ? 'max-w-5xl' : 'max-w-2xl'}`}
      >
        <Skeleton className="h-12 w-52" />
        <Skeleton className="mt-3 h-5 w-64 max-w-full" />
        <Skeleton className="mt-8 h-72 w-full rounded-lumi-panel" />
      </main>
    </LumiFrame>
  );
}

const date = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeZone: 'America/New_York',
});

export function SupportStatus({ thread }: { thread: SupportThread }) {
  return (
    <span
      className={`text-sm ${!thread.archivedAt && thread.replies.length ? 'text-lumi-blue' : 'text-muted-foreground'}`}
    >
      {thread.archivedAt
        ? 'Closed'
        : thread.replies.length
          ? 'Replied'
          : 'Awaiting reply'}
    </span>
  );
}

export function SupportConversation({
  thread,
  owner = false,
}: {
  thread: SupportThread;
  owner?: boolean;
}) {
  return (
    <div className="divide-y">
      <SupportMessage
        author={owner ? thread.customer || 'Customer' : 'You'}
        message={thread.message}
        sentAt={thread.createdAt}
      />
      {thread.replies.map((reply) => (
        <SupportMessage
          key={reply.id}
          author="Lumi support"
          message={reply.message}
          sentAt={reply.createdAt}
          reply
        />
      ))}
    </div>
  );
}

function SupportMessage({
  author,
  message,
  sentAt,
  reply = false,
}: {
  author: string;
  message: string;
  sentAt: Date;
  reply?: boolean;
}) {
  return (
    <div className="px-5 py-5 sm:px-7">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p
          className={`text-sm font-medium wrap-anywhere ${reply ? 'text-lumi-blue' : ''}`}
        >
          {author}
        </p>
        <time
          className="text-xs text-muted-foreground"
          dateTime={sentAt.toISOString()}
        >
          {date.format(sentAt)}
        </time>
      </div>
      <p className="mt-2 leading-relaxed wrap-anywhere whitespace-pre-wrap">
        {message}
      </p>
    </div>
  );
}

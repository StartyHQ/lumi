import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { useState } from 'react';

import {
  SupportConversation,
  SupportPage,
  SupportPending,
  SupportStatus,
} from '@/components/lumi-support';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { supportReplyInput } from '@/lib/lumi-support';
import {
  mySupportQuery,
  sendSupportReply,
  setSupportArchived,
  supportInboxQuery,
  type SupportThread,
} from '@/lib/lumi-support.functions';
import { errorMessage } from '@/lib/public-error';

export const Route = createFileRoute('/support-inbox')({
  beforeLoad: ({ context, location }) => {
    if (!context.viewer)
      throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  loader: ({ context }) =>
    context.viewer?.isOwner
      ? context.queryClient.fetchQuery({ ...supportInboxQuery, staleTime: 0 })
      : null,
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({
    meta: [
      { title: 'Support inbox | Lumi' },
      {
        name: 'description',
        content:
          'Read customer questions about Lumi trials, lifetime licenses and activation keys, and reply privately from the owner inbox.',
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  pendingComponent: () => <SupportPending wide />,
  component: SupportInbox,
});

function SupportInbox() {
  const { viewer } = Route.useRouteContext();
  if (!viewer?.isOwner) {
    return (
      <SupportPage
        title="Support inbox"
        description="This page is for Lumi’s owner."
      >
        <Link
          to="/"
          className="mt-5 inline-flex min-h-11 items-center text-lumi-blue underline underline-offset-4"
        >
          Back to Lumi
        </Link>
      </SupportPage>
    );
  }
  return <InboxContent />;
}

function InboxContent() {
  const { data: threads } = useSuspenseQuery(supportInboxQuery);
  const [selectedId, select] = useState('');
  const [filter, setFilter] = useState<'all' | 'awaiting' | 'closed'>('all');
  const visible = threads.filter((thread) => {
    if (filter === 'awaiting')
      return !thread.archivedAt && !thread.replies.length;
    if (filter === 'closed') return Boolean(thread.archivedAt);
    return true;
  });
  const selected =
    visible.find((thread) => thread.id === selectedId) ?? visible[0];

  return (
    <SupportPage
      title="Support inbox"
      description="Read and reply to Lumi’s license questions."
      wide
    >
      <div
        role="group"
        aria-label="Filter requests"
        className="mt-7 flex flex-wrap items-center gap-2"
      >
        {(
          [
            ['all', 'All'],
            ['awaiting', 'Awaiting reply'],
            ['closed', 'Closed'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            variant={filter === value ? 'secondary' : 'ghost'}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {selected ? (
        <div className="mt-4 grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <ul
            aria-label="Support requests"
            className="max-h-56 divide-y overflow-auto rounded-lumi-panel border bg-card md:max-h-[34rem]"
          >
            {visible.map((thread) => (
              <li key={thread.id}>
                <button
                  type="button"
                  onClick={() => select(thread.id)}
                  aria-pressed={thread.id === selected.id}
                  className="block w-full px-5 py-3 text-left hover:bg-secondary focus-visible:outline-offset-[-3px] aria-pressed:bg-secondary"
                >
                  <span className="block truncate text-sm font-semibold">
                    {thread.subject}
                  </span>
                  <span className="mt-1 block truncate text-sm text-muted-foreground">
                    {thread.customer || 'Customer'}
                  </span>
                  <SupportStatus thread={thread} />
                </button>
              </li>
            ))}
          </ul>
          <RequestDetail key={selected.id} thread={selected} />
        </div>
      ) : (
        <Empty className="mt-4 min-h-56 rounded-lumi-panel border bg-card">
          <EmptyTitle>
            {filter === 'closed'
              ? 'No closed requests'
              : filter === 'awaiting'
                ? 'Nothing awaiting a reply'
                : 'No support requests yet'}
          </EmptyTitle>
          {filter === 'all' && (
            <EmptyDescription>
              Questions sent from Lumi’s support form will appear here.
            </EmptyDescription>
          )}
        </Empty>
      )}
    </SupportPage>
  );
}

function RequestDetail({ thread }: { thread: SupportThread }) {
  const client = useQueryClient();
  const [message, setMessage] = useState('');
  const [validation, setValidation] = useState('');
  const reply = useMutation({
    mutationFn: (data: { requestId: string; message: string }) =>
      sendSupportReply({ data }),
    onSuccess: (saved) => {
      setMessage('');
      client.setQueryData(supportInboxQuery.queryKey, (old) =>
        old?.map((item) =>
          item.id === thread.id
            ? { ...item, replies: [...item.replies, saved] }
            : item
        )
      );
      void client.invalidateQueries({ queryKey: mySupportQuery.queryKey });
      toast.add({ title: 'Reply sent', type: 'success' });
    },
  });
  const archive = useMutation({
    mutationFn: () =>
      setSupportArchived({
        data: { requestId: thread.id, archived: !thread.archivedAt },
      }),
    onSuccess: (saved) => {
      client.setQueryData(supportInboxQuery.queryKey, (old) =>
        old?.map((item) =>
          item.id === saved.id
            ? { ...item, archivedAt: saved.archivedAt }
            : item
        )
      );
      void client.invalidateQueries({ queryKey: mySupportQuery.queryKey });
      toast.add({
        title: saved.archivedAt ? 'Request closed' : 'Request reopened',
        type: 'success',
      });
    },
    onError: (error) =>
      toast.add({ title: errorMessage(error), type: 'error' }),
  });
  const problem = validation || (reply.error && errorMessage(reply.error));
  return (
    <article
      aria-labelledby="request-subject"
      className="min-w-0 divide-y overflow-hidden rounded-lumi-panel border bg-card"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 py-5 sm:px-7">
        <div className="min-w-0">
          <h2
            id="request-subject"
            className="font-heading text-xl font-semibold wrap-anywhere"
          >
            {thread.subject}
          </h2>
          {thread.customerEmail && (
            <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">
              {thread.customerEmail}
            </p>
          )}
          <SupportStatus thread={thread} />
        </div>
        <Button
          variant="outline"
          loading={archive.isPending}
          disabled={reply.isPending}
          onClick={() => archive.mutate()}
        >
          {thread.archivedAt ? 'Reopen request' : 'Close request'}
        </Button>
      </header>
      <SupportConversation thread={thread} owner />
      {!thread.archivedAt && (
        <form
          className="space-y-4 px-5 py-5 sm:px-7"
          onSubmit={(event) => {
            event.preventDefault();
            if (reply.isPending || archive.isPending) return;
            reply.reset();
            const result = supportReplyInput.safeParse({
              requestId: thread.id,
              message,
            });
            setValidation(
              result.success
                ? ''
                : (result.error.issues[0]?.message ?? 'Check your reply.')
            );
            if (result.success) reply.mutate(result.data);
          }}
        >
          <Field>
            <FieldLabel htmlFor="support-reply">Reply to customer</FieldLabel>
            <Textarea
              id="support-reply"
              className="min-h-24"
              value={message}
              maxLength={4000}
              required
              onChange={(event) => setMessage(event.target.value)}
            />
          </Field>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            loading={reply.isPending}
            disabled={archive.isPending}
          >
            Send reply
          </Button>
        </form>
      )}
    </article>
  );
}

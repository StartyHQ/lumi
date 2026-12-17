// Each person's own: the support form and history use only the signed-in customer's account.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useState } from 'react';

import {
  SupportConversation,
  SupportPage,
  SupportPending,
  SupportStatus,
} from '@/components/lumi-support';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { supportRequestInput } from '@/lib/lumi-support';
import {
  mySupportQuery,
  sendSupportRequest,
} from '@/lib/lumi-support.functions';
import { errorMessage } from '@/lib/public-error';

export const Route = createFileRoute('/support')({
  beforeLoad: ({ context, location }) => {
    if (!context.viewer)
      throw redirect({ to: '/sign-in', search: { next: location.href } });
  },
  loader: ({ context }) =>
    context.queryClient.fetchQuery({ ...mySupportQuery, staleTime: 0 }),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({
    meta: [
      { title: 'License support | Lumi' },
      {
        name: 'description',
        content:
          'Ask Lumi support about your Windows trial, lifetime license or activation key, and read replies in your signed-in account.',
      },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  pendingComponent: SupportPending,
  component: CustomerSupport,
});

function CustomerSupport() {
  const { data: threads } = useSuspenseQuery(mySupportQuery);
  const client = useQueryClient();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [validation, setValidation] = useState('');
  const send = useMutation({
    mutationFn: (data: { subject: string; message: string }) =>
      sendSupportRequest({ data }),
    onSuccess: async () => {
      setSubject('');
      setMessage('');
      toast.add({
        title: 'Question sent',
        description: 'Check My requests here for replies.',
        type: 'success',
      });
      await client.invalidateQueries({ queryKey: mySupportQuery.queryKey });
    },
  });
  const problem = validation || (send.error && errorMessage(send.error));

  return (
    <SupportPage
      title="License support"
      description="Ask about your trial, lifetime license, or activation key."
    >
      <form
        aria-label="Ask a question"
        className="mt-8 space-y-5 rounded-lumi-panel border bg-card p-5 sm:p-7"
        onSubmit={(event) => {
          event.preventDefault();
          if (send.isPending) return;
          send.reset();
          const result = supportRequestInput.safeParse({ subject, message });
          setValidation(
            result.success
              ? ''
              : (result.error.issues[0]?.message ?? 'Check your question.')
          );
          if (result.success) send.mutate(result.data);
        }}
      >
        <Field>
          <FieldLabel htmlFor="support-subject">Subject</FieldLabel>
          <Input
            id="support-subject"
            value={subject}
            maxLength={120}
            required
            onChange={(event) => setSubject(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="support-message">Your question</FieldLabel>
          <Textarea
            id="support-message"
            aria-describedby="support-message-hint"
            className="min-h-28"
            value={message}
            maxLength={4000}
            required
            onChange={(event) => setMessage(event.target.value)}
          />
          <FieldDescription id="support-message-hint">
            Describe what happened without sharing your full key, password, or
            card details.
          </FieldDescription>
        </Field>
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
        <Button type="submit" size="lg" loading={send.isPending}>
          Send question
        </Button>
      </form>
      <section className="mt-10" aria-labelledby="my-requests">
        <h2 id="my-requests" className="font-heading text-2xl font-semibold">
          My requests
        </h2>
        {threads.length ? (
          <div className="mt-4 divide-y overflow-hidden rounded-lumi-panel border bg-card">
            {threads.map((thread) => (
              <details key={thread.id}>
                <summary className="cursor-pointer px-5 py-4 wrap-anywhere focus-visible:outline-offset-[-3px] sm:px-7">
                  <span className="font-medium">{thread.subject}</span>{' '}
                  <span className="ml-2">
                    <SupportStatus thread={thread} />
                  </span>
                </summary>
                <div className="border-t">
                  <SupportConversation thread={thread} />
                </div>
              </details>
            ))}
          </div>
        ) : (
          <Empty className="mt-4 border">
            <EmptyTitle>No requests yet</EmptyTitle>
            <EmptyDescription>
              Your questions and Lumi’s replies will appear here.
            </EmptyDescription>
          </Empty>
        )}
      </section>
    </SupportPage>
  );
}

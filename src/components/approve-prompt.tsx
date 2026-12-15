import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';

// What the agent asks to do (the server's ApprovalRequest, as the page's server function returns it).
export type ApprovalView = {
  runId: string;
  actions: {
    id: string;
    tool: string;
    args: Record<string, unknown>;
    external?: boolean; // the app's own call: the app answers it, the person sees only a change's card
    card?: { title: string; sentence: string; confirm: string | null }; // confirm null: it can't be approved
  }[];
};

// Shown where an AI agent stopped to ask before acting ("Send this email?", and in <AgentChat> the app's own changes:
// "Add this meal?"): one card per action, each with what it will do and its own buttons. Once every card is answered,
// `onAnswer` gets them together (<AgentChat>'s route, or a page's server function that uses answerAgentApproval).
export function ApprovePrompt({
  request,
  onAnswer,
  busy = false,
}: {
  request: ApprovalView;
  onAnswer: (approve: Record<string, boolean>) => void;
  busy?: boolean;
}) {
  const [given, setGiven] = useState<{
    runId: string;
    answers: Record<string, boolean>;
  }>({ runId: request.runId, answers: {} });
  const answers = given.runId === request.runId ? given.answers : {};
  const asked = request.actions.filter((a) => !a.external || a.card);
  const answer = (id: string, yes: boolean) => {
    const next = { ...answers, [id]: yes };
    setGiven({ runId: request.runId, answers: next });
    if (asked.every((a) => a.id in next)) onAnswer(next);
  };
  return (
    <ItemGroup>
      {asked.map((a) => {
        const confirm = a.card ? a.card.confirm : 'Approve';
        const chosen = answers[a.id];
        return (
          <Item key={a.id} variant="outline">
            <ItemContent>
              <ItemTitle>
                {a.card ? a.card.title : actionName(a.tool)}
              </ItemTitle>
              <ItemDescription className="line-clamp-none whitespace-pre-wrap">
                {a.card ? a.card.sentence : details(a.args)}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              {chosen === undefined ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => answer(a.id, false)}
                  >
                    Not now
                  </Button>
                  {confirm ? (
                    <Button
                      size="sm"
                      loading={busy}
                      onClick={() => answer(a.id, true)}
                    >
                      {confirm}
                    </Button>
                  ) : null}
                </>
              ) : (
                <span className="text-[13px] text-muted-foreground">
                  {chosen ? confirm : 'Not now'}
                </span>
              )}
            </ItemActions>
          </Item>
        );
      })}
    </ItemGroup>
  );
}

// GMAIL_SEND_EMAIL -> "Gmail: send email"
function actionName(tool: string) {
  const [kit = '', ...rest] = tool.toLowerCase().split('_');
  const name = kit.charAt(0).toUpperCase() + kit.slice(1);
  return rest.length ? `${name}: ${rest.join(' ')}` : name;
}

// The arguments a person can judge by (who, what), each on its own line, long text cut.
function details(args: Record<string, unknown>) {
  return Object.entries(args)
    .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
    .slice(0, 5)
    .map(([k, v]) => {
      const text = String(v);
      return `${k.replaceAll('_', ' ')}: ${text.length > 300 ? `${text.slice(0, 300)}…` : text}`;
    })
    .join('\n');
}

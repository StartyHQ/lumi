import { useRouteContext } from '@tanstack/react-router';
import { useId, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { choice, choose, onChoice } from '@/lib/analytics';
import { counted } from '@/lib/privacy';

// Asks first where the law needs a yes (never in the preview). Both answers look the same on purpose.
export function PrivacyBanner({ cookiesHref }: { cookiesHref?: string }) {
  const { privacy } = useRouteContext({ from: '__root__' });
  // Hidden while the page is made on the server: only the browser knows the answer.
  const answered = useSyncExternalStore(
    onChoice,
    () => choice() !== null,
    () => true
  );
  if (!privacy.counts || !privacy.askFirst || answered) return null;

  return (
    <section
      aria-label="Privacy choices"
      className="fixed inset-x-3 bottom-3 z-50 rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:max-w-sm"
    >
      <p>
        May we count your visits? It shows which pages help. Your answer is kept
        in this browser, and you can change it under Privacy choices.
        {cookiesHref && (
          <>
            {' '}
            <a href={cookiesHref} className="underline underline-offset-4">
              Cookies
            </a>
          </>
        )}
      </p>
      <div className="mt-3 flex gap-2">
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => choose('no')}
        >
          No thanks
        </Button>
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => choose('yes')}
        >
          Allow
        </Button>
      </div>
    </section>
  );
}

// The footer's "Privacy choices": turns counting on or off at any time.
export function PrivacyChoices({ className }: { className?: string }) {
  const { privacy } = useRouteContext({ from: '__root__' });
  const id = useId();
  const [open, setOpen] = useState(false);
  const on = useSyncExternalStore(
    onChoice,
    () => counted(choice(), privacy.askFirst),
    () => false
  );
  if (!privacy.counts) return null;

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        Privacy choices
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Privacy choices</DialogTitle>
            <DialogDescription>
              Counting visits shows which pages help. Turned off, this
              browser&apos;s visits aren&apos;t counted.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor={id}>Count my visits</label>
            <Switch
              id={id}
              checked={on}
              onCheckedChange={(checked) => choose(checked ? 'yes' : 'no')}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

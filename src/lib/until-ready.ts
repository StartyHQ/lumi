// Runs as an inline <script> before the app's code loads, so it must stay self-contained.
function holdUntilReady() {
  const CONTROLS =
    'button, [role="button"], input[type="submit"], input[type="button"]';
  // A repeat of the pressed tap within AGAIN_MS is that tap; one held past STALE_MS is dropped.
  const AGAIN_MS = 1000;
  const STALE_MS = 10000;
  const root = document.documentElement;
  const ready = () => root.dataset.hydrated === 'true';
  const tapped = (event: Event) => {
    const target = event.target as Element;
    return event.type === 'submit' ? target : target.closest(CONTROLS);
  };
  // A form's send button and the form's own submit are the same action.
  const action = (target: Element) =>
    (target as HTMLButtonElement).type === 'submit'
      ? ((target as HTMLButtonElement).form ?? target)
      : target;
  let held: Event | null = null;
  let pressed: Element | null = null;
  let pressedAt = 0;
  const press = (event: Event) => {
    const target = tapped(event);
    if (
      !target?.isConnected ||
      target.matches(':disabled, [aria-disabled="true"]')
    )
      return;
    if (target instanceof HTMLFormElement) {
      const submitter = (event as SubmitEvent)
        .submitter as HTMLButtonElement | null;
      target.requestSubmit(submitter?.form === target ? submitter : undefined);
    } else
      target.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
    pressed = action(target);
    pressedAt = performance.now();
  };
  const hold = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    const target = tapped(event);
    if (!target) return;
    if (!ready()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.isTrusted) held = event;
    } else if (
      event.isTrusted &&
      action(target) === pressed &&
      performance.now() - pressedAt < AGAIN_MS
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  document.addEventListener('click', hold, true);
  document.addEventListener('submit', hold, true);
  new MutationObserver((_, watch) => {
    if (!ready()) return;
    watch.disconnect();
    if (held && performance.now() - held.timeStamp < STALE_MS) press(held);
    held = null;
  }).observe(root, { attributeFilter: ['data-hydrated'] });
  // The preview link presses early taps for apps whose hold only drops them; this tells it not to.
  Object.assign(window, { startyKeepsTaps: true });
}

export const HOLD_UNTIL_READY_SCRIPT = `(${holdUntilReady.toString()})()`;

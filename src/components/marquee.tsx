import type { ComponentProps, CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { cn } from 'cn';

type MarqueeProps = ComponentProps<'div'> & {
  /** Seconds for one full pass; longer is calmer. */
  duration?: number;
  /** Slide left to right. */
  reverse?: boolean;
};

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';

// Enough copies that the row never gaps; copies after the first are hidden from readers and keyboards.
function Marquee({
  duration = 40,
  reverse = false,
  className,
  style,
  children,
  ...props
}: MarqueeProps) {
  const row = useRef<HTMLDivElement>(null);
  const [copies, setCopies] = useState(2);

  useEffect(() => {
    const box = row.current;
    const first = box?.firstElementChild;
    if (!box || !(first instanceof HTMLElement)) return;
    const measure = () => {
      const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
      const step = first.offsetWidth + gap;
      if (step > 0)
        setCopies(Math.max(2, Math.ceil(box.clientWidth / step) + 1));
    };
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    watch.observe(first);
    return () => watch.disconnect();
  }, []);

  // Copies stay clickable under the pointer, but keyboards reach each link once, in the first copy.
  useEffect(() => {
    const copiesAfterFirst = [...(row.current?.children ?? [])].slice(1);
    for (const copy of copiesAfterFirst)
      for (const item of copy.querySelectorAll<HTMLElement>(FOCUSABLE))
        item.tabIndex = -1;
  }, [copies, children]);

  return (
    <div
      ref={row}
      data-slot="marquee"
      className={cn(
        'flex gap-(--marquee-gap) overflow-hidden [--marquee-gap:--spacing(8)] focus-within:[--marquee-state:paused] hover:[--marquee-state:paused] motion-reduce:overflow-x-auto',
        className
      )}
      style={
        {
          '--marquee-duration': `${duration}s`,
          '--marquee-direction': reverse ? 'reverse' : 'normal',
          ...style,
        } as CSSProperties
      }
      {...props}
    >
      {Array.from({ length: copies }, (_, index) => (
        <div
          key={index}
          aria-hidden={index > 0 || undefined}
          className={cn(
            'flex shrink-0 items-center gap-(--marquee-gap) motion-safe:animate-marquee',
            index > 0 && 'motion-reduce:hidden'
          )}
        >
          {children}
        </div>
      ))}
    </div>
  );
}

export { Marquee };

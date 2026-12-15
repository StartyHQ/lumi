import type { ComponentProps } from 'react';
import { cn } from 'cn';

type RevealProps = ComponentProps<'div'> & {
  /** Milliseconds to wait, to stagger several reveals in one opening. */
  delay?: number;
  /** Arrive when scrolled into view instead of when the page opens. */
  inView?: boolean;
};

// Brings a section in: as its page opens, or as it scrolls into view. Pure CSS, so it starts before
// hydration and always ends fully visible; people who ask for reduced motion see it in place.
// Its speed, distance and easing are tokens in src/styles.css.
function Reveal({
  delay = 0,
  inView = false,
  className,
  style,
  ...props
}: RevealProps) {
  return (
    <div
      data-slot="reveal"
      className={cn(
        inView ? 'motion-safe:reveal-in-view' : 'motion-safe:animate-reveal',
        className
      )}
      style={delay ? { animationDelay: `${delay}ms`, ...style } : style}
      {...props}
    />
  );
}

export { Reveal };

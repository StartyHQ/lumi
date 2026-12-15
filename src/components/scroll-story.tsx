import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { Children, isValidElement, useEffect, useRef, useState } from 'react';
import { cn } from 'cn';

type ScrollStepProps = ComponentProps<'div'> & {
  /** What the pinned side shows while this step is the current one. */
  media: ReactNode;
};

/** One step of a ScrollStory: its words as children, its picture as `media`. */
const ScrollStep: (props: ScrollStepProps) => null = () => null;

type ScrollStoryProps = Omit<ComponentProps<'div'>, 'children'> & {
  children: ReactNode;
  /** Which side the pinned picture sits on, on wide screens. */
  mediaSide?: 'left' | 'right';
};

function ScrollStory({
  children,
  mediaSide = 'right',
  className,
  ...props
}: ScrollStoryProps) {
  const steps = Children.toArray(children).filter(
    (child): child is ReactElement<ScrollStepProps> =>
      isValidElement(child) && child.type === ScrollStep
  );
  if (import.meta.env.DEV && steps.length !== Children.count(children))
    console.error(
      'ScrollStory shows only <ScrollStep> children placed straight inside it (a .map is fine): no fragments, wrappers or headings.'
    );
  const [active, setActive] = useState(0);
  const items = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    // The current step is the one crossing the middle of the screen.
    const watch = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting)
            setActive(items.current.indexOf(entry.target as HTMLLIElement));
        }
      },
      { rootMargin: '-50% 0px -50% 0px' }
    );
    for (const item of items.current) if (item) watch.observe(item);
    return () => watch.disconnect();
  }, [steps.length]);

  return (
    <div
      data-slot="scroll-story"
      className={cn('grid gap-12 md:grid-cols-2 md:gap-16', className)}
      {...props}
    >
      <ol
        className={cn(
          'flex flex-col gap-12 md:gap-0',
          mediaSide === 'left' && 'md:order-2'
        )}
      >
        {steps.map((step, index) => {
          const {
            media,
            className: stepClassName,
            children: words,
            ...stepProps
          } = step.props;
          return (
            <li
              key={step.key ?? index}
              ref={(item) => {
                items.current[index] = item;
              }}
              data-slot="scroll-step"
              data-active={index === active || undefined}
              className="flex flex-col justify-center gap-6 md:min-h-[70svh] md:border-l-2 md:border-border md:pl-8 md:motion-safe:transition-colors md:motion-safe:duration-500 md:data-active:border-foreground"
            >
              <div className="md:hidden">{media}</div>
              <div
                className={cn(
                  'md:motion-safe:transition-opacity md:motion-safe:duration-500',
                  index !== active && 'md:opacity-40',
                  stepClassName
                )}
                {...stepProps}
              >
                {words}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="relative hidden md:block">
        <div className="sticky top-[15svh] h-[70svh]">
          {steps.map((step, index) => (
            <div
              key={step.key ?? index}
              aria-hidden={index !== active || undefined}
              className={cn(
                'absolute inset-0 motion-safe:transition-[opacity,display] motion-safe:transition-discrete motion-safe:duration-500',
                index === active
                  ? 'block opacity-100 starting:opacity-0'
                  : 'hidden opacity-0'
              )}
            >
              {step.props.media}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export { ScrollStory, ScrollStep };

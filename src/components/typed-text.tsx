import { useTypedText } from '@/hooks/use-typed-text';

// Readers hear the first text once; every text holds its room in one cell, so the page never jumps.
function TypedText({
  texts,
  className,
}: {
  texts: string[];
  className?: string;
}) {
  const shown = useTypedText(texts);
  return (
    <span data-slot="typed-text" className={className}>
      <span className="sr-only">{texts[0]}</span>
      <span aria-hidden className="inline-grid text-start align-bottom">
        {texts.map((text) => (
          <span
            key={text}
            className="invisible [grid-area:1/1] after:ml-0.5 after:inline-block after:h-[0.9em] after:w-[0.08em] after:translate-y-[0.1em] after:bg-current"
          >
            {text}
          </span>
        ))}
        <span className="[grid-area:1/1] after:ml-0.5 after:inline-block after:h-[0.9em] after:w-[0.08em] after:translate-y-[0.1em] after:bg-current motion-safe:after:animate-caret">
          {shown}
        </span>
      </span>
    </span>
  );
}

export { TypedText };

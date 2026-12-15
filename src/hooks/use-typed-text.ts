import { useEffect, useState } from 'react';

import { useReducedMotion } from '@/hooks/use-reduced-motion';

const TYPE_MS = 45;
const ERASE_MS = 20;
const HOLD_MS = 2000;

type Typing = {
  index: number;
  length: number;
  phase: 'hold' | 'erase' | 'type';
};

function next(
  { index, length, phase }: Typing,
  size: number,
  count: number
): Typing {
  if (phase === 'hold') return { index, length, phase: 'erase' };
  if (phase === 'erase')
    return length > 0
      ? { index, length: length - 1, phase }
      : { index: (index + 1) % count, length: 0, phase: 'type' };
  return length + 1 >= size
    ? { index, length: size, phase: 'hold' }
    : { index, length: length + 1, phase };
}

/** Holds each text, erases it and types the next. The server and reduced motion show the first, whole. */
export function useTypedText(texts: string[], { paused = false } = {}) {
  const reduced = useReducedMotion();
  const [typing, setTyping] = useState<Typing>({
    index: 0,
    length: texts[0]?.length ?? 0,
    phase: 'hold',
  });
  const text = texts[typing.index % Math.max(texts.length, 1)] ?? '';
  const still = paused || reduced || texts.length === 0;

  useEffect(() => {
    if (still) return;
    const wait = { hold: HOLD_MS, erase: ERASE_MS, type: TYPE_MS }[
      typing.phase
    ];
    const timer = window.setTimeout(
      () => setTyping((now) => next(now, text.length, texts.length)),
      wait
    );
    return () => window.clearTimeout(timer);
  }, [still, typing, text.length, texts.length]);

  return still ? (texts[0] ?? '') : text.slice(0, typing.length);
}

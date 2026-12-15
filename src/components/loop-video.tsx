import type { ComponentProps } from 'react';
import { useEffect, useRef } from 'react';
import { cn } from 'cn';

import { useReducedMotion } from '@/hooks/use-reduced-motion';

type LoopVideoProps = Omit<
  ComponentProps<'video'>,
  'autoPlay' | 'muted' | 'loop' | 'playsInline' | 'poster' | 'children' | 'ref'
> & {
  /** The still shown before it plays, for reduced motion, and while off screen. */
  poster: string;
  /** 'view' plays while it is on screen; 'hover' plays under the pointer. */
  play?: 'view' | 'hover';
  /** Other encodings of the same clip, best first: [{ src: '/clip.webm', type: 'video/webm' }]. */
  sources?: { src: string; type: string }[];
};

// React leaves `muted` off the server's HTML, and browsers only play a video by itself while it is muted.
function playMuted(video: HTMLVideoElement) {
  video.muted = true;
  void video.play().catch(() => {});
}

function LoopVideo({
  poster,
  play = 'view',
  sources,
  src,
  className,
  onPointerEnter,
  onPointerLeave,
  ...props
}: LoopVideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const media = sources ? sources.map((source) => source.src).join('|') : src;

  useEffect(() => {
    const video = ref.current;
    if (!video || play !== 'view' || reduced) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) playMuted(video);
        else video.pause();
      },
      { threshold: 0.25 }
    );
    seen.observe(video);
    return () => {
      seen.disconnect();
      video.pause();
    };
  }, [play, reduced, media]);

  const start = () => {
    if (play === 'hover' && !reduced && ref.current) playMuted(ref.current);
  };
  const stop = () => {
    if (play === 'hover') ref.current?.pause();
  };

  return (
    <video
      {...props}
      key={media}
      ref={ref}
      data-slot="loop-video"
      muted
      loop
      playsInline
      poster={poster}
      preload={play === 'hover' ? 'none' : 'metadata'}
      src={sources ? undefined : src}
      className={cn('block object-cover', className)}
      onPointerEnter={(event) => {
        start();
        onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        stop();
        onPointerLeave?.(event);
      }}
    >
      {sources?.map((source) => (
        <source key={source.src} src={source.src} type={source.type} />
      ))}
      {sources && src ? <source src={src} /> : null}
    </video>
  );
}

export { LoopVideo };

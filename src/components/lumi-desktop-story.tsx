import {
  Bell,
  CalendarDays,
  CloudSun,
  Focus,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';

const chapters = ['Dashboard', 'AI Usage', 'Focus', 'Notifications'] as const;
const stepLength = 0.74;
const dashboardStart = 0.6;
const scrollQuery =
  '(prefers-reduced-motion: no-preference) and (min-height: 570px)';

function subscribeToScrollPreference(onChange: () => void) {
  const media = window.matchMedia(scrollQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

const tracks = [
  {
    title: 'The Entertainer',
    art: '/images/lumi-entertainer.webp',
    seconds: 193,
  },
  {
    title: 'Maple Leaf Rag',
    art: '/images/lumi-maple-leaf.webp',
    seconds: 172,
  },
  {
    title: 'The Easy Winners',
    art: '/images/lumi-easy-winners.webp',
    seconds: 206,
  },
] as const;

function timestamp(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function SilentPlayer({ active }: { active: boolean }) {
  const [index, setIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const track = tracks[index] ?? tracks[0];
  const running = playing && elapsed < track.seconds;

  useEffect(() => {
    if (!playing || !active || elapsed >= track.seconds) return;
    const timer = window.setTimeout(() => {
      setElapsed(elapsed + 1);
      if (elapsed + 1 === track.seconds) setPlaying(false);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [active, elapsed, playing, track.seconds]);

  function move(direction: number) {
    setIndex((index + direction + tracks.length) % tracks.length);
    setElapsed(0);
  }

  return (
    <div className="lumi-player">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2">
        <img
          key={track.art}
          src={track.art}
          width={256}
          height={256}
          alt={`Original sheet-music cover for ${track.title}`}
          className="lumi-record row-span-2 size-16 rounded-full object-cover sm:size-20"
          data-spinning={running && active}
        />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Silent music demo</p>
          <p className="truncate font-semibold">{track.title}</p>
          <p className="text-xs text-muted-foreground">Scott Joplin</p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous track"
            onClick={() => move(-1)}
          >
            <SkipBack fill="currentColor" />
          </Button>
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label={running ? 'Pause' : 'Play'}
            onClick={() => {
              if (elapsed >= track.seconds) setElapsed(0);
              setPlaying(!running);
            }}
          >
            {running ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next track"
            onClick={() => move(1)}
          >
            <SkipForward fill="currentColor" />
          </Button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-xs text-muted-foreground tabular-nums">
        <span>{timestamp(elapsed)}</span>
        <input
          type="range"
          aria-label="Playback position"
          aria-valuetext={`${timestamp(elapsed)} of ${timestamp(track.seconds)}`}
          className="lumi-seek min-w-0"
          min={0}
          max={track.seconds}
          value={elapsed}
          onChange={(event) => setElapsed(event.currentTarget.valueAsNumber)}
        />
        <span>{timestamp(track.seconds)}</span>
      </div>
    </div>
  );
}

function LocalClock() {
  const [now, setNow] = useState<Date>();
  useEffect(() => {
    const tick = () => setNow(new Date());
    const frame = window.requestAnimationFrame(tick);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, []);
  const clock = now?.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  const date = now?.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return (
    <div className="flex min-w-0 flex-col">
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <CalendarDays className="size-3.5" /> {date ?? 'Today'}
      </span>
      <span className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">
        {clock ?? 'Local time'}
      </span>
    </div>
  );
}

function Usage() {
  return (
    <div className="grid gap-4 sm:gap-5">
      {[
        {
          label: '5-hour window',
          left: '62% left',
          detail: '3h 06m of 5h remaining',
          used: 38,
        },
        {
          label: 'Weekly usage',
          left: '78% left',
          detail: '22% of the weekly limit used',
          used: 22,
        },
      ].map(({ label, left, detail, used }) => (
        <div key={label}>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{label}</span>
            <strong className="text-lumi-blue">{left}</strong>
          </div>
          <progress
            aria-label={`${label} used`}
            value={used}
            max={100}
            className="lumi-meter mt-2 block h-1.5 w-full"
          >
            {used}%
          </progress>
          <p className="mt-2 text-xs text-muted-foreground">{detail}</p>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Example usage, not connected to an account.
      </p>
    </div>
  );
}

export function LumiDesktopStory() {
  const track = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [chapter, setChapter] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [visible, setVisible] = useState(false);
  const reducedMotion = useReducedMotion();
  const scrollEnabled = useSyncExternalStore(
    subscribeToScrollPreference,
    () => window.matchMedia(scrollQuery).matches,
    () => false
  );

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting))
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = track.current;
    const pane = stage.current;
    if (!scrollEnabled || !el || !pane) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const height = pane.clientHeight || 1;
      const distance = -el.getBoundingClientRect().top / height;
      const grow = Math.max(0, Math.min(1, (distance + 0.12) / 0.67));
      const open = Math.max(0, Math.min(1, (distance - 0.28) / 0.32));
      const easedOpen = open * open * (3 - 2 * open);
      pane.style.setProperty('--desktop-inset', String(1 - grow));
      pane.style.setProperty('--island-open', String(easedOpen));
      setExpanded(open >= 0.85);
      setChapter(
        Math.min(
          chapters.length - 1,
          Math.max(0, Math.floor((distance - dashboardStart) / stepLength))
        )
      );
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      pane.style.removeProperty('--desktop-inset');
      pane.style.removeProperty('--island-open');
    };
  }, [scrollEnabled]);

  function openChapter(index: number) {
    const el = track.current;
    const pane = stage.current;
    setChapter(index);
    if (scrollEnabled && el && pane) {
      window.scrollTo({
        top:
          window.scrollY +
          el.getBoundingClientRect().top +
          (dashboardStart + index * stepLength + 0.08) * pane.clientHeight,
        behavior: 'instant',
      });
    }
  }

  const dockOpen = !scrollEnabled || expanded;
  const screen = (index: number) => ({
    className: 'col-start-1 row-start-1 min-w-0',
    inert: !dockOpen || chapter !== index,
    initial: false as const,
    animate: {
      opacity: chapter === index ? 1 : 0,
      y: reducedMotion || chapter === index ? 0 : 7,
    },
    transition: {
      duration: reducedMotion ? 0 : chapter === index ? 0.52 : 0.17,
      ease: [0.22, 0.8, 0.22, 1] as const,
      delay: reducedMotion || chapter !== index ? 0 : 0.09,
    },
  });

  return (
    <section aria-labelledby="desktop-title">
      <div className="mx-auto max-w-[1168px] px-5 pb-7 sm:px-6 sm:pb-10">
        <h2
          id="desktop-title"
          className="font-heading text-lumi-section leading-none font-semibold tracking-[-0.065em]"
        >
          Step onto the desktop
        </h2>
        <p className="mt-3 text-muted-foreground">
          Scroll to explore the island, or choose a screen below.
        </p>
      </div>
      <section
        ref={track}
        aria-label="Desktop showcase"
        className="lumi-desktop-track"
        data-scroll={scrollEnabled}
      >
        <div ref={stage} className="lumi-desktop-stage">
          <div className="lumi-wallpaper">
            <img
              src="/images/lumi-bloom.webp"
              width={1920}
              height={1200}
              loading="lazy"
              alt="Bloom, the default Windows 11 wallpaper, with folds of blue against a pale blue sky"
              className="size-full object-cover"
            />
          </div>
          <div className="lumi-dock">
            <div className="lumi-dock-shell">
              <div
                className="lumi-dock-id flex items-center justify-center gap-2"
                aria-hidden="true"
              >
                <span className="lumi-dock-eye" />
                <span className="lumi-dock-eye" />
              </div>
              <div className="lumi-dock-content grid px-4 pt-10 pb-4 sm:px-6 sm:pt-12 sm:pb-6">
                <motion.div {...screen(0)}>
                  <ScreenTitle index={0} />
                  <div className="mb-4 grid grid-cols-2 items-center gap-3 border-b pb-3 sm:mb-5 sm:pb-4">
                    <LocalClock />
                    <div className="flex items-center justify-end gap-2 text-right sm:gap-3">
                      <CloudSun
                        className="size-6 shrink-0 text-lumi-blue sm:size-8"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-lg font-semibold sm:text-xl">18°C</p>
                        <p className="text-xs text-muted-foreground">
                          Partly cloudy · sample
                        </p>
                      </div>
                    </div>
                  </div>
                  <SilentPlayer active={visible && chapter === 0 && dockOpen} />
                </motion.div>
                <motion.div {...screen(1)}>
                  <ScreenTitle index={1} />
                  <Usage />
                </motion.div>
                <motion.div {...screen(2)}>
                  <ScreenTitle index={2} />
                  <div className="grid justify-items-start gap-3">
                    <Focus
                      className="size-6 text-lumi-blue"
                      aria-hidden="true"
                    />
                    <p className="text-4xl font-semibold tracking-tight tabular-nums">
                      25:00
                    </p>
                    <p className="text-sm text-muted-foreground">
                      A focus session, right at the top of your screen.
                    </p>
                  </div>
                </motion.div>
                <motion.div {...screen(3)}>
                  <ScreenTitle index={3} />
                  <div className="grid gap-3">
                    <div className="flex items-center gap-3 border-b pb-3">
                      <Bell
                        className="size-5 shrink-0 text-lumi-blue"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-semibold">Time for a break</p>
                        <p className="text-sm text-muted-foreground">
                          Your focus session has ended.
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Example notification
                    </p>
                  </div>
                </motion.div>
              </div>
            </div>
          </div>
          <nav aria-label="Island screens" className="lumi-story-nav">
            <div className="grid grid-cols-2 items-center gap-1 sm:grid-cols-4">
              {chapters.map((label, index) => (
                <Button
                  key={label}
                  variant={chapter === index ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={chapter === index}
                  onClick={() => openChapter(index)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </nav>
        </div>
      </section>
      <p className="mx-auto max-w-[1168px] px-5 pt-4 text-xs text-muted-foreground sm:px-6">
        Windows 11 Bloom by Microsoft and Six N. Five. Player artwork: original
        Scott Joplin sheet-music covers.
      </p>
    </section>
  );
}

function ScreenTitle({ index }: { index: number }) {
  return (
    <h3 className="mb-3 text-base font-semibold sm:mb-4">{chapters[index]}</h3>
  );
}

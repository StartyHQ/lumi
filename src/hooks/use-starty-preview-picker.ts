import { useEffect } from 'react';

const SOURCE = 'data-tsd-source';

export function useStartyPreviewPicker() {
  useEffect(() => {
    if (!import.meta.env.DEV || window.parent === window) return;

    let host: string | null = null;
    let picking = false;
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      zIndex: '2147483647',
      pointerEvents: 'none',
      outline: '2px solid var(--primary)',
      background: 'color-mix(in oklab, var(--primary) 10%, transparent)',
      borderRadius: '2px',
    });

    const target = (event: Event) =>
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(`[${SOURCE}]`)
        : null;
    const hover = (event: PointerEvent) => {
      const found = target(event);
      if (!found) return box.remove();
      const { top, left, width, height } = found.getBoundingClientRect();
      Object.assign(box.style, {
        top: `${top}px`,
        left: `${left}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
      document.body.appendChild(box);
    };
    const block = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const pick = (event: MouseEvent) => {
      block(event);
      const found = target(event);
      if (!found || !host) return;
      window.parent.postMessage(
        {
          source: 'starty-preview',
          type: 'picked',
          path: location.pathname + location.search + location.hash,
          element: {
            source: found.getAttribute(SOURCE)?.replace(/^\//, ''),
            tag: found.tagName.toLowerCase(),
            text: found.innerText.trim().replace(/\s+/g, ' ').slice(0, 200),
          },
        },
        host
      );
      // Shift-click picks one more part.
      if (!event.shiftKey) stop();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') stop();
    };
    const listeners = [
      ['pointermove', hover],
      ['pointerdown', block],
      ['mousedown', block],
      ['click', pick],
      ['keydown', escape],
    ] as const;

    const start = () => {
      picking = true;
      for (const [name, listener] of listeners)
        window.addEventListener(name, listener as EventListener, true);
    };
    const stop = () => {
      if (!picking) return;
      picking = false;
      for (const [name, listener] of listeners)
        window.removeEventListener(name, listener as EventListener, true);
      box.remove();
      if (host)
        window.parent.postMessage(
          { source: 'starty-preview', type: 'pick', on: false },
          host
        );
    };
    const listen = (event: MessageEvent) => {
      const data = event.data as {
        source?: string;
        type?: string;
        on?: boolean;
      };
      if (
        event.source !== window.parent ||
        data?.source !== 'starty-host' ||
        data.type !== 'pick'
      )
        return;
      host = event.origin;
      stop();
      if (data.on) start();
    };

    window.addEventListener('message', listen);
    return () => {
      window.removeEventListener('message', listen);
      stop();
    };
  }, []);
}

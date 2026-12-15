import { useSyncExternalStore } from 'react';

const read = new Map<string, string[]>();
const DARK = '(prefers-color-scheme: dark)';

// The tokens change with light and dark mode (a class or attribute on <html>, or the system setting).
function subscribe(onChange: () => void) {
  const changed = () => {
    read.clear();
    onChange();
  };
  const root = new MutationObserver(changed);
  root.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style', 'data-theme'],
  });
  const system = window.matchMedia(DARK);
  system.addEventListener('change', changed);
  return () => {
    root.disconnect();
    system.removeEventListener('change', changed);
  };
}

function hex(key: string) {
  const known = read.get(key);
  if (known) return known;
  const pixel = document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  });
  const style = getComputedStyle(document.documentElement);
  const colors = key.split(',').map((token) => {
    if (!pixel) return '';
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = style.getPropertyValue(token).trim() || style.color;
    pixel.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = pixel.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  });
  read.set(key, colors);
  return colors;
}

/** The app's colour tokens (['--primary', '--accent']) as '#rrggbb', for code that can't read CSS: null on the server. */
export function useTokenColors(tokens: string[]) {
  const key = tokens.join(',');
  return useSyncExternalStore(
    subscribe,
    () => hex(key),
    () => null
  );
}

import { useEffect, useState } from 'react';
import { Streamdown, defaultRehypePlugins, type Components } from 'streamdown';

// An agent's answer or document as formatted text. While `streaming`, it shows at a steady pace, new words fading in.
export function Markdown({
  children,
  streaming = false,
  className,
}: {
  children: string;
  streaming?: boolean;
  className?: string;
}) {
  const [text, pacing] = useSteadyText(children, streaming);
  return (
    <Streamdown
      className={className}
      components={COMPONENTS}
      rehypePlugins={REHYPE}
      animated={ANIMATED}
      isAnimating={pacing}
    >
      {text}
    </Streamdown>
  );
}

type Plugin = (typeof defaultRehypePlugins)[string];

// Pictures only from the app's own paths (/logo.png): another site's could carry what the agent read in its address.
const ORIGIN = 'https://app.invalid'; // the same on the server and in the browser, or hydration differs

function ownPictures(plugin: Plugin): Plugin {
  const [harden, options] = plugin as [unknown, object];
  return [
    harden,
    {
      ...options,
      defaultOrigin: ORIGIN,
      allowedImagePrefixes: ['/'],
      imageBlockPolicy: 'text-only',
    },
  ] as Plugin;
}

// Streamdown's defaults without `raw`: HTML in the text shows as text, never as HTML.
const REHYPE = Object.entries(defaultRehypePlugins)
  .filter(([name]) => name !== 'raw')
  .map(([name, plugin]) => (name === 'harden' ? ownPictures(plugin) : plugin));

const ANIMATED = {
  animation: 'fadeIn',
  duration: 200,
  easing: 'ease-out',
  stagger: 0,
};

// assistant-ui's useSmooth pace: text not shown yet drains within DRAIN_MS, at most MAX_CHAR_MS per character.
const DRAIN_MS = 250;
const MAX_CHAR_MS = 5;

function useSteadyText(text: string, streaming: boolean) {
  const [shown, setShown] = useState(streaming ? '' : null);
  const kept = shown !== null && text.startsWith(shown);
  const behind = kept && shown.length < text.length;
  if (streaming ? !kept : shown !== null && !behind)
    setShown(streaming ? text : null);
  const pacing = shown !== null && (streaming || behind);
  useEffect(() => {
    if (!behind) return;
    const from = shown.length;
    const start = performance.now();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frame = requestAnimationFrame(() => {
      const left = text.length - from;
      const each = Math.min(MAX_CHAR_MS, DRAIN_MS / left);
      const add = still
        ? left
        : Math.max(1, Math.floor((performance.now() - start) / each));
      const end = tableHead(text, from + Math.min(left, add), streaming);
      if (end > from) setShown(text.slice(0, end));
    });
    return () => cancelAnimationFrame(frame);
  }, [text, shown, behind, streaming]);
  return [pacing ? shown : text, pacing] as const;
}

// A table's header and dash rows show as raw pipes until both are in, so they come in together.
function tableHead(text: string, end: number, streaming: boolean) {
  const line = lineStart(text, end);
  if (text[line] !== '|') return end;
  const above = line > 0 ? lineStart(text, line - 1) : -1;
  const head = above >= 0 && text[above] === '|' ? above : line;
  if (head > 0 && head !== line && text[lineStart(text, head - 1)] === '|')
    return end;
  const headEnd = text.indexOf('\n', head);
  const dashEnd = headEnd < 0 ? -1 : text.indexOf('\n', headEnd + 1);
  if (dashEnd >= 0) return Math.max(end, dashEnd);
  return streaming ? head : text.length;
}

const lineStart = (text: string, at: number) =>
  text.lastIndexOf('\n', at - 1) + 1;

// Streamdown's own look is not the app's: plain elements, styled by the page around them.
const PLAIN = Object.fromEntries(
  'h1 h2 h3 h4 h5 h6 ul ol li hr strong blockquote pre code img thead tbody tr th td sup sub'
    .split(' ')
    .map((tag) => [tag, tag])
) as Components;

const COMPONENTS = {
  ...PLAIN,
  inlineCode: ({ children }) => <code>{children}</code>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
} satisfies Components;

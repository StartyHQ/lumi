// The files an AI agent's tools made in a turn (a picture, a deck, a PDF), read from each tool's result: only
// their links, kind and a title, so the chat shows each as a card. Free of server-only imports: the relay
// (agent-stream.ts), a reopened chat's history and the page all use it.

export type FileKind =
  'image' | 'video' | 'audio' | 'pdf' | 'slides' | 'document' | 'sheet';

export type ChatFile = {
  url: string;
  kind: FileKind;
  title: string;
  pages?: string[]; // pictures of its slides or pages, the first is its cover
  pdf?: string; // a PDF copy of a deck, document or sheet, to read it in the page
};

const LIMIT = 12;
const PAGES = 200;
const DEPTH = 4;

const BY_TYPE: [RegExp, FileKind][] = [
  [/^image\//, 'image'],
  [/^video\//, 'video'],
  [/^audio\//, 'audio'],
  [/pdf/, 'pdf'],
  [/presentation|powerpoint/, 'slides'],
  [/spreadsheet|excel|csv/, 'sheet'],
  [/wordprocessing|msword|opendocument\.text|rtf/, 'document'],
];

const BY_EXTENSION: Record<string, FileKind> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  gif: 'image',
  avif: 'image',
  mp4: 'video',
  webm: 'video',
  mov: 'video',
  m4v: 'video',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  ogg: 'audio',
  aac: 'audio',
  flac: 'audio',
  pdf: 'pdf',
  pptx: 'slides',
  ppt: 'slides',
  docx: 'document',
  doc: 'document',
  odt: 'document',
  rtf: 'document',
  xlsx: 'sheet',
  xls: 'sheet',
  csv: 'sheet',
};

// A link without a file type counts only under a key that names what it is ('image_url', 'audio').
const BY_KEY: [RegExp, FileKind][] = [
  [/image|picture|photo|cover|poster|avatar|thumb/, 'image'],
  [/video|clip|movie/, 'video'],
  [/audio|voice|speech|music|sound|song/, 'audio'],
  [/pptx|slides|deck/, 'slides'],
  [/pdf/, 'pdf'],
  [/docx|document/, 'document'],
  [/xlsx|csv|sheet/, 'sheet'],
];

// Keys for a page on the web (a search result, a source), never a file a tool made.
const WEB = /^(link|links|href|source|sources|website|citation|citations)$/;

// Capabilities that look things up return other sites' links; connector tools ('GMAIL_FETCH_EMAILS') act in
// the person's accounts and never make files.
const LOOKUPS = new Set([
  'search',
  'find',
  'get',
  'list',
  'query',
  'fetch',
  'lookup',
  'browse',
  'scrape',
]);
const MAKERS = new Set([
  'make',
  'create',
  'generate',
  'draw',
  'render',
  'write',
  'build',
]);
const PLAIN = new Set([
  'file',
  'files',
  'builder',
  'maker',
  'generator',
  'renderer',
  'tool',
  'job',
]);
// A name that only says what kind of file it makes ('make_image', 'text_to_image'): titled by the kind instead.
const KINDS = new Set([
  'image',
  'picture',
  'video',
  'audio',
  'speech',
  'voice',
]);

const LABELS: Record<FileKind, string> = {
  image: 'Picture',
  video: 'Video',
  audio: 'Audio',
  pdf: 'PDF',
  slides: 'Slides',
  document: 'Document',
  sheet: 'Spreadsheet',
};

const FORMATS: Record<string, string> = {
  pptx: 'PowerPoint',
  ppt: 'PowerPoint',
  docx: 'Word',
  doc: 'Word',
  xlsx: 'Excel',
  xls: 'Excel',
  csv: 'CSV',
  pdf: 'PDF',
};

/** The file's format as people know it ('PowerPoint', 'Word'), else its kind. */
export function fileFormat(file: ChatFile): string {
  const extension = extensionOf(new URL(file.url));
  return FORMATS[extension] ?? LABELS[file.kind];
}

/** Saves a file under its title; a host that doesn't let the page read it opens it in a new tab instead. */
export async function saveFile(file: ChatFile) {
  const link = document.createElement('a');
  let blob: Blob;
  try {
    const response = await fetch(file.url);
    if (!response.ok) throw new Error(`Download failed: ${response.status}`);
    blob = await response.blob();
  } catch {
    link.href = file.url;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.click();
    return;
  }
  const href = URL.createObjectURL(blob);
  const extension = extensionOf(new URL(file.url));
  link.href = href;
  link.download = extension ? `${file.title}.${extension}` : file.title;
  link.click();
  // Revoked at once, Safari can cancel the download it just started.
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** A turn's files with `more` added after them, each link once (the first card for it stays). */
export function withFiles(
  files: ChatFile[] = [],
  more: ChatFile[]
): ChatFile[] {
  return [...files, ...more.filter((f) => !files.some((g) => g.url === f.url))];
}

// A picture listed with others ('files', 'thumbnails') or named as one ('preview_url') can be a slide or page.
type Found = { url: string; kind: FileKind; listed: boolean; named: boolean };

/** The files in one tool's result (`tool`: its name, which also gives the cards their title). */
export function filesOf(result: unknown, tool: string): ChatFile[] {
  if (/[A-Z]/.test(tool)) return [];
  const words = tool.split(/[^a-z\d]+/).filter(Boolean);
  if (words.some((w) => LOOKUPS.has(w))) return [];
  const parsed = parse(result);
  const found = new Map<string, Found>();
  walk(parsed, '', false, 0, found);
  const all = [...found.values()];
  const title = named(parsed) || titleOf(words);
  const main = all.find((f) =>
    ['slides', 'document', 'sheet'].includes(f.kind)
  );
  const pdf = all.find((f) => f.kind === 'pdf');
  const owner = main ?? pdf;
  const pictures = all.filter((f) => f.kind === 'image');
  const listed = pictures.filter((f) => f.listed);
  const pages = owner
    ? (listed.length ? listed : pictures.filter((f) => f.named)).map(
        (f) => f.url
      )
    : [];
  const files: ChatFile[] = [];
  for (const f of all) {
    if (owner && f.kind === 'image' && (f.listed || f.named)) continue;
    if (f === pdf && main) continue;
    const file: ChatFile = {
      url: f.url,
      kind: f.kind,
      title: title || LABELS[f.kind],
    };
    if (f === owner) {
      if (pages.length) file.pages = pages.slice(0, PAGES);
      if (main && pdf) file.pdf = pdf.url;
    }
    files.push(file);
  }
  return files.slice(0, LIMIT);
}

function parse(result: unknown): unknown {
  if (typeof result !== 'string') return result;
  try {
    return JSON.parse(result) as unknown;
  } catch {
    return null;
  }
}

function walk(
  value: unknown,
  key: string,
  listed: boolean,
  depth: number,
  found: Map<string, Found>
) {
  if (depth > DEPTH || found.size >= LIMIT + PAGES || WEB.test(key)) return;
  if (typeof value === 'string') {
    add(value, key, undefined, listed, found);
  } else if (Array.isArray(value)) {
    for (const item of value) walk(item, key, true, depth + 1, found);
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const type =
      typeof record.content_type === 'string' ? record.content_type : undefined;
    if (typeof record.url === 'string')
      add(record.url, key, type, listed, found);
    for (const [name, inner] of Object.entries(record))
      if (name !== 'content_type')
        walk(inner, name.toLowerCase(), false, depth + 1, found);
  }
}

function add(
  text: string,
  key: string,
  type: string | undefined,
  listed: boolean,
  found: Map<string, Found>
) {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  const kind =
    (type ? BY_TYPE.find(([pattern]) => pattern.test(type))?.[1] : undefined) ??
    BY_EXTENSION[extensionOf(url)] ??
    BY_KEY.find(([pattern]) => pattern.test(key))?.[1];
  if (!kind) return;
  const named = /thumb|page|preview|slide|cover/.test(key);
  const seen = found.get(url.href);
  if (seen) {
    seen.listed ||= listed;
    seen.named ||= named;
  } else found.set(url.href, { url: url.href, kind, listed, named });
}

function extensionOf(url: URL): string {
  return /\.([a-z\d]{2,4})$/i.exec(url.pathname)?.[1]?.toLowerCase() ?? '';
}

// The result's own short title or name, when it has one ('Q3 results').
function named(result: unknown): string {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return '';
  const { title, name } = result as Record<string, unknown>;
  const given = typeof title === 'string' ? title : name;
  return typeof given === 'string' && given.length <= 80 ? given.trim() : '';
}

// 'deck_builder' → 'Deck', 'recipe_card' → 'Recipe card', 'text_to_image' → '' (titled 'Picture').
function titleOf(words: string[]): string {
  let start = 0;
  let end = words.length;
  while (start < end && MAKERS.has(words[start] ?? '')) start++;
  while (end > start && PLAIN.has(words[end - 1] ?? '')) end--;
  const name = words.slice(start, end);
  const last = name[name.length - 1] ?? '';
  if (KINDS.has(last) && (name.length === 1 || name[name.length - 2] === 'to'))
    return '';
  const text = name.join(' ');
  return text ? text[0]!.toUpperCase() + text.slice(1) : '';
}

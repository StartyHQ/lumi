const THEMES = ['light', 'dark', 'system'] as const;

export type Theme = (typeof THEMES)[number];

type ResolvedTheme = Exclude<Theme, 'system'>;

// One look: 'light', or 'dark' for a dark-only product (its palette in :root). Dark mode on request: 'system', `.dark`, ModeToggle.
export const DEFAULT_THEME: Theme = 'light';

export const THEME_STORAGE_KEY = 'theme';

const DARK_COLOR_SCHEME_QUERY = '(prefers-color-scheme: dark)';

const THEME_VALUES: readonly unknown[] = THEMES;

export function isTheme(value: unknown): value is Theme {
  return THEME_VALUES.includes(value);
}

function getSystemTheme(): ResolvedTheme {
  return window.matchMedia(DARK_COLOR_SCHEME_QUERY).matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme) {
  const resolvedTheme = theme === 'system' ? getSystemTheme() : theme;
  const root = document.documentElement;

  root.classList.remove('light', 'dark');
  root.classList.add(resolvedTheme);
  root.style.colorScheme = resolvedTheme;
}

export function watchSystemTheme(onChange: () => void) {
  const mediaQuery = window.matchMedia(DARK_COLOR_SCHEME_QUERY);
  mediaQuery.addEventListener('change', onChange);
  return () => mediaQuery.removeEventListener('change', onChange);
}

// Runs as an inline <script> before the page paints, so it must stay
// self-contained: no imports, no references to anything outside its body.
function restoreTheme(
  storageKey: string,
  themes: readonly string[],
  defaultTheme: string,
  darkColorSchemeQuery: string
) {
  const readStoredTheme = () => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  };

  const storedTheme = readStoredTheme();
  const theme =
    themes.find((candidate) => candidate === storedTheme) ?? defaultTheme;
  const systemTheme = window.matchMedia(darkColorSchemeQuery).matches
    ? 'dark'
    : 'light';
  const resolvedTheme = theme === 'system' ? systemTheme : theme;

  document.documentElement.classList.add(resolvedTheme);
  document.documentElement.style.colorScheme = resolvedTheme;
}

const RESTORE_THEME_ARGUMENTS = [
  THEME_STORAGE_KEY,
  THEMES,
  DEFAULT_THEME,
  DARK_COLOR_SCHEME_QUERY,
]
  .map((argument) => JSON.stringify(argument))
  .join(',');

export const RESTORE_THEME_SCRIPT = `(${restoreTheme.toString()})(${RESTORE_THEME_ARGUMENTS})`;

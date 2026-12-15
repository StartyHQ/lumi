import type { PersistStorage } from 'zustand/middleware';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_THEME,
  isTheme,
  THEME_STORAGE_KEY,
  type Theme,
} from '@/lib/theme';

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

type PersistedThemeState = Pick<ThemeState, 'theme'>;

// localStorage throws when storage is blocked (cookies disabled, sandboxed
// iframes); the theme then lasts only for the current page.
function withLocalStorage<T>(action: (storage: Storage) => T): T | null {
  try {
    return action(window.localStorage);
  } catch {
    return null;
  }
}

// Stores the bare theme string (not zustand's JSON envelope) so the inline
// restore script in src/lib/theme.ts can read it before React loads.
const themeStorage: PersistStorage<PersistedThemeState> = {
  getItem: (name) => {
    const storedTheme = withLocalStorage((storage) => storage.getItem(name));
    return isTheme(storedTheme) ? { state: { theme: storedTheme } } : null;
  },
  setItem: (name, { state }) => {
    withLocalStorage((storage) => storage.setItem(name, state.theme));
  },
  removeItem: (name) => {
    withLocalStorage((storage) => storage.removeItem(name));
  },
};

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: DEFAULT_THEME,
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: THEME_STORAGE_KEY,
      storage: themeStorage,
      partialize: ({ theme }) => ({ theme }),
      // The server has no localStorage: ThemeProvider rehydrates after mount.
      skipHydration: true,
    }
  )
);

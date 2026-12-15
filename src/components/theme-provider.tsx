import { ScriptOnce } from '@tanstack/react-router';
import { useEffect, type ReactNode } from 'react';
import {
  applyTheme,
  RESTORE_THEME_SCRIPT,
  THEME_STORAGE_KEY,
  watchSystemTheme,
} from '@/lib/theme';
import { useThemeStore } from '@/stores/theme-store';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useThemeStore((state) => state.theme);

  useEffect(() => {
    const unsubscribe = useThemeStore.subscribe((state, previousState) => {
      if (state.theme !== previousState.theme) applyTheme(state.theme);
    });

    const handleStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY) useThemeStore.persist.rehydrate();
    };

    window.addEventListener('storage', handleStorage);
    useThemeStore.persist.rehydrate();

    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    if (theme !== 'system') return;
    return watchSystemTheme(() => applyTheme('system'));
  }, [theme]);

  return (
    <>
      <ScriptOnce>{RESTORE_THEME_SCRIPT}</ScriptOnce>
      {children}
    </>
  );
}

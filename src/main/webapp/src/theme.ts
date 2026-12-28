// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { useEffect, useState } from 'react';

/**
 * Light is the first-visit default, independently of the operating-system preference.
 * When the shared host cookie `argos_theme` carries an explicit choice (`light` or `dark`),
 * Explorer honours it and writes updates back so every ARGOS app on the host stays in sync.
 */
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'kse.theme';
const ARGOS_THEME_COOKIE = 'argos_theme';
const COOKIE_ATTRS = '; path=/; max-age=31536000; SameSite=Lax';

/** Browser chrome (Safari tab bar, Android status bar) — mirrors `--kse-background`. */
export const THEME_COLORS: Record<ResolvedTheme, string> = { light: '#f3f6fb', dark: '#0b0d10' };

function readSharedThemeCookie(): ResolvedTheme | null {
  if (typeof document === 'undefined') return null;
  const match = new RegExp(`(?:^|;\\s*)${ARGOS_THEME_COOKIE}=([^;]*)`).exec(document.cookie);
  return match && (match[1] === 'light' || match[1] === 'dark') ? match[1] : null;
}

function writeSharedThemeCookie(theme: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${ARGOS_THEME_COOKIE}=${theme}${COOKIE_ATTRS}`;
}

export function readPreference(): ResolvedTheme {
  const shared = readSharedThemeCookie();
  if (shared) return shared;
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch { /* Storage can be disabled. */ }
  return 'light';
}

export function applyTheme(theme: ResolvedTheme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
}

export function useThemePreference() {
  const [theme, setTheme] = useState<ResolvedTheme>(readPreference);

  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    try {
      if (theme === 'dark') localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      else localStorage.removeItem(THEME_STORAGE_KEY);
    } catch { /* Optional persistence. */ }
  }, [theme]);

  return {
    theme,
    toggle: () => setTheme(current => {
      const next: ResolvedTheme = current === 'light' ? 'dark' : 'light';
      writeSharedThemeCookie(next);
      return next;
    }),
  };
}

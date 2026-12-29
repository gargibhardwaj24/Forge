import { useSyncExternalStore } from 'react';

// index.html applies the saved theme before first paint; this keeps it in step afterwards.
const KEY = 'forge:theme';
const listeners = new Set();

export const getTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

function apply(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#f4eff4' : '#0b0a0c';
  listeners.forEach((f) => f());
}

export function setTheme(theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage is blocked: the choice lasts until the page closes.
  }
  apply(theme);
}

export const toggleTheme = () => setTheme(getTheme() === 'light' ? 'dark' : 'light');

window.addEventListener('storage', (e) => e.key === KEY && apply(e.newValue === 'light' ? 'light' : 'dark'));

export function onTheme(f) {
  listeners.add(f);
  return () => listeners.delete(f);
}

export const useTheme = () => useSyncExternalStore(onTheme, getTheme);

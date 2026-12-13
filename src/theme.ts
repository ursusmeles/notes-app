import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';

export const themeLabels = { system: 'Systemowy', light: 'Jasny', dark: 'Ciemny' } as const;
export type Theme = keyof typeof themeLabels;
const themeKey = 'notes-theme';
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const themeColors = { light: '#f7f3ea', dark: '#0a0a0a' } as const;
const listeners = new Set<() => void>();
const AndroidAppearance = registerPlugin<{ setBackground(options: { light: boolean }): Promise<void> }>('NotesAppearance');
let nativeTheme = Promise.resolve();

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* The system setting works without storage. */ }
  return 'system';
}

let theme = readTheme();
export const currentTheme = () => theme;
export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function resolvedTheme() {
  return theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme;
}

function paintTheme() {
  const resolved = resolvedTheme();
  document.documentElement.dataset.theme = resolved;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const scheme = theme === 'system' ? (meta.media.includes('dark') ? 'dark' : 'light') : theme;
    meta.content = themeColors[scheme];
  }
  if (Capacitor.getPlatform() === 'android') {
    const light = resolved === 'light';
    nativeTheme = nativeTheme.then(async () => {
      await AndroidAppearance.setBackground({ light });
      await SystemBars.setStyle({ style: light ? SystemBarsStyle.Light : SystemBarsStyle.Dark });
    }).catch(console.error);
  }
}

function applyTheme(animate: boolean) {
  if (animate && document.documentElement.dataset.theme !== resolvedTheme() &&
      document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const transition = document.startViewTransition(paintTheme);
    void transition.ready.catch(() => {}); // A rapid second change can replace the first transition.
  } else paintTheme();
}

function updateTheme(next: Theme) {
  if (next === theme) return;
  theme = next;
  applyTheme(true);
  for (const listener of listeners) listener();
}

export function setTheme(next: Theme) {
  try { localStorage.setItem(themeKey, next); }
  catch { /* Keep the choice available for this session. */ }
  updateTheme(next);
}

export function initializeTheme() {
  applyTheme(false);
  systemDark.addEventListener('change', () => applyTheme(true));
  window.addEventListener('storage', event => { if (!event.key || event.key === themeKey) updateTheme(readTheme()); });
}

import { Capacitor } from '@capacitor/core';
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';

// Only the note ID goes in the bookmark. Access still comes from the open notebook.
export function browserTarget(notebook: string): string | null | undefined {
  if (Capacitor.isNativePlatform()) return;
  const state = history.state;
  if (state?.notebook && state.notebook !== notebook) return;
  if (!location.hash) return state?.notebook === notebook ? state.target : undefined;
  const match = /^#\/note\/([^/]+)$/.exec(location.hash);
  if (!match) return;
  try { return decodeURIComponent(match[1]!); } catch { return; }
}

function record(notebook: string, target: string | null, replace: boolean) {
  const hash = target && !target.startsWith(':') ? '#/note/' + encodeURIComponent(target) : '';
  const url = location.pathname + location.search + hash;
  const state = { notebook, target };
  if (replace) history.replaceState(state, '', url);
  else history.pushState(state, '', url);
}

export function useNoteHistory(notebook: string, ready: boolean, target: string | null,
  save: () => Promise<boolean>, open: (destination: string | null) => boolean) {
  const started = useRef(false);
  useLayoutEffect(() => {
    if (!ready || Capacitor.isNativePlatform()) return;
    const arrived = browserTarget(notebook) === target;
    if (!arrived || history.state?.notebook !== notebook) record(notebook, target, !started.current || arrived);
    started.current = true;
  }, [notebook, ready, target]);

  const flush = useEffectEvent(save);
  const visit = useEffectEvent((saved: boolean) => {
    const next = browserTarget(notebook);
    if (!saved || next === undefined || (next !== target && !open(next))) record(notebook, target, true);
  });
  useEffect(() => {
    if (!ready || Capacitor.isNativePlatform()) return;
    let live = true;
    let saving = false;
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    async function pop() {
      // A second Back during a write changes the destination of this same save.
      if (saving) return;
      saving = true;
      try {
        const saved = await flush();
        if (live) visit(saved);
      } finally {
        saving = false;
      }
    }
    window.addEventListener('popstate', pop);
    return () => {
      live = false;
      window.removeEventListener('popstate', pop);
      history.scrollRestoration = previous;
    };
  }, [ready]);
}

import { EditorKeyboard } from './editorKeyboard';
import { Capacitor } from '@capacitor/core';
import type { DropAnimation } from '@dnd-kit/core';
import { useRef } from 'react';

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

// The committed row can be a new DOM node (a different lane or nested parent).
export function useLanding() {
  const operation = useRef<{ write?: Promise<unknown>; target?: () => Element | null; keyboard: boolean }>({ keyboard: false });
  function pickup(event: Event) {
    operation.current = { keyboard: event.type === 'keydown' };
    if (event.type === 'touchstart' && Capacitor.getPlatform() === 'android') void EditorKeyboard.pickup().catch(() => {});
  }
  function destination(write?: void | Promise<unknown>, target?: () => Element | null) {
    operation.current.write = write?.catch(() => {});
    operation.current.target = target;
  }
  const land: DropAnimation = async ({ active, dragOverlay }) => {
    const current = operation.current;
    const overlay = dragOverlay.node;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced && !current.keyboard) return;
    if (current.write) await current.write;
    await frame();
    await frame();
    if (operation.current !== current || !overlay.isConnected) return;
    const row = current.target?.() ?? active.node;
    if (!row.isConnected) return;
    if (current.keyboard) {
      const button = row.closest('button') ?? row.querySelector('button:not(:disabled)');
      button?.focus({ preventScroll: true });
    }
    if (reduced) return;
    const start = overlay.getBoundingClientRect();
    const end = row.getBoundingClientRect();
    const icon = end.width < 36;
    const dx = end.x - start.x + (end.width - start.width) / 2;
    const dy = end.y - start.y + (end.height - start.height) / 2;
    const ease = 'cubic-bezier(.22,.72,.24,1)';
    if (icon) row.animate([{color:'var(--accent-text)', scale:1.16},{scale:1}], {duration:230, delay:85, easing:ease});
    await overlay.animate([
      { translate:'0 0', opacity:1, scale:1 },
      { translate:dx+'px '+dy+'px', opacity:0, scale:icon ? .12 : .97 },
    ], { duration:170, easing:ease, fill:'forwards' }).finished.catch(() => {});
  };
  return { pickup, destination, land };
}

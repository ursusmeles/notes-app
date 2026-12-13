import { useLayoutEffect } from 'react';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';

type Position = { id: string; top: number; index?: number; offset?: number;
  signature?: number; anchor?: number; head?: number };

// Keep only an anchor fingerprint in session storage, never the block text.
function signature(element: Element) {
  const text = element.textContent?.slice(0, 64) ?? '';
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
  return hash;
}

function readPosition(key: string, id: string): Position | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (saved?.id === id && Number.isFinite(saved.top)) return saved;
  } catch { /* Storage may be disabled. */ }
}

export function useTabPosition(key: string | undefined, id: string, view: EditorView | undefined, database: boolean) {
  useLayoutEffect(() => {
    if (!key || (!database && !view)) return;
    const saved = readPosition(key, id);
    const blocks = view?.dom.children;
    let wasEditing = Boolean(view?.hasFocus() || saved?.anchor !== undefined);
    const markEditing = () => { wasEditing = true; };
    view?.dom.addEventListener('focusin', markEditing);
    let top = saved?.top ?? 0;
    if (saved && view && blocks) {
      // Read block positions at their final coordinates, outside the entrance transition.
      if (saved.top) view.dom.closest('.milkdown')?.setAttribute('data-restored', '');
      if (Number.isInteger(saved.anchor) && Number.isInteger(saved.head)) {
        const { doc, tr } = view.state;
        const resolve = (position: number) => doc.resolve(Math.max(0, Math.min(doc.content.size, position)));
        view.dispatch(tr.setSelection(TextSelection.between(resolve(saved.anchor!), resolve(saved.head!))));
      }
      if (saved.index !== undefined && saved.offset !== undefined) {
        const block = blocks[saved.index];
        const anchor = block && signature(block) === saved.signature ? block :
          Array.from(blocks).find(element => signature(element) === saved.signature);
        if (anchor) top = window.scrollY + anchor.getBoundingClientRect().top - saved.offset;
      }
    }
    if (top || window.scrollY) window.scrollTo({ top, behavior: 'instant' });

    function snapshot() {
      const current: Position = { id, top: window.scrollY };
      if (view && blocks && !view.isDestroyed) {
        const { anchor, head } = view.state.selection;
        if (wasEditing) Object.assign(current, { anchor, head });
        if (current.top > 0) {
          let lo = 0, hi = blocks.length;
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (blocks[mid]!.getBoundingClientRect().bottom <= 64) lo = mid + 1;
            else hi = mid;
          }
          const block = blocks[lo];
          if (block) Object.assign(current, { index: lo, offset: block.getBoundingClientRect().top, signature: signature(block) });
        }
      }
      try { sessionStorage.setItem(key!, JSON.stringify(current)); } catch { /* Navigation still works. */ }
    }
    window.addEventListener('pagehide', snapshot);
    return () => {
      snapshot();
      view?.dom.removeEventListener('focusin', markEditing);
      window.removeEventListener('pagehide', snapshot);
    };
  }, [key, id, view, database]);
}

export function useViewOffset(tab: string | undefined, note: string, id: string, type: string) {
  useLayoutEffect(() => {
    if (!tab || (type !== 'board' && type !== 'table')) return;
    const pane = document.querySelector<HTMLElement>(type === 'board' ? '.db-board-viewport' : '.db-scroll');
    if (!pane) return;
    const key = [tab, note, id, type].join(':');
    try { pane.scrollLeft = Number(sessionStorage.getItem(key)) || 0; } catch { /* Optional. */ }
    function save() {
      try { sessionStorage.setItem(key, String(pane!.scrollLeft)); } catch { /* Optional. */ }
    }
    window.addEventListener('pagehide', save);
    return () => { save(); window.removeEventListener('pagehide', save); };
  }, [tab, note, id, type]);
}

import type { EditorView } from '@milkdown/kit/prose/view';
import { t } from './language';
import './blockTools.css';

export type ToolAction = {
  label: string;
  run: () => void;
  active?: boolean;
  disabled?: boolean;
  group?: boolean;
};

export function toolButton(label: string, mark = '⋯') {
  const button = document.createElement('button');
  button.type = 'button';
  button.contentEditable = 'false';
  button.className = 'block-tool';
  button.title = t(label);
  button.setAttribute('aria-label', button.title);
  const face = document.createElement('span');
  face.className = 'button-face';
  face.dataset.mark = mark;
  button.append(face);
  button.onmousedown = event => event.preventDefault();
  return button;
}

// Keep popovers outside the editable DOM and outside clipping scroll containers.
let dismissTools: (() => void) | undefined;
export function showTools(anchor: HTMLElement, contents: ToolAction[], extra?: HTMLElement, onClose?: () => void) {
  const wasOpen = anchor.hasAttribute('aria-expanded');
  dismissTools?.();
  if (wasOpen || !anchor.isConnected) return;
  const panel = document.createElement('div');
  panel.className = 'block-tools';
  panel.contentEditable = 'false';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', anchor.getAttribute('aria-label') ?? '');
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const close = () => {
    if (signal.aborted) return;
    lifetime.abort();
    onClose?.();
    anchor.removeAttribute('aria-expanded');
    panel.remove();
    dismissTools = undefined;
  };
  dismissTools = close;
  anchor.setAttribute('aria-expanded', 'true');
  panel.onmousedown = event => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); };
  panel.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('button:not(:disabled, .emoji-more)')) close();
  });
  if (extra) panel.append(extra);
  for (const action of contents) {
    const button = document.createElement('button');
    button.type = 'button';
    const face = document.createElement('span');
    face.className = 'button-face';
    face.textContent = t(action.label);
    button.setAttribute('aria-label', face.textContent);
    button.append(face);
    if (action.group) button.className = 'block-tool-group';
    if (action.active !== undefined) button.setAttribute('aria-pressed', String(action.active));
    button.disabled = !!action.disabled;
    button.onclick = action.run;
    panel.append(button);
  }
  const position = () => {
    if (!anchor.isConnected) return close();
    const box = anchor.getBoundingClientRect();
    const height = window.visualViewport?.height ?? innerHeight;
    const gutter = 8;
    panel.style.maxHeight = Math.max(100, height - 2 * gutter) + 'px';
    panel.style.left = Math.max(gutter, Math.min(innerWidth - gutter, box.right) - panel.offsetWidth) + 'px';
    const y = box.bottom + panel.offsetHeight + gutter < height ? box.bottom + 3 : box.top - panel.offsetHeight - 3;
    panel.style.top = Math.max(gutter, y) + 'px';
  };
  document.body.append(panel);
  if (panel.showPopover) {
    panel.popover = 'manual';
    panel.showPopover();
  }
  position();
  document.addEventListener('pointerdown', event => {
    if (event.target instanceof Node && !panel.contains(event.target) && !anchor.contains(event.target)) close();
  }, { capture: true, signal });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (panel.contains(document.activeElement)) anchor.focus({ preventScroll: true });
      close();
    } else if (!panel.contains(event.target as Node)) close();
  }, { capture: true, signal });
  window.addEventListener('scroll', event => {
    if (!panel.contains(event.target as Node)) close();
  }, { capture: true, signal });
  window.visualViewport?.addEventListener('resize', position, { signal });
  if (anchor.matches(':focus-visible')) panel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
}

export function destroyTools(anchor: HTMLElement) {
  if (anchor.hasAttribute('aria-expanded')) dismissTools?.();
}

export function setBlockAttribute(view: EditorView, getPos: () => number | undefined, key: string, value: unknown) {
  const at = getPos();
  if (at === undefined || !view.editable || view.isDestroyed) return;
  view.dispatch(view.state.tr.setNodeAttribute(at, key, value));
}

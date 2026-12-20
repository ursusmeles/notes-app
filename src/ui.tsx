import { t } from './language';
import { flushSync } from 'react-dom';
import { PanelLeft } from 'lucide-react';
import { useLayoutEffect, useRef, type ComponentProps, type MouseEvent } from 'react';

export function Button({ children, ...props }: ComponentProps<'button'>) {
  return <button type="button" {...props}><span className="button-face">{children}</span></button>;
}

// Measure only explicit tab changes. A resize observer would also animate
// keyboard and viewport resizes, and could chase its own intermediate sizes.
export function ModalTab({ onClick, ...props }: ComponentProps<'button'>) {
  return <Button {...props} data-modal-tab="" onClick={event => {
    const dialog = event.currentTarget.closest('dialog');
    if (!dialog || !onClick || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onClick?.(event);
      return;
    }
    const before = dialog.getBoundingClientRect().height;
    // On a rapid reversal, continue from the visible frame, then measure the
    // new panel at its natural size. Leave the dialog entrance/exit intact.
    dialog.getAnimations().find(animation => animation.id === 'tab-resize')?.cancel();
    flushSync(() => onClick(event));
    if (!dialog.open) return;
    const after = dialog.getBoundingClientRect().height;
    if (Math.abs(after - before) < 1) return;
    const style = getComputedStyle(dialog);
    dialog.animate([{ height: before + 'px' }, { height: after + 'px' }], {
      id: 'tab-resize', duration: parseFloat(style.getPropertyValue('--sheet-open')),
      easing: style.getPropertyValue('--ease-circ-out').trim(),
    });
  }}/>;
}

// Browsing a picker or changing settings should not summon a touch keyboard.
// Explicit typing actions (search, rename, cell editing) keep their own focus.
export function autoFocusOptionalField() {
  return window.matchMedia('(pointer: fine)').matches;
}

export function useModal(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

export function modalFade(dialog: HTMLDialogElement) {
  return dialog.getAnimations().find(a => a instanceof CSSTransition && a.transitionProperty === 'opacity');
}

// Conditionally mounted sheets need to finish their exit before the caller
// unmounts them. The animation never delays a save or a destructive operation.
export function dismissModal(dialog: HTMLDialogElement | null, close: () => void | Promise<void>) {
  if (!dialog?.open || matchMedia('(prefers-reduced-motion: reduce)').matches) { close(); return; }
  if (dialog.hasAttribute('data-leaving')) return;
  dialog.setAttribute('data-leaving','');
  const finish = () => {
    if (!dialog.isConnected) return;
    // Keep the final transparent frame until React commits the removal.
    // A busy form may reject closing, in which case restore its controls.
    const pending = flushSync(close);
    const restore = () => { if (dialog.isConnected) dialog.removeAttribute('data-leaving'); };
    if (pending) void pending.finally(() => requestAnimationFrame(restore));
    else restore();
  };
  const exit = modalFade(dialog);
  if (exit) void exit.finished.then(finish, finish);
  else finish();
}

export function SidebarButton({ expanded, onClick }: { expanded?: boolean; onClick: () => void }) {
  const label = expanded ? t("Zamknij listę notatek") : t("Otwórz listę notatek");
  return <Button className="back-button" aria-label={`Notes — ${label}`} title={label} aria-expanded={expanded}
    aria-controls={expanded !== undefined ? 'notes-sidebar' : undefined}
    onMouseDown={expanded === undefined ? undefined : event => event.preventDefault()} onClick={onClick}>
    <PanelLeft size={18} aria-hidden="true" />
    <span>Notes</span>
  </Button>;
}

export function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>, onClose: () => void) {
  if (event.target !== event.currentTarget) return;
  const rect = event.currentTarget.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
    onClose();
  }
}

import { t } from './language';
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { Note } from './noteModel';
import { Button } from './ui';

type Point = { x: number; y: number };
export type ContextMenuTarget = { trigger: HTMLElement; point?: Point };
export type NoteMenuTarget = ContextMenuTarget & { note: Note };
export type OpenNoteMenu = (target: NoteMenuTarget) => void;
export type NoteMenuAction = { label: string; icon?: LucideIcon; marker?: string; danger?: boolean } &
  ({ run: () => void; submenu?: never } | { run?: never; submenu: NoteMenuAction[] });

export function noteMenuFromMouse(event: MouseEvent<HTMLButtonElement>, note: Note, open?: OpenNoteMenu) {
  event.preventDefault();
  open?.({ note, trigger: event.currentTarget, point: { x: event.clientX, y: event.clientY } });
}

export function noteMenuFromKeyboard(event: KeyboardEvent<HTMLButtonElement>, note: Note, open?: OpenNoteMenu) {
  if (!open || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return false;
  event.preventDefault();
  open({ note, trigger: event.currentTarget });
  return true;
}

export function NoteContextMenu({ target, actions, onClose, label = t("Opcje notatki") }: {
  target: ContextMenuTarget; actions: NoteMenuAction[]; onClose: () => void; label?: string;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const [submenu, setSubmenu] = useState(false);
  close.current = onClose;

  useLayoutEffect(() => {
    const element = menu.current!;
    element.showPopover();
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !element.contains(event.target)) close.current();
    }
    function repositioned(event: Event) {
      if (!(event.target instanceof Node && element.contains(event.target))) close.current();
    }
    document.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('resize', repositioned);
    window.addEventListener('scroll', repositioned, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('resize', repositioned);
      window.removeEventListener('scroll', repositioned, true);
      if (element.matches(':popover-open')) element.hidePopover();
    };
  }, [target]);

  useLayoutEffect(() => {
    const element = menu.current!;
    const anchor = target.trigger.getBoundingClientRect();
    const { x, y } = target.point ?? { x: anchor.left, y: anchor.bottom };
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
    element.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`;
    element.scrollTop = 0;
    element.querySelector('button')?.focus({ preventScroll: true });
  }, [target, submenu]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (submenu && (event.key === 'Escape' || event.key === 'ArrowLeft')) {
      event.preventDefault();
      setSubmenu(false);
      return;
    }
    if (event.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup') === 'menu') {
      event.preventDefault();
      setSubmenu(true);
      return;
    }
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      target.trigger.focus({ preventScroll: true });
      onClose();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
    const index = buttons.findIndex(button => button === document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  const visible = submenu ? actions.find(action => action.submenu)?.submenu ?? actions : actions;
  return <div ref={menu} className="note-context-menu" popover="manual" role="menu" aria-label={label} onKeyDown={navigate}>
    {submenu && <Button role="menuitem" tabIndex={-1} onClick={() => setSubmenu(false)}>
      <ChevronLeft size={16} aria-hidden="true" /> {t("Wstecz")}
    </Button>}
    {visible.map(({ label, icon: Icon, marker, run, danger, submenu: children }) => <Button key={label} role="menuitem"
      className={danger ? 'note-action-delete' : undefined} aria-haspopup={children ? 'menu' : undefined}
      tabIndex={-1} onClick={() => {
        if (children) { setSubmenu(true); return; }
        target.trigger.focus({ preventScroll: true });
        onClose();
        run?.();
      }}>
      {Icon && <Icon size={16} aria-hidden="true" />}
      {marker && <span className="context-menu-marker" aria-hidden="true">{marker}</span>}
      {label}
      {children && <ChevronRight className="context-menu-arrow" size={14} aria-hidden="true" />}
    </Button>)}
  </div>;
}

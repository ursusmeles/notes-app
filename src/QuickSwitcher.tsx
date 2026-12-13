import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from './language';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { Button } from './ui';
import './quickSwitcher.css';

type Props = {
  active?: string;
  notes: ReadonlyMap<string, Note>;
  recent: readonly string[];
  desktop: boolean;
  disabled: boolean;
  onSwitch: (target: Note) => void;
};
type Session = { ids: string[]; index: number; swipe?: number };

function blocked() {
  return document.querySelector('dialog[open], :popover-open') !== null;
}

function order({ active, recent, notes }: Props) {
  return [...new Set(active ? [active, ...recent] : recent)].filter(id => notes.has(id));
}

export function QuickSwitcher(props: Props) {
  const { active, desktop, disabled, notes } = props;
  const live = useRef(props);
  live.current = props;
  const [session, render] = useState<Session>();
  const chooseIndex = useRef<(index: number) => void>(() => {});
  const previous = useRef<{ ids: string[]; target: string; time: number }>(undefined);

  useEffect(() => {
    render(undefined);
    if (disabled) return;
    let current: Session | undefined;
    function show(next?: Session) {
      current = next;
      render(next);
    }
    function choose(index?: number) {
      if (!current) return;
      const { ids, swipe } = current;
      const id = ids[index ?? current.index];
      show();
      const target = id && live.current.notes.get(id);
      if (!target || target.id === active || blocked()) return;
      if (swipe) previous.current = { ids, target: target.id, time: performance.now() };
      live.current.onSwitch(target);
    }
    chooseIndex.current = choose;
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      // Browsers that reserve Ctrl+Tab can use Ctrl+Backquote instead.
      const cycle = event.ctrlKey && (event.key === 'Tab' || event.code === 'Backquote');
      if ((!cycle && !current) || blocked()) return;
      if (cycle || current && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
        const ids = current?.ids ?? order(live.current);
        if (!ids.length || (ids.length === 1 && ids[0] === active)) return;
        const backward = cycle ? event.shiftKey : event.key === 'ArrowUp';
        const first = active === ids[0] ? 0 : backward ? 0 : -1;
        const index = ((current?.index ?? first) + (backward ? -1 : 1) + ids.length) % ids.length;
        show({ ids, index });
      } else if (current && event.key === 'Escape') show();
      else if (current && event.key === 'Enter') choose();
      else return;
      event.preventDefault();
      event.stopPropagation();
    }
    function keyup(event: KeyboardEvent) {
      if (event.key === 'Control' && current && !current.swipe) choose();
    }

    // Preserve the order across a burst of swipes, even as navigation updates recent notes.
    let start: { x: number; y: number; time: number; ids: string[]; index: number } | undefined;
    function begin(event: TouchEvent) {
      start = undefined;
      if (current?.swipe) show();
      const touch = event.touches[0];
      if (!active || current || !touch || event.touches.length !== 1 || touch.clientX < 36 || blocked()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest('.editor-screen .editor-nav-inner') || target.closest('button,input,textarea')) return;
      const crumbs = target.closest('.note-breadcrumbs');
      if (crumbs && crumbs.scrollWidth > crumbs.clientWidth + 1) return;
      const last = previous.current;
      const ids = last && last.target === active && performance.now() - last.time < 2400
        ? last.ids.filter(id => live.current.notes.has(id)) : order(live.current);
      const index = ids.indexOf(active);
      if (ids.length < 2 || index < 0) return;
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp, ids, index };
      window.addEventListener('touchmove', move, { passive: false, capture: true });
    }
    function move(event: TouchEvent) {
      const touch = event.touches[0];
      if (!start || !touch) return;
      const dx = touch.clientX - start.x, dy = Math.abs(touch.clientY - start.y);
      if (dy > 12 && dy * 1.5 > Math.abs(dx)) { reset(); return; }
      if (Math.abs(dx) < 14) {
        if (current?.swipe) show();
        return;
      }
      if (event.cancelable) event.preventDefault();
      const swipe = Math.sign(dx);
      if (current?.swipe === swipe) return;
      const { ids, index } = start;
      show({ ids, index: (index + swipe + ids.length) % ids.length, swipe });
    }
    function finish(event: TouchEvent) {
      const touch = event.changedTouches[0];
      if (!start || !touch) return;
      const distance = touch.clientX - start.x;
      const speed = Math.abs(distance) / Math.max(12, event.timeStamp - start.time);
      if (current?.swipe === Math.sign(distance) && (Math.abs(distance) > 60 || (Math.abs(distance) > 34 && speed > .45))) choose();
      reset();
    }
    function reset() {
      start = undefined;
      window.removeEventListener('touchmove', move, true);
      show();
    }

    const events = new AbortController();
    const options = { signal: events.signal, capture: true };
    window.addEventListener('keydown', keydown, options);
    window.addEventListener('keyup', keyup, options);
    window.addEventListener('blur', reset, { signal: events.signal });
    if (!desktop) {
      window.addEventListener('touchstart', begin, { ...options, passive: true });
      window.addEventListener('touchend', finish, options);
      window.addEventListener('touchcancel', reset, options);
    }
    return () => {
      events.abort();
      window.removeEventListener('touchmove', move, true);
    };
  }, [active, desktop, disabled]);

  useEffect(() => {
    if (!session || session.swipe) return;
    document.querySelector('.quick-switcher [aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [session]);
  if (!session || disabled) return null;
  const { ids, index, swipe } = session;
  const selected = notes.get(ids[index]!);
  if (!selected) return null;
  return <div className="quick-switcher" data-swipe={swipe} aria-label={t('Ostatnie notatki')} role="group">
    <span className="visually-hidden" role="status">{noteTitle(selected)}</span>
    {ids.map((id, i) => {
      const note = notes.get(id);
      if (!note || (swipe && i !== index)) return null;
      const parent = note.parentId && notes.get(note.parentId);
      return <Button key={id} aria-current={i === index ? 'page' : undefined} tabIndex={-1}
        onMouseDown={event => event.preventDefault()} onClick={() => chooseIndex.current(i)}>
        {swipe === -1 && <ChevronLeft size={14} aria-hidden />}
        <NoteIcon value={noteIcon(note)} size={16} />
        <span>{noteTitle(note)}</span>
        {parent && <small>{noteTitle(parent)}</small>}
        {swipe === 1 && <ChevronRight size={14} aria-hidden />}
      </Button>;
    })}
  </div>;
}

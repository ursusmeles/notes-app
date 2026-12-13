import type { Entry, Heading } from './searchCache';
import { headingAnchor } from './noteReferences';
import { Plus } from 'lucide-react';
import { locale, t } from './language';
import type { EditorView } from '@milkdown/kit/prose/view';
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { insertPageLink, pageLinkAt, type PageLinkRequest, type PageLinkTrigger } from './pageLinks';
import { searchQuery } from './searchIndex';
import { Button } from './ui';
import './pageLinks.css';

export function PageLinkPicker({ view, notes, trigger, request, onClose, entries, version, currentId, headings, create }: {
  entries: Map<string, Entry>; version: number; currentId: string; headings: Heading[]; create: (title: string) => Promise<Note>;
  view: EditorView; notes: Note[]; trigger: PageLinkTrigger | null; request: PageLinkRequest | null; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  const [style, setStyle] = useState<CSSProperties>();
  const target = request ?? (trigger?.from === dismissed ? null : trigger);
  const search = request ? query : trigger?.query ?? '';
  const language = locale();
  const busy = useRef(false);
  type Option = { note?: Note; title: string; anchor?: string };
  const options = useMemo<Option[]>(() => {
    if (!target) return [];
    const [page, ...rest] = search.split('#');
    const wanted = searchQuery(page ?? '');
    const find = searchQuery(rest.join('#'));
    const pages = notes.map(note => ({ note, title: noteTitle(note), key: searchQuery(noteTitle(note)) }));
    const matches = pages.filter(({ key }) => key.includes(wanted)).sort((a, b) =>
      Number(b.key.startsWith(wanted)) - Number(a.key.startsWith(wanted)) || a.title.localeCompare(b.title, language)).slice(0, 8);
    if (rest.length) return (wanted ? matches : pages.filter(p => p.note.id === currentId)).flatMap(({ note, title }) =>
      (note.id === currentId ? headings : entries.get(note.id)?.headings ?? []).flatMap((heading, i) =>
        searchQuery(heading.title).includes(find) ? [{ note, title: title + ' › ' + heading.title, anchor: headingAnchor(heading, i) }] : [])).slice(0, 10);
    if (!wanted || matches.some(m => m.key === wanted)) return matches;
    return [...matches, {title: search.trim()}];
  }, [notes, search, Boolean(target), language, version, currentId, headings]);
  const active = Math.min(index, Math.max(0, options.length - 1));

  function close() {
    if (trigger) setDismissed(trigger.from);
    onClose();
  }

  async function choose(option: Option) {
    if (busy.current) return;
    busy.current = true;
    const before = view.state.doc;
    let note: Note;
    try { note = option.note ?? await create(option.title); }
    catch { return; }
    finally { busy.current = false; }
    if (view.isDestroyed || view.state.doc !== before) return;
    const current = request?.doc === view.state.doc ? request : !request ? pageLinkAt(view.state) : null;
    if (current && target && current.from === target.from && current.to === target.to) {
      insertPageLink(view, current.from, current.to, note.id, option.title, Boolean(request?.label), option.anchor);
    }
    close();
  }

  useLayoutEffect(() => { setQuery(''); }, [request]);
  useLayoutEffect(() => { setIndex(0); }, [search, target?.from]);
  useLayoutEffect(() => {
    if (trigger?.from !== dismissed && dismissed !== undefined) setDismissed(undefined);
  }, [trigger?.from, dismissed]);
  useLayoutEffect(() => {
    if (!target) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [listId, active, Boolean(target)]);

  useLayoutEffect(() => {
    if (!target) return;
    const viewport = window.visualViewport;
    function measure() {
      if (!target || view.isDestroyed || target.to > view.state.doc.content.size ||
          (!request && !view.hasFocus() && !panel.current?.contains(document.activeElement))) {
        setStyle(undefined);
        return;
      }
      const box = view.coordsAtPos(target.to);
      const availableTop = viewport?.offsetTop ?? 0;
      const availableBottom = availableTop + (viewport?.height ?? window.innerHeight);
      const above = box.top - availableTop;
      const below = availableBottom - box.bottom;
      const useAbove = below < 240 && above > below;
      const width = Math.min(290, window.innerWidth - 16);
      setStyle({ width, left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)),
        ...(useAbove ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }),
        maxHeight: Math.max(96, Math.min(270, (useAbove ? above : below) - 14)) });
    }
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);
    return () => {
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
    };
  }, [view, request, target?.from, target?.to]);

  function key(event: { key: string; isComposing: boolean; preventDefault: () => void; stopPropagation: () => void }) {
    if (!target || !style || event.isComposing) return false;
    if (event.key === 'Escape') { close(); view.focus(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length) setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (event.key === 'Enter' && options[active]) void choose(options[active]);
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  useLayoutEffect(() => {
    if (!target) return;
    const handleKey = (event: KeyboardEvent) => { if (!request && key(event)) event.stopImmediatePropagation(); };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && (request || !view.dom.contains(event.target))) close();
    };
    view.dom.addEventListener('keydown', handleKey, true);
    document.addEventListener('pointerdown', outside);
    return () => {
      view.dom.removeEventListener('keydown', handleKey, true);
      document.removeEventListener('pointerdown', outside);
    };
  });

  if (!target || !style) return null;
  return <div ref={panel} className="page-link-picker" style={style} onKeyDown={event => {
    if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return;
    key({ key: event.key, isComposing: event.nativeEvent.isComposing,
      preventDefault: () => event.preventDefault(), stopPropagation: () => event.stopPropagation() });
  }}>
    {request ? <input autoFocus aria-label={t("Szukaj strony")} placeholder={t("Szukaj strony…")} value={query}
      onChange={event => setQuery(event.currentTarget.value)} /> : null}
    <div className="page-link-options" role="group" aria-label={t("Strony do połączenia")}>
      {options.map(({ note, title, anchor }, i) => <Button key={(note?.id ?? 'new') + (anchor ?? '')} id={`${listId}-${i}`} data-active={active === i || undefined}
        onMouseDown={event => event.preventDefault()} onMouseEnter={() => setIndex(i)} onClick={() => void choose(options[i]!)}>
        {note ? <NoteIcon value={noteIcon(note)} size={16} /> : <Plus size={16} />}<span>{note ? title : t("Utwórz") + ' „' + title + '”'}</span>
      </Button>)}
      {!options.length ? <span className="page-link-empty" role="status">{t("Brak pasujących stron.")}</span> : null}
    </div>
  </div>;
}

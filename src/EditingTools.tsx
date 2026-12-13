import type { Ctx } from '@milkdown/kit/ctx';
import type { EditorView } from '@milkdown/kit/prose/view';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Replace, ReplaceAll, Search, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { t } from './language';
import { Button } from './ui';
import { find, findKey, replaceMatches } from './findInNote';
import { ExternalLinks } from './ExternalLinks';
import type { EditingActions } from './editing';

type Props = { view: EditorView; format: (command: (ctx: Ctx) => void) => void; actions: EditingActions };

export function EditingTools({ view, actions }: Props) {
  const [opened, setOpened] = useState<{ query: string; replace: boolean }>();
  useEffect(() => {
    function open(replace: boolean) {
      if (view.isDestroyed || !view.dom.isConnected) return;
      const { selection, doc } = view.state;
      const text = selection.to - selection.from <= 160 && selection.$from.sameParent(selection.$to)
        ? doc.textBetween(selection.from, selection.to).trim() : '';
      setOpened({ query: text || findKey.getState(view.state)?.query || '', replace });
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' && opened) {
        setOpened(undefined);
        view.focus();
      } else {
        const key = event.key.toLowerCase();
        if (event.altKey || !(event.metaKey || event.ctrlKey) || event.shiftKey ||
            !(key === 'f' || (key === 'h' && view.editable))) return;
        open(key === 'h');
      }
      event.preventDefault();
      event.stopPropagation();
    }
    const show = () => open(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('notes-find', show);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('notes-find', show);
    };
  }, [view, opened]);
  return <>
    {opened && <FindBar view={view} initial={opened} close={() => {
      setOpened(undefined);
      view.focus();
    }} />}
    <ExternalLinks view={view} report={actions.report} />
  </>;
}

function FindBar({ view, initial, close }: {
  view: EditorView; initial: { query: string; replace: boolean }; close: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(initial.replace);
  const [replacement, setReplacement] = useState('');
  const results = useSyncExternalStore(
    notify => {
      view.dom.addEventListener('notes-find-update', notify);
      return () => view.dom.removeEventListener('notes-find-update', notify);
    },
    () => findKey.getState(view.state),
  );
  const index = results?.index ?? 0;
  const count = results?.matches.length ?? 0;
  const query = results?.query ?? '';
  const canEdit = view.editable;
  useLayoutEffect(() => {
    find(view, { query: initial.query });
    if (initial.replace) setExpanded(true);
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, [view, initial]);
  useLayoutEffect(() => () => find(view, { query: '' }), [view]);
  useLayoutEffect(() => {
    if (!count || !panel.current?.contains(document.activeElement)) return;
    const at = results?.matches[index]?.from;
    if (at !== undefined) view.dom.dispatchEvent(new CustomEvent('notes-reveal-section', { detail: at }));
    const frame = requestAnimationFrame(() => {
      const current = view.dom.querySelector('.find-current');
      const panelBottom = panel.current?.getBoundingClientRect().bottom;
      if (!current || !panelBottom) return;
      const box = current.getBoundingClientRect();
      const bottom = (window.visualViewport?.height ?? innerHeight) - 36;
      if (box.top < panelBottom + 8 || box.bottom > bottom) {
        window.scrollBy({ top: box.top - (bottom + panelBottom) / 2, behavior: 'instant' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [view, results, expanded, count, index]);

  function keydown(event: KeyboardEvent<HTMLInputElement>, replace = false) {
    if (event.nativeEvent.isComposing || event.key !== 'Enter') return;
    event.preventDefault();
    if (replace) replaceMatches(view, replacement, event.ctrlKey || event.metaKey);
    else find(view, { step: event.shiftKey ? -1 : 1 });
  }
  function tool(label: string, Icon: typeof X, action: () => void, disabled = false) {
    return <Button aria-label={t(label)} title={t(label)} disabled={disabled}
      onMouseDown={event => event.preventDefault()} onClick={action}><Icon size={16} aria-hidden /></Button>;
  }
  return <div ref={panel} className="find-in-note" role="search" aria-label={t("Znajdź w notatce")}>
    <div>
      {canEdit ? tool('Znajdź i zamień', expanded ? ChevronDown : ChevronRight, () => setExpanded(!expanded)) : <Search size={16} aria-hidden />}
      <input ref={input} placeholder={t("Znajdź w notatce")} aria-label={t("Znajdź w notatce")}
        enterKeyHint="search" autoComplete="off" spellCheck={false} value={query} onKeyDown={event => keydown(event)}
        onChange={event => find(view, { query: event.currentTarget.value })} />
      {query && <output aria-live="polite">{count ? (index + 1) + ' / ' + count : '0'}</output>}
      {tool('Poprzedni wynik', ArrowUp, () => find(view, { step: -1 }), !count)}
      {tool('Następny wynik', ArrowDown, () => find(view, { step: 1 }), !count)}
      {tool('Zamknij', X, close)}
    </div>
    {canEdit && expanded && <div>
      <input placeholder={t("Zamień na…")} aria-label={t("Zamień na…")} value={replacement} autoComplete="off"
        onChange={event => setReplacement(event.currentTarget.value)} onKeyDown={event => keydown(event, true)} />
      {tool('Zamień', Replace, () => replaceMatches(view, replacement, false), !count)}
      {tool('Zamień wszystko', ReplaceAll, () => replaceMatches(view, replacement, true), !count)}
    </div>}
  </div>;
}

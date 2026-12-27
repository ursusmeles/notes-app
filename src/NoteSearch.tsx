import { prepareHeaders, rankNotes, type Page } from './rankNotes';
import { cleanText } from './searchText';
import { currentLanguage, t } from './language';
import { ArrowUpRight, Search, Terminal, X } from 'lucide-react';
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { matchRanges, recentSearchResults, searchQuery, type SearchResult, type useSearchIndex } from './searchIndex';
import { Button, closeOnBackdrop, modalFade, useModal } from './ui';
import './search.css';

export function SearchTrigger({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <Button className="note-row search-trigger" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"
    disabled={disabled} onClick={onClick}>
    <Search size={16} aria-hidden="true" />
    <span>{t("Szukaj...")}</span>
    <kbd aria-hidden="true">Ctrl+K</kbd>
  </Button>;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const ranges = matchRanges(text, query);
  if (!ranges.length) return text;
  return <>
    {ranges.map(({ start, end }, index) => <Fragment key={start}>
      {text.slice(ranges[index - 1]?.end ?? 0, start)}<mark>{text.slice(start, end)}</mark>
    </Fragment>)}
    {text.slice(ranges.at(-1)!.end)}
  </>;
}

export function NotePreview({ result: { note, title, excerpt, location }, query = '' }: { result: SearchResult; query?: string }) {
  return <span className="search-result-face">
    <NoteIcon value={noteIcon(note)} size={17} />
    <span className="search-result-copy">
      <span className="search-result-title"><strong><Highlight text={title} query={query} /></strong>{location && <small>{location}</small>}</span>
      {excerpt && <span className="search-excerpt"><Highlight text={excerpt} query={query} /></span>}
    </span>
    <ArrowUpRight size={14} className="search-result-arrow" aria-hidden="true" />
  </span>;
}

let querySequence = 0;
export type SearchPosition = { text: string; selected: string; scroll: number; limit: number };
type SearchProps = { commands: {label:string;run:()=>void}[]; commandMode:boolean; quick:boolean; restore?: SearchPosition; index: ReturnType<typeof useSearchIndex>; archiveIds: Set<string>; notes: Note[]; draft?: Note; recentIds: string[]; onOpen: (note: Note, position: SearchPosition, query?: string) => Promise<boolean>; onClose: () => void };

function SearchContents({ commands, commandMode, quick, restore, index, archiveIds, notes, draft, recentIds, onOpen, onClose }: SearchProps) {
  const [text, setText] = useState(restore?.text ?? (commandMode ? '>' : ''));
  const [highlighted, setHighlighted] = useState(restore?.selected);
  const [opening, setOpening] = useState<string>();
  const [openFailed, setOpenFailed] = useState(false);
  const resultsId = useId();
  const resultList = useRef<HTMLUListElement>(null);
  const query = searchQuery(text);
  const palette = query.startsWith('>');
  const filtered = palette ? commands.filter(c => searchQuery(c.label).includes(query.slice(1).trim())) : [];
  const [picked,setPicked] = useState(0);
  const ready = !palette && !quick && Array.from(query.replace(/ /g, '')).length >= 3;
  const searching = ready ? query : '';
  const language = currentLanguage();
  const library = useMemo(() => draft ? notes.map(note => note.id === draft.id ? draft : note) : notes, [notes, draft]);
  const [limit, setLimit] = useState(restore?.limit ?? 30);
  const byId = useMemo(() => new Map(library.map(note => [note.id, note])), [library]);
  const headers = useMemo(() => library.map(note => ({
    id: note.id, title: cleanText(noteTitle(note)), updatedAt: note.updatedAt,
  })), [library, language]);
  const [page, setPage] = useState<Page & { query: string; version: number }>();
  // Quick switch only needs titles. It can start immediately, including while
  // a cold worker is still opening its body cache.
  const localHeaders = useMemo(() => quick || index.thread === null ? prepareHeaders(headers) : [],
    [headers, quick, index.thread]);
  const quickPage = useMemo(() => quick && query && !palette ? rankNotes(localHeaders, query, null, limit) : undefined,
    [quick, query, palette, localHeaders, limit]);
  useEffect(() => { if (!quick) index.thread?.postMessage({ headers }); }, [headers, index.thread, quick]);
  useEffect(() => {
    if (!searching) return;
    const thread = index.thread;
    const version = index.version;
    if (thread === undefined) return;
    if (!thread) {
      setPage({ query: searching, version, ...rankNotes(localHeaders, searching, index.entries, limit) });
      return;
    }
    const request = String(++querySequence);
    const receive = (event: MessageEvent<{request: string; page: Page}>) => {
      if (event.data.request === request) setPage({ ...event.data.page, version, query: searching });
    };
    thread.addEventListener('message', receive);
    thread.postMessage({ request, query: searching, limit });
    return () => thread.removeEventListener('message', receive);
  }, [headers, localHeaders, index.thread, index.version, searching, limit]);
  const pending = !!searching && (page?.query !== searching || page.version !== index.version);
  const hits = quickPage ?? (page?.query === searching ? page : undefined);
  const results = useMemo(() => {
    const matches = searching || quickPage ? (hits?.hits ?? []).flatMap(hit => {
      const note = byId.get(hit.id);
      return note ? [{note, title: hit.title, excerpt: hit.excerpt, repeated: hit.repeated}] : [];
    }) : recentSearchResults(byId, recentIds, index.entries).map(item => ({...item, repeated: false}));
    return matches.map(hit => {
      const parent = byId.get(hit.note.parentId ?? '');
      const duplicate = hit.repeated || (!searching && !quickPage && matches.some(other => other !== hit && other.title === hit.title));
      const location = [archiveIds.has(hit.note.id) && t("Archiwum"), duplicate && (parent ? noteTitle(parent) : 'Notes')]
        .filter(Boolean).join(' / ');
      return { ...hit, location };
    });
  }, [byId, quickPage, searching, hits, recentIds, language, index.version, archiveIds]);
  const total = hits?.total ?? results.length;
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (!restored.current && restore && !index.indexing && !pending && resultList.current && results.length) {
      resultList.current.scrollTop = restore.scroll;
      restored.current = true;
    }
  }, [restore, index.indexing, pending, results]);
  const active = results.findIndex(({ note }) => note.id === highlighted);
  const activeIndex = Math.max(0, active);
  const activeResult = results[activeIndex];
  const optionId = (id: string) => resultsId + '-' + id;

  async function pick(note: Note) {
    if (opening) return;
    setOpenFailed(false);
    setOpening(note.id);
    try {
      if (await onOpen(note, { text, selected: note.id, scroll: resultList.current?.scrollTop ?? 0, limit }, searching && !searchQuery(noteTitle(note)).includes(searching) ? searching : undefined)) return;
    } catch (error) {
      console.error(error);
    }
    setOpening(undefined);
    setOpenFailed(true);
  }

  const pendingIndex = useRef<number | null>(null);
  useLayoutEffect(() => {
    const next = pendingIndex.current;
    if (next === null || !results[next]) return;
    pendingIndex.current = null;
    setHighlighted(results[next].note.id);
    resultList.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  }, [results]);
  function run(i:number) {
    const command = filtered[i];
    if (!command) return;
    onClose();
    requestAnimationFrame(command.run);
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (palette && !event.nativeEvent.isComposing) {
      if (event.key === 'Enter') { event.preventDefault(); run(picked); }
      if (filtered.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const i = (picked + filtered.length + (event.key === 'ArrowDown' ? 1 : -1)) % filtered.length;
        setPicked(i);
        document.getElementById(optionId('cmd'+i))?.scrollIntoView({block:'nearest'});
      }
      return;
    }
    if (event.nativeEvent.isComposing || !activeResult || opening) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void pick(activeResult.note);
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const next = (activeIndex + direction + total) % total;
      if (next >= results.length) {
        pendingIndex.current = next;
        setLimit(next + 30);
        return;
      }
      setHighlighted(results[next]?.note.id);
      setLimit(last => Math.max(last, next + 1));
      requestAnimationFrame(() => resultList.current?.children[next]?.scrollIntoView({ block: 'nearest' }));
    }
  }

  const emptyLabel = ready || quick && query ? t("Brak wyników.") : query ? t("Wpisz co najmniej 3 znaki.") : t("Brak ostatnio otwieranych notatek.");
  return <>
    <header className="search-field">
      <Button className="palette-trigger" aria-label={t("Polecenia")} aria-pressed={palette}
        title={t("Polecenia") + ' · Ctrl+Shift+P'} onMouseDown={event=>event.preventDefault()}
        onClick={event => {
          setPicked(0);
          setText(palette ? '' : '>');
          event.currentTarget.parentElement?.querySelector('input')?.focus();
        }}>{palette ? <Search size={18}/> : <Terminal size={18}/>}</Button>
      <input type="search" role="combobox" aria-label={t("Szukaj w notatkach")} placeholder={quick ? t("Przełącz notatkę…") : t("Szukaj...")}
        aria-autocomplete="list" aria-expanded={palette ? filtered.length > 0 : results.length > 0} aria-controls={resultsId}
        aria-activedescendant={palette ? (filtered[picked] ? optionId('cmd'+picked) : undefined) : activeResult ? optionId(activeResult.note.id) : undefined}
        value={text} readOnly={opening !== undefined} autoComplete="off" autoCapitalize="none" spellCheck={false}
        onChange={event => {
          pendingIndex.current = null;
          setPicked(0);
          setText(event.currentTarget.value);
          setHighlighted(undefined);
          setLimit(30);
          setOpenFailed(false);
          if (resultList.current) resultList.current.scrollTop = 0;
        }} onKeyDown={navigate} />
      <Button className="icon-button search-close" aria-label={t("Zamknij wyszukiwanie")} onClick={onClose}><X size={18} aria-hidden="true" /></Button>
    </header>
    {palette ? <>
      <p className="search-caption">{t("Polecenia")}</p>
      <ul className="search-results palette-list" id={resultsId} role="listbox">
        {filtered.map((command,i) => <li role="option" aria-selected={picked===i} id={optionId('cmd'+i)}
          key={command.label} onMouseDown={e=>e.preventDefault()} onMouseMove={()=>setPicked(i)} onClick={()=>run(i)}>
          <span>{command.label}</span><kbd>↵</kbd></li>)}
      </ul>
      {!filtered.length && <p className="search-empty">{t("Brak wyników.")}</p>}
    </> : <>
    {openFailed && <p className="search-empty search-error" role="alert">{t("Nie udało się otworzyć notatki. Spróbuj ponownie.")}</p>}
    {!ready && (!quick || !query) && results.length > 0 && <p className="search-caption">{t("Ostatnio otwierane")}</p>}
    <ul className="search-results" role="listbox" aria-label={query ? t("Wyniki wyszukiwania") : t("Ostatnio otwierane notatki")}
      id={resultsId} ref={resultList} hidden={!results.length} aria-busy={opening !== undefined || index.indexing || pending}
      onScroll={({ currentTarget: el }) => {
        if (limit < total && el.scrollTop + el.clientHeight >= el.scrollHeight - 160) setLimit(last => last + 30);
      }}>
      {results.slice(0, Math.max(activeIndex + 1, limit)).map((result, index) => {
        const { note } = result;
        return (
          <li key={note.id} data-search-id={note.id} id={optionId(note.id)} role="option" aria-setsize={total} aria-posinset={index+1} aria-selected={index === activeIndex} data-opening={opening === note.id || undefined}
            className="search-result" onMouseDown={event => event.preventDefault()}
            onPointerMove={event => { if (event.pointerType === 'mouse') setHighlighted(note.id); }} onClick={() => void pick(note)}>
            <NotePreview result={result} query={quick ? query : searching} />
          </li>
        );
      })}
    </ul>
    {!results.length && !pending && !index.indexing && <p className="search-empty" role="status">{emptyLabel}</p>}
    </>}
  </>;
}

export function NoteSearch({ open, session, ...props }: SearchProps & { open: boolean; session: number }) {
  const dialog = useModal(open);
  const [mounted, setMounted] = useState(open);
  useLayoutEffect(() => {
    if (open) { setMounted(true); return; }
    if (!mounted) return;
    const fade = dialog.current && modalFade(dialog.current);
    if (!fade) { setMounted(false); return; }
    let live = true;
    const finish = () => { if (live) setMounted(false); };
    void fade.finished.then(finish, finish);
    return () => { live = false; };
  }, [open, mounted, dialog]);
  useLayoutEffect(() => {
    if (open && props.restore) {
      dialog.current?.querySelector<HTMLButtonElement>('.search-close')?.focus({ preventScroll: true });
    } else if (open) dialog.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [open, dialog]);

  useEffect(() => {
    const panel = dialog.current;
    const viewport = window.visualViewport;
    if (!open || !panel || !viewport) return;
    function fit() {
      if (!panel || !viewport) return;
      const top = viewport.scale === 1 ? Math.max(0, viewport.offsetTop) : 0;
      const bottom = viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - top) : 0;
      panel.style.setProperty('--search-inset-top', `${top}px`);
      panel.style.setProperty('--search-inset-bottom', `${bottom}px`);
    }
    fit();
    viewport.addEventListener('resize', fit, { passive: true });
    viewport.addEventListener('scroll', fit, { passive: true });
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, [open, dialog]);

  return <dialog ref={dialog} className="search-dialog" aria-label={t("Wyszukiwanie notatek")}
    onCancel={event => { event.preventDefault(); props.onClose(); }}
    onClick={event => closeOnBackdrop(event, props.onClose)}>
    {(open || mounted) && <SearchContents key={session} {...props} />}
  </dialog>;
}

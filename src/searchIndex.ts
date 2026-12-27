import { useEffect, useRef, useState } from 'react';
import { noteTitle, type Note } from './noteModel';
import { searchBodies } from './notes';
import type { Entry } from './searchCache';
import { excerpt } from './rankNotes';

export { searchQuery, matchRanges } from './searchText';

export type SearchResult = { note: Note; title: string; excerpt: string; location?: string };

export function useSearchIndex(notebook: string, notes: Note[], recent: string[], visible: boolean, draft?: Note, loaded = true) {
  const entries = useRef(new Map<string, Entry>());
  const generation = useRef(0);
  // Recency orders the next batch queue. Opening a note must not cancel
  // a worker batch already in flight and restart indexing the same library.
  const recents = useRef(recent);
  recents.current = recent;
  const watching = useRef(visible);
  watching.current = visible;
  // undefined while opening, null only when module workers are unavailable.
  const [thread, setThread] = useState<Worker | null>();
  const [version, advance] = useState(0);
  const indexing = useRef(true);
  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./indexWorker.ts', import.meta.url), { type: 'module' });
    } catch { setThread(null); return; }
    worker.onerror = () => {
      entries.current.clear();
      worker.terminate();
      setThread(null);
    };
    worker.onmessage = ({ data }) => {
      if (!data.cached) return;
      for (const entry of data.cached) entries.current.set(entry.id, entry);
      setThread(worker);
    };
    worker.postMessage({ notebook });
    return () => { worker.terminate(); entries.current.clear(); };
  }, [notebook]);
  useEffect(() => {
    if (thread === undefined || !loaded) return;
    const batchId = ++generation.current;
    const index = entries.current;
    const library = new Map(notes.map(n => [n.id, n]));
    if (draft) library.set(draft.id, draft);
    const removed = [...index.keys()].filter(id => !library.has(id));
    for (const id of removed) index.delete(id);
    if (removed.length) thread?.postMessage({ removed });
    for (const [id, entry] of index) if (library.get(id)?.updatedAt !== entry.updatedAt) index.delete(id);
    const priority = new Set([draft?.id, ...recents.current]);
    const first: Note[] = [], rest: Note[] = [];
    for (const note of library.values()) {
      if (note !== draft && index.get(note.id)?.updatedAt === note.updatedAt) continue;
      (priority.has(note.id) ? first : rest).push(note);
    }
    const queue = first.concat(rest);
    indexing.current = queue.length > 0;
    if (watching.current) advance(n => n + 1);
    let live = true;
    let timer: number;
    let start = 0, lastProgress = 0, retrying = false;
    const batchSize = thread ? 32 : 8;
    // Index every batch immediately, but avoid rebuilding an open task list
    // or re-running a search for each small batch on a cold library.
    function next() {
      const now = performance.now();
      if (watching.current && start < queue.length && now - lastProgress >= 100) {
        advance(value => value + 1);
        lastProgress = now;
      }
      timer = window.setTimeout(batch, 0);
    }
    async function batch() {
      if (start >= queue.length) {
        if (indexing.current) advance(value => value + 1);
        indexing.current = false;
        return;
      }
      indexing.current = true;
      const slice = queue.slice(start, start + batchSize);
      start += slice.length;
      try {
        const full = await searchBodies(notebook, slice);
        if (!live) return;
        if (thread) {
          thread.postMessage({ generation: batchId, notes: full, transient: draft?.id });
        } else {
          // A WebView without module workers still supports offline text search.
          const { indexMarkdown } = await import('./indexMarkdown');
          if (!live) return;
          for (const note of full) index.set(note.id, indexMarkdown(note));
          next();
        }
        retrying = false;
      } catch (error) {
        if (!live) return;
        // A transient read error used to silently drop the entire batch.
        // Retry once, then let later notes continue if the provider is down.
        if (retrying) console.error(error);
        else start -= slice.length;
        retrying = !retrying;
        timer = window.setTimeout(batch, 20);
      }
    }
    const indexed = (event: MessageEvent<{generation: number; results: Entry[]}>) => {
      if (event.data.generation !== batchId) return;
      for (const entry of event.data.results) {
        if (library.get(entry.id)?.updatedAt === entry.updatedAt) index.set(entry.id, entry);
      }
      next();
    };
    thread?.addEventListener('message', indexed);
    timer = window.setTimeout(batch, 0);
    return () => {
      live = false;
      clearTimeout(timer);
      thread?.removeEventListener('message', indexed);
      if (draft && index.get(draft.id)?.updatedAt === draft.updatedAt) index.delete(draft.id);
    };
  }, [notebook, notes, draft, loaded, thread]);
  return { entries: entries.current, version, indexing: thread === undefined || indexing.current, thread };
}

export function recentSearchResults(notes: Note[] | Map<string, Note>, recentIds: string[], index: Map<string, Entry>): SearchResult[] {
  const notesById = Array.isArray(notes) ? new Map(notes.map(note => [note.id, note])) : notes;
  return recentIds.flatMap(id => {
    const note = notesById.get(id);
    if (!note) return [];
    return [{ note, title: noteTitle(note), excerpt: excerpt(index.get(id)?.updatedAt === note.updatedAt ? index.get(id)!.display : '') }];
  });
}

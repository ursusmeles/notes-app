import { connectLive, showNote } from './live';
import { useEffect, useRef } from 'react';
import { libraryHeaders, notebookStorageKey, subscribeChanges } from './notes';
import type { Note } from './noteModel';
import type { Notebook } from './notebooks';

export function useNotebookSync(notebookId: string, config: Notebook['connection'], editId: string | null,
  name: string | null, room: string | null, runSync: () => Promise<boolean>, changed: (ids: string[], updates: Note[]) => void) {
  const callbacks = useRef({ runSync, changed });
  callbacks.current = { runSync, changed };
  useEffect(() => {
    if (!editId || !navigator.locks) return;
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    void navigator.locks.request(notebookStorageKey(notebookId, 'notes-edit-' + editId), { mode: 'shared' }, () => hold);
    return release;
  }, [editId, notebookId]);
  useEffect(() => {
    if (!config || name === null) return;
    showNote(room);
    return () => showNote(null);
  }, [room, name, config?.workspace]);
  useEffect(() => {
    let live = true;
    let timer = 0;
    const run = () => { if (!document.hidden) void callbacks.current.runSync(); };
    const soon = () => {
      if (timer && name !== null) return;
      clearTimeout(timer);
      timer = window.setTimeout(() => { timer = 0; run(); }, name === null ? 900 : 120);
    };
    const close = config && name !== null ? connectLive(notebookId, config, name, soon) : undefined;
    const onSaved = (event: Event) => { if ((event as CustomEvent<string>).detail === notebookId) soon(); };
    const stop = subscribeChanges(notebookId, ids => {
      if (!ids.length) return;
      void libraryHeaders(notebookId, ids).then(updates => {
        if (live) callbacks.current.changed(ids, updates);
      }).catch(console.error);
    });
    soon();
    const poll = window.setInterval(run, 15000);
    window.addEventListener('notes-saved', onSaved);
    window.addEventListener('online', soon);
    document.addEventListener('visibilitychange', soon);
    return () => {
      live = false;
      close?.();
      clearTimeout(timer); clearInterval(poll);
      window.removeEventListener('notes-saved', onSaved);
      stop();
      window.removeEventListener('online', soon);
      document.removeEventListener('visibilitychange', soon);
    };
  }, [notebookId, config?.server, config?.token, config?.workspace, name]);
}

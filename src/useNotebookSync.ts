import { connectLive, showNote } from './live';
import { useEffect, useRef, useState } from 'react';
import { libraryHeaders, notebookStorageKey, subscribeChanges } from './notes';
import type { Note } from './noteModel';
import { refreshNotebook, type Notebook } from './notebooks';
import { sync } from './sync';
import { syncQueue } from './syncQueue';
import { t } from './language';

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

// The screen is keyed by notebook. Read fresh connection and editor state
// when queued work starts, including after a collaborator changes a setting.
export function useSyncRunner(notebook: Notebook | undefined, apply: Parameters<typeof sync>[2],
  editing: Parameters<typeof sync>[3], canReceive: Parameters<typeof sync>[4]) {
  const current = useRef({ notebook, apply, editing, canReceive });
  current.current = { notebook, apply, editing, canReceive };
  const lastRefresh = useRef(0);
  const retry = useRef(0);
  const disposed = useRef(false);
  const [syncStatus, setStatus] = useState('');
  const [lastSyncedAt, setLast] = useState<number>();
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    disposed.current = false;
    return () => { disposed.current = true; clearTimeout(retry.current); };
  }, []);

  const [runSync] = useState(() => syncQueue(async (): Promise<boolean> => {
    const { notebook: book, apply, editing, canReceive } = current.current;
    if (!book?.connection || disposed.current) return false;
    if (Date.now() - lastRefresh.current > 30_000) {
      lastRefresh.current = Date.now();
      void refreshNotebook(book, () => !disposed.current && current.current.notebook === book).catch(() => {});
    }
    // A quick background round trip should not flash the busy state or
    // cause two extra renders of the notebook on every remote keystroke.
    const indicator = window.setTimeout(() => setSyncing(true), 250);
    try {
      const synced = await sync(book.id, book.connection, apply, editing, canReceive, () => {
        if (disposed.current) return;
        clearTimeout(retry.current);
        retry.current = window.setTimeout(() => void runSync(), 500);
      });
      if (synced) {
        setStatus('');
        setLast(Math.floor(Date.now() / 60_000) * 60_000);
      }
      return synced;
    } catch (error) {
      setStatus(error instanceof Error && !(error instanceof TypeError) && error.name !== 'TimeoutError'
        ? error.message : t("Brak połączenia. Notes ponowi synchronizację."));
      return false;
    } finally {
      clearTimeout(indicator);
      setSyncing(false);
    }
  }));
  return { runSync, syncing, syncStatus, syncError: !!syncStatus, lastSyncedAt };
}

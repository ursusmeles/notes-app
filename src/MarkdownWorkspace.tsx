import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { FolderOpen, RefreshCw, Unplug } from 'lucide-react';
import { chooseFolder, forgetFolder, openFolder, supportsFolders } from './folderAccess';
import { syncFolder } from './markdownFolder';
import { readRegistry, registryKey } from './notebooks';
import { sync } from './sync';
import { Button } from './ui';
import { t } from './language';

type Status = 'off' | 'access' | 'busy' | 'ready' | 'error';
type Controls = {
  status: Status; count: number; conflicts: boolean;
  connect: () => void; disconnect: () => void; scan: () => void;
};
const Context = createContext<Controls | null>(null);
const lock = 'notes-markdown-folder';
const signal = 'notes-folder-settings';

export function MarkdownWorkspace({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('off');
  const [count, setCount] = useState(0);
  const [conflicts, setConflicts] = useState(false);
  const run = useRef(() => {});

  useEffect(() => {
    if (!supportsFolders) return;
    let live = true;
    let connected = false;
    let busy = false;
    let queued = false;
    let timer: number;
    let lastRemote = 0;
    const soon = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void scan(), 1000);
    };
    async function scan(manual = false) {
      if (!live || (!manual && document.hidden)) return;
      if (busy) { queued = true; return; }
      busy = true;
      if (manual) { setStatus('busy'); setConflicts(false); }
      try {
        await navigator.locks.request(lock, async () => {
          if (!live) return;
          const root = await openFolder();
          connected = !!root;
          if (!root) { setStatus('off'); return; }
          const { notebooks, activeId } = readRegistry();
          const pollRemote = Date.now() - lastRemote > 60000;
          if (pollRemote) lastRemote = Date.now();
          let total = 0, errors = 0;
          for (const notebook of notebooks) {
            if (!live) return;
            try {
              const result = await syncFolder(root, notebook, manual);
              total += result.count;
              errors += result.errors;
              if (result.conflicts) setConflicts(true);
              // The active notebook already has its own server sync loop.
              if (notebook.id !== activeId && notebook.connection && (pollRemote || result.changed || manual)) {
                void sync(notebook.id, notebook.connection, () => {
                  if (live) soon();
                }, () => null).catch(() => { /* Keep dirty edits for the next online pass. */ });
              }
            } catch { errors++; }
          }
          if (live) {
            setCount(total);
            setStatus(errors ? 'error' : 'ready');
          }
        });
      } catch {
        connected = false;
        if (live) setStatus('access');
      } finally {
        busy = false;
        if (queued && live) { queued = false; soon(); }
      }
    }
    run.current = () => void scan(true);
    function saved() { if (connected) soon(); }
    function settingsChanged(event: StorageEvent) {
      if (event.key === signal || event.key === registryKey) soon();
    }
    const interval = window.setInterval(() => { if (connected && !busy) void scan(); }, 6000);
    window.addEventListener('notes-saved', saved);
    window.addEventListener(registryKey, saved);
    window.addEventListener('focus', soon);
    window.addEventListener('storage', settingsChanged);
    document.addEventListener('visibilitychange', soon);
    void scan();
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('notes-saved', saved);
      window.removeEventListener(registryKey, saved);
      window.removeEventListener('focus', soon);
      window.removeEventListener('storage', settingsChanged);
      document.removeEventListener('visibilitychange', soon);
    };
  }, []);

  async function configure(connect: boolean) {
    const previous = status;
    setStatus('busy');
    try {
      if (connect) {
        if (!await chooseFolder()) { setStatus(previous); return; }
      } else {
        await navigator.locks.request(lock, forgetFolder);
      }
      localStorage.setItem(signal, crypto.randomUUID());
      run.current();
    } catch (error) {
      setStatus(error instanceof DOMException && error.name === 'AbortError' ? previous : 'access');
    }
  }

  return <Context.Provider value={!supportsFolders ? null : { status, count, conflicts, scan: () => run.current(),
    connect: () => void configure(true), disconnect: () => void configure(false) }}>
    {children}
  </Context.Provider>;
}

export function MarkdownControls() {
  const controls = useContext(Context);
  if (!controls) return null;
  const { status, count, conflicts, connect, disconnect, scan } = controls;
  const setup = status === 'off' || status === 'access';
  const hint = status === 'off' ? t("Wszystkie notesy jako zwykłe pliki tekstowe. Wybierz pusty folder.")
    : status === 'access' ? t("Zezwól na dostęp do folderu.")
    : status === 'busy' ? t("Synchronizuję pliki…")
    : status === 'error' ? t("Niektóre pliki wymagają sprawdzenia.")
    : conflicts ? t("Zachowano obie wersje.") : t("Pliki na tym urządzeniu · {0}", count);
  return <div className="markdown-folder">
    <div><strong><FolderOpen aria-hidden="true" size={15} />{t("Folder Markdown")}</strong>
      <p className="notebook-status" role="status">{hint}</p></div>
    {setup ? <Button className="db-action" onClick={connect}>{t("Połącz folder")}</Button>
      : <Button className="db-square" disabled={status === 'busy'} aria-label={t("Synchronizuj pliki")} title={t("Synchronizuj pliki")} onClick={scan}>
        <RefreshCw size={15} aria-hidden="true" /></Button>}
    {status !== 'off' && <Button className="db-square" disabled={status === 'busy'}
      aria-label={t("Odłącz folder")} title={t("Odłącz folder")} onClick={disconnect}>
      <Unplug size={15} aria-hidden="true" /></Button>}
  </div>;
}

import { ArrowUpRight, Download, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { DatabaseDialog } from '../DatabaseCells';
import { Button } from '../ui';
import { t } from '../language';
import { exportNotebook } from '../notebookFiles';
import { changeMarkdown, initializeNotebook, listNotes, notebookStorageKey } from '../notes';
import type { Note } from '../noteModel';
import { checkpoint, discardSample } from '../browserStore';
import { discardSampleFiles } from '../attachments';
import { cacheText } from '../searchCache';
import { demoLinks, gettingStarted, originalGuide, sampleNotes } from './sample';
import './demo.css';

const key = 'notes-demo-copy';
const uneditedGuide = (note: Note) => note.title === 'Getting started' && note.markdown === originalGuide;
const valid = (id: string | null): id is string => !!id && /^demo-[a-f0-9-]{36}$/.test(id);

// Publish the new ID only after the whole notebook has been written. A stale
// tab can never overwrite the new copy, even if it is still flushing edits.
async function install(previous?: string) {
  async function seed() {
    const current = localStorage.getItem(key);
    // A null checkpoint means a local notebook, including a deliberately empty one.
    if (valid(current) && current !== previous && await checkpoint(current) !== undefined) {
      // Only upgrade a pristine copy of the bundled guide. Recheck under the write lock.
      const [guide] = await listNotes(current, ['start']);
      if (guide && uneditedGuide(guide)) {
        await changeMarkdown(current, guide.id, note =>
          uneditedGuide(note) ? { ...note, markdown: gettingStarted } : note);
      }
      return current;
    }
    const id = 'demo-' + crypto.randomUUID();
    await initializeNotebook(id, await sampleNotes());
    const set = (name: string, value: unknown) =>
      localStorage.setItem(notebookStorageKey(id, name), JSON.stringify(value));
    try {
      set('notes-sidebar-collapsed', ['atlas', 'gear']);
      set('notes-desktop-tabs', { tabs: ['light', 'atlas', 'journal'].map(target => ({ id: target, target })), active: 'light' });
      localStorage.setItem(key, id);
    } catch (error) {
      await discardSample(id);
      throw error;
    }
    if (previous && valid(previous)) {
      for (const name of Object.keys(localStorage)) {
        if (name.endsWith(':' + previous)) localStorage.removeItem(name);
      }
      await Promise.allSettled([discardSample(previous), discardSampleFiles(previous), cacheText(previous, [], 'all')]);
    }
    return id;
  }
  return navigator.locks ? navigator.locks.request(key, seed) : seed();
}

export async function openDemo() {
  const id = await install();
  const notebook = { id, name: 'Light in the Tatras' };
  const refresh = () => {
    if (localStorage.getItem(key) === id) return;
    history.replaceState(null, '', location.pathname + location.search);
    location.reload();
  };
  window.addEventListener('storage', event => { if (event.key === key) refresh(); });
  window.addEventListener('pageshow', refresh);

  function Options({ close }: { close: () => void }) {
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    async function run(reset: boolean) {
      setBusy(true);
      setFailed(false);
      try {
        if (reset) {
          await install(id);
          refresh();
        } else {
          await exportNotebook(notebook);
          close();
        }
      } catch {
        setFailed(true);
        setBusy(false);
      }
    }
    return <DatabaseDialog label={confirm ? t("Przywrócić przykładowy notes?") : t("Przykładowy notes")}
      onClose={() => { if (!busy) close(); }}>
      <div className="db-form">
        <p className="notebook-status">{confirm
          ? t("Twoje zmiany w tym notesie zostaną usunięte ze wszystkich kart tej przeglądarki.")
          : t("Zmiany zostają w tej przeglądarce. Wyeksportowany notes możesz zaimportować w aplikacji na Androida lub na własnym serwerze.")}</p>
        {failed && <p role="alert">{t("Nie udało się wykonać tej czynności. Spróbuj ponownie.")}</p>}
        {confirm ? <footer className="db-dialog-actions">
          <Button className="db-action" disabled={busy} onClick={() => setConfirm(false)}>{t("Anuluj")}</Button>
          <Button className="db-action db-danger" disabled={busy} onClick={() => void run(true)}>{t("Zresetuj")}</Button>
        </footer> : <div className="notebook-controls">
          <Button className="db-action" disabled={busy} onClick={() => void run(false)}><Download size={15}/>{t("Eksportuj notes")}</Button>
          <Button className="db-action" disabled={busy} onClick={() => setConfirm(true)}><RotateCcw size={15}/>{t("Przywróć przykładowy notes")}</Button>
        </div>}
        {!confirm && <nav className="demo-links" aria-label={t("Pobierz i uruchom Notes")}>
          {[[demoLinks.apk, t("Android APK")], [demoLinks.sync, t("Synchronizacja na własnym serwerze")], [demoLinks.repository, 'GitHub']].map(([href, label]) =>
            <a key={href} href={href} target="_blank" rel="noopener noreferrer">{label}<ArrowUpRight size={14} aria-hidden="true" /></a>)}
        </nav>}
      </div>
    </DatabaseDialog>;
  }
  return { notebook, Options };
}

export type Demo = Awaited<ReturnType<typeof openDemo>>;

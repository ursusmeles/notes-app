import { LiveControls } from './LiveControls';
import { t } from './language';
import { Clipboard } from '@capacitor/clipboard';
import { BookOpen, Check, Download, Ellipsis, FolderOpen, KeyRound, Plus, Shield, Upload } from 'lucide-react';
import { useState } from 'react';
import type { NotebookArchive } from '../shared/notebookArchive.mjs';
import { DatabaseDialog } from './DatabaseCells';
import { canImportFolder, folderLock, pickImportDirectory } from './folderAccess';
import { MarkdownControls } from './MarkdownWorkspace';
import { NotebookAccessPanel } from './NotebookAccessPanel';
import { exportNotebook, readNotebookFile } from './notebookFiles';
import {
  createNotebook, defaultServer, importNotebook, joinNotebook, removeNotebook, renameNotebook, restoreLocalNotebook, selectNotebook, type Notebook,
} from './notebooks';
import { Button } from './ui';

async function pickPortableFolder() {
  // Opening the picker must happen during the user's click, before imports.
  const root = await pickImportDirectory();
  const { readPortableFolder } = await import('./portableFolder');
  return navigator.locks.request(folderLock, () => readPortableFolder(root));
}

type Panel = 'create' | 'join' | 'manage' | 'rename' | 'remove' | 'access' | 'export' | 'import' | null;

export function NotebookPicker({ notebooks, activeId, server, recoverable, syncStatus, syncError, onClose }: {
  notebooks: Notebook[]; activeId: string | null; server?: string; recoverable: Notebook[];
  syncStatus: string; syncError: boolean; onClose: () => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [targetId, setTargetId] = useState<string>();
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [address, setAddress] = useState(server ?? defaultServer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [backup, setBackup] = useState<{ archive: NotebookArchive; requestId: string }>();
  const [destination, setDestination] = useState<'local' | 'server'>('local');
  const [exportReady, setExportReady] = useState(false);
  const target = notebooks.find(n => n.id === targetId);

  function show(next: Panel) {
    setPanel(next);
    setCopied(false);
    setError('');
    setKey('');
    setAddress(server ?? defaultServer);
    setExportReady(false);
    if (next === 'import') { setBackup(undefined); setDestination('local'); setName(''); }
  }

  async function pickArchive(file: File | 'folder' | undefined) {
    setBackup(undefined);
    setError('');
    if (!file) return;
    setBusy(true);
    try {
      const archive = file === 'folder' ? await pickPortableFolder() : await readNotebookFile(file);
      setName(archive.name);
      setBackup({ archive, requestId: crypto.randomUUID() });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      setError(file === 'folder' ? t("Wybierz kompletny folder jednego notesu.") :
        cause instanceof Error && cause.message ? cause.message : t("Nie udało się otworzyć pliku notesu."));
    } finally { setBusy(false); }
  }

  async function saveArchive() {
    if (!target || busy) return;
    setError('');
    setExportReady(false);
    setBusy(true);
    try { setExportReady(await exportNotebook(target)); }
    catch (cause) {
      setError(cause instanceof Error && cause.name === 'Error' ? cause.message : t("Nie udało się wyeksportować notesu."));
    } finally { setBusy(false); }
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (panel === 'create') await createNotebook(name.trim(), key, address);
      if (panel === 'join') await joinNotebook(address, key);
      if (panel === 'import' && backup) {
        await importNotebook({ ...backup.archive, name: name.trim() }, backup.requestId, destination === 'server' ? key : '', address);
        onClose();
        return;
      }
      if (panel === 'rename' && target) await renameNotebook(target, name.trim());
      if (panel === 'remove' && target) removeNotebook(target.id);
      show(panel === 'rename' ? 'manage' : null);
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) && e.name !== 'TimeoutError'
        ? e.name === 'QuotaExceededError' ? t("Brakuje miejsca na notes w pamięci przeglądarki.") : e.message
        : t("Brak połączenia z serwerem notesów."));
    } finally { setBusy(false); }
  }

  async function copyKey() {
    if (!target?.shareKey) return;
    try { await Clipboard.write({ string: target.shareKey }); setCopied(true); setError(''); }
    catch { setError(t("Nie udało się skopiować klucza.")); }
  }

  const heading = panel === 'create' ? t("Nowy notes") : panel === 'join' ? t("Dołącz kluczem")
    : panel === 'rename' ? t("Zmień nazwę") : panel === 'remove' ? t("Usuń notes z listy")
    : panel === 'access' ? t("Dostęp i urządzenia") : panel === 'export' ? t("Eksportuj notes") : panel === 'import' ? t("Importuj notes")
    : panel === 'manage' && target ? target.name : t("Notesy");
  const failure = error && <p className="dialog-error" role="alert">{error}</p>;
  const showList = !panel || (panel !== 'create' && panel !== 'join' && panel !== 'import' && !target);
  const caption = showList && syncStatus && !syncError
    ? <p className="notebook-status db-dialog-caption" role="status">{syncStatus}</p> : undefined;
  return <DatabaseDialog className="notebook-dialog" label={heading} caption={caption} onClose={() => { if (!busy) onClose(); }}>
    {showList ? <div className="db-form">
      {notebooks.length > 0 && <ul className="notebook-list">
        {notebooks.map(notebook => <li key={notebook.id}>
          <Button className="notebook-choice" aria-current={notebook.id === activeId ? 'true' : undefined}
            onClick={() => { selectNotebook(notebook.id); onClose(); }}>
            <BookOpen size={16} aria-hidden="true" />
            <span>{notebook.name}<small>{notebook.connection?.workspace.slice(0, 8) ?? t("Lokalny")}</small></span>
            {notebook.id === activeId && <Check size={16} aria-hidden="true" />}
          </Button>
          <Button className="db-square" aria-label={t("Ustawienia notesu ") + notebook.name} onClick={() => {
            setTargetId(notebook.id);
            show('manage');
          }}><Ellipsis size={18} aria-hidden="true" /></Button>
        </li>)}
      </ul>}
      {syncStatus && syncError && <p className="dialog-error" role="status">{syncStatus}</p>}
      {recoverable.map(notebook => <Button key={notebook.id} className="db-action" onClick={() => restoreLocalNotebook(notebook.id)}>
        {t("Przywróć „{0}”", notebook.name)}
      </Button>)}
      {notebooks.length > 0 && <MarkdownControls />}
      <footer className="db-dialog-actions notebook-chooser-actions">
        <Button className="db-action" onClick={() => show('import')}><Upload size={15} aria-hidden="true" /> {t("Importuj")}</Button>
        <Button className="db-action" onClick={() => show('join')}><KeyRound size={15} aria-hidden="true" /> {t("Dołącz kluczem")}</Button>
        <Button className="db-action db-primary" onClick={() => { setName(''); show('create'); }}>
          <Plus size={15} aria-hidden="true" /> {t("Nowy notes")}
        </Button>
      </footer>
    </div> : panel === 'manage' && target ? <div className="db-form">
      {target.connection && <p className="notebook-status">ID <code>{target.connection.workspace}</code></p>}
      {failure}
      <div className="notebook-controls">
        {target.connection && <LiveControls key={target.id} id={target.id} />}
        {target.connection && <Button className="db-action" onClick={() => show('access')}>
          <Shield size={15} aria-hidden="true" /> {t("Dostęp i urządzenia")}
        </Button>}
        {target.shareKey && !target.deviceId && <Button className="db-action" onClick={() => void copyKey()}>
          <KeyRound size={15} aria-hidden="true" /> {t("Kopiuj klucz")}
        </Button>}
        {copied && <span className="notebook-status" role="status">{t("Skopiowano klucz.")}</span>}
        <Button className="db-action" onClick={() => show('export')}><Download size={15} aria-hidden="true" /> {t("Eksportuj notes")}</Button>
        <Button className="db-action" onClick={() => { setName(target.name); show('rename'); }}>{t("Zmień nazwę")}</Button>
        <Button className="db-action" onClick={() => show('remove')}>{t("Usuń z listy")}</Button>
      </div>
      <footer className="db-dialog-actions"><Button className="db-action" onClick={() => show(null)}>{t("Wróć")}</Button></footer>
    </div> : panel === 'access' && target ? <NotebookAccessPanel notebook={target} onBack={() => show('manage')} busy={busy} onBusy={setBusy} />
    : panel === 'export' && target ? <div className="db-form">
      <p className="notebook-status">{t("Plik zawiera treść i strukturę notesu „{0}” zapisane na tym urządzeniu.", target.name)}</p>
      <p className="notebook-status">{t("Przechowuj plik w zaufanym miejscu.")}</p>
      {failure}
      {exportReady && <p className="notebook-status" role="status">{t("Eksport gotowy.")}</p>}
      <footer className="db-dialog-actions">
        <Button className="db-action" disabled={busy} onClick={() => show('manage')}>{t("Wróć")}</Button>
        <Button className="db-action db-primary" disabled={busy} onClick={() => void saveArchive()}><Download size={15} aria-hidden="true" /> {t("Zapisz plik")}</Button>
      </footer>
    </div> : <form className="db-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      {panel === 'import' && <label>{t("Plik eksportu Notes")}
        <input type="file" accept=".json,application/json" disabled={busy} onChange={event => void pickArchive(event.target.files?.[0])} />
      </label>}
      {panel === 'import' && canImportFolder && <Button type="button" className="db-action" disabled={busy} onClick={() => void pickArchive('folder')}>
        <FolderOpen size={15} aria-hidden="true" /> {t("Folder Markdown")}
      </Button>}
      {(panel === 'create' || panel === 'rename' || panel === 'import' && backup) && <label>{t("Nazwa")}
        <input required maxLength={120} value={name} onChange={event => setName(event.target.value)} />
      </label>}
      {panel === 'import' && backup && <>
        <p className="notebook-status">{t("Zostanie utworzony nowy notes. Liczba notatek:")} {backup.archive.notes.length}.</p>
        <label>{t("Zapisz")}
          <select value={destination} onChange={event => setDestination(event.target.value === 'server' ? 'server' : 'local')}>
            <option value="local">{t("Na tym urządzeniu")}</option>
            <option value="server">{t("Na serwerze")}</option>
          </select>
        </label>
      </>}
      {(panel === 'join' || panel === 'create' || panel === 'import' && backup && destination === 'server') && <>
        <label>{t("Serwer HTTPS")}<input type="url" required autoCapitalize="none" spellCheck={false} value={address}
          placeholder="https://notes.example.org" onChange={event => setAddress(event.target.value)} /></label>
        <label>{panel === 'join' ? t("Klucz notesu") : t("Klucz właściciela serwera")}
          <input type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} required
            value={key} onChange={event => setKey(event.target.value)} />
        </label>
      </>}
      {panel === 'remove' && <p className="notebook-status">
        {t("„{0}” zniknie z listy na tym urządzeniu.", target?.name ?? '')} {target?.connection ? t("Możesz dołączyć ponownie tym samym kluczem.") : t("Możesz przywrócić go z listy notesów.")}
      </p>}
      {failure}
      <footer className="db-dialog-actions">
        <Button className="db-action" disabled={busy} onClick={() => show(panel === 'rename' || panel === 'remove' ? 'manage' : null)}>{t("Wróć")}</Button>
        <Button type="submit" className={panel === 'remove' ? 'db-action db-danger' : 'db-action db-primary'}
          disabled={busy || ((panel === 'create' || panel === 'rename') && !name.trim()) ||
            ((panel === 'join' || panel === 'create') && !key.trim()) ||
            (panel === 'import' && (!backup || !name.trim() || destination === 'server' && !key.trim()))}>
          {panel === 'join' ? t("Dołącz") : panel === 'create' ? t("Utwórz") : panel === 'remove' ? t("Usuń z listy") : panel === 'import' ? t("Importuj") : t("Zapisz")}
        </Button>
      </footer>
    </form>}
  </DatabaseDialog>;
}

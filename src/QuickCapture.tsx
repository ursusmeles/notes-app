import { t } from './language';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { BookOpen } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SharedCapture } from './captureModel';
import { DatabaseDialog } from './DatabaseCells';
import { selectNotebook, type Notebook } from './notebooks';
import { Button } from './ui';

const CaptureBridge = registerPlugin<{
  pending(): Promise<{ item?: SharedCapture }>;
  choose(options: { id: string; notebookId: string }): Promise<void>;
  finish(options: { id: string; notebookName?: string }): Promise<void>;
  addListener(event: 'capturePending', listener: () => void): Promise<PluginListenerHandle>;
}>('QuickCapture');

type CaptureProps = {
  notebooks: Notebook[];
  activeId?: string;
  onSave: (notebook: Notebook, capture: SharedCapture) => Promise<void>;
};

function CaptureDialog({ item, notebooks, activeId, onSave, onFinish }: CaptureProps & {
  item: SharedCapture;
  onFinish: (notebook?: Notebook) => Promise<void>;
}) {
  const [destination, setDestination] = useState(() => notebooks.find(notebook => notebook.id === item.notebookId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const saved = useRef(false);

  async function save(notebook: Notebook) {
    if (pending.current) return;
    pending.current = true;
    setDestination(notebook);
    setBusy(true);
    setError('');
    try {
      if (!saved.current) {
        await CaptureBridge.choose({ id: item.id, notebookId: notebook.id });
        await onSave(notebook, item);
        saved.current = true;
      }
      await onFinish(notebook);
    } catch (error) {
      console.error(error);
      setError(saved.current ? t("Nie udało się potwierdzić zapisu.") : t("Nie udało się zapisać treści."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const resume = useRef(() => {});
  resume.current = () => { if (destination) void save(destination); };
  useEffect(() => { resume.current(); }, []);

  async function cancel() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await onFinish(saved.current ? destination : undefined);
    } catch (error) {
      console.error(error);
      setError(t("Nie udało się zamknąć okna."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const ordered = [...notebooks].sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId));
  return <DatabaseDialog label={t("Zapisz w notesie")} className="notebook-dialog quick-capture-dialog" focusHeading onClose={cancel}>
    <div className="db-form" aria-busy={busy}>
      {busy ? <p className="notebook-status" role="status">{t("Zapisywanie…")}</p> : error ? <>
        <p className="dialog-error" role="alert">{error}</p>
        <footer className="db-dialog-actions">
          <Button className="db-action db-primary" onClick={() => void (destination ? save(destination) : cancel())}>{t("Ponów")}</Button>
        </footer>
      </> : ordered.length ? <ul className="notebook-list">
        {ordered.map(notebook => <li key={notebook.id}>
          <Button className="notebook-choice" onClick={() => void save(notebook)}>
            <BookOpen size={16} aria-hidden="true" />
            <span>{notebook.name}
              {ordered.some(other => other !== notebook && other.name === notebook.name) &&
                <small>{notebook.connection?.workspace.slice(0, 8) ?? t("Lokalny")}</small>}
            </span>
          </Button>
        </li>)}
      </ul> : <p className="notebook-status">{t("Utwórz notes lub dołącz do istniejącego, aby zapisać treść.")}</p>}
    </div>
  </DatabaseDialog>;
}

export function QuickCapture({ ready, ...props }: CaptureProps & { ready: boolean }) {
  const [item, setItem] = useState<SharedCapture>();
  const load = useCallback(async () => {
    const { item } = await CaptureBridge.pending();
    setItem(current => current?.id === item?.id ? current : item);
  }, []);

  useEffect(() => {
    const refresh = () => void load().catch(console.error);
    const listener = CaptureBridge.addListener('capturePending', refresh);
    void listener.then(refresh).catch(console.error);
    return () => { void listener.then(handle => handle.remove()).catch(console.error); };
  }, [load]);

  if (!item || !ready) return null;
  return <CaptureDialog key={item.id} item={item} {...props} onFinish={async notebook => {
    await CaptureBridge.finish({ id: item.id, notebookName: notebook?.name });
    if (notebook && notebook.id !== props.activeId) selectNotebook(notebook.id);
    else await load();
  }} />;
}

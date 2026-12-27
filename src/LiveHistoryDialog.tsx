import { ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DatabaseDialog } from './DatabaseCells';
import { dateFormatter, t } from './language';
import { listVersions, loadVersion, type Version } from './liveHistory';
import { NoteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import type { Connection } from './notebooks';
import { Button } from './ui';
import './liveHistory.css';

type Props = {
  connection: Connection;
  note: Note;
  onRestore: (prior: Note) => void;
  onClose: () => void;
};

export default function LiveHistoryDialog({ connection, note, onRestore, onClose }: Props) {
  return <DatabaseDialog label={t("Historia wersji")} className="history-dialog" onClose={onClose} focusHeading>
    <History key={connection.workspace + ':' + note.id} id={note.id} connection={connection} onRestore={onRestore} />
  </DatabaseDialog>;
}

function History({ connection, id, onRestore }: Pick<Props, 'connection' | 'onRestore'> & { id: string }) {
  const [versions, setVersions] = useState<Version[] | null>();
  const [selection, select] = useState('');
  const [preview, setPreview] = useState<{ version: Version; note?: Note }>();
  const [attempt, retry] = useState(0);
  const index = Math.max(0, versions?.findIndex(version => version.hash === selection) ?? 0);
  const current = versions?.[index];
  const prior = preview?.version === current ? preview?.note : undefined;
  const failed = versions === null || (preview && preview.version === current && !prior);
  const formatter = dateFormatter({ dateStyle: 'short', timeStyle: 'medium' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    listVersions(connection, id, signal).then(result => {
      if (!signal.aborted) setVersions(result);
    }).catch(() => { if (!signal.aborted) setVersions(null); });
    return () => controller.abort();
  }, [connection, id, attempt]);

  useEffect(() => {
    if (!current) return;
    const controller = new AbortController();
    const { signal } = controller;
    loadVersion(connection, id, current, signal).then(result => {
      if (!signal.aborted) setPreview({ version: current, note: result });
    }).catch(() => { if (!signal.aborted) setPreview({ version: current }); });
    return () => controller.abort();
  }, [connection, id, current]);

  // A checkpoint can expire while the picker is open. Refresh the list too.
  function reload() {
    setPreview(undefined);
    setVersions(undefined);
    retry(value => value + 1);
  }

  return <div className="db-form history-body">
    {versions && current && <div className="db-setting-row">
      <select aria-label={t("Wersja")} value={current.hash} onChange={event => select(event.target.value)}>
        {versions.map((version, i) => <option key={version.hash} value={version.hash}>
          {versions.length - i} · {formatter.format(version.savedAt)}
        </option>)}
      </select>
      <Button className="db-square" aria-label={t("Starsza wersja")} disabled={index === versions.length - 1}
        onClick={() => select(versions[index + 1]!.hash)}><ChevronLeft size={17} /></Button>
      <Button className="db-square" aria-label={t("Nowsza wersja")} disabled={index === 0}
        onClick={() => select(versions[index - 1]!.hash)}><ChevronRight size={17} /></Button>
    </div>}
    {failed ? <div className="history-message" role="alert">
      {t("Nie udało się wczytać historii wersji.")}
      <Button className="db-action" onClick={reload}>{t("Ponów")}</Button>
    </div> : prior ? <Preview note={prior} /> :
      <div className="history-message" role="status">{versions?.length === 0 ? t("Brak wcześniejszych wersji.") : t("Wczytywanie…")}</div>}
    {current && <div className="db-dialog-actions">
      <Button className="db-action db-primary" disabled={!prior} onClick={() => prior && onRestore(prior)}>
        <Copy size={15} aria-hidden="true" />{t("Przywróć jako kopię")}
      </Button>
    </div>}
  </div>;
}

function Preview({ note }: { note: Note }) {
  // Keep the preview inert. Never fetch historical image or link targets.
  const source = note.markdown.replace(/data:image\/[a-z0-9+.-]+;base64,[a-z0-9+_/=-]+/gi, '…');
  return <section className="history-preview" aria-label={t("Podgląd")} tabIndex={0}>
    <h3><NoteIcon value={note.icon} size={19} />{noteTitle(note)}</h3>
    <pre data-font={note.font}>{source}</pre>
  </section>;
}

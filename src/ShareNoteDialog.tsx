import { dateFormatter, t } from './language';
import { Clipboard } from '@capacitor/clipboard';
import { Copy, RefreshCw, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { shareViewFields, usesPrivateFilter } from '../shared/shareView.mjs';
import { DatabaseDialog } from './DatabaseCells';
import { databaseProperties, type Database } from './databaseModel';
import { manageNoteShare, type ShareInfo } from './noteSharing';
import type { Connection } from './notebooks';
import { Button } from './ui';
import './noteSharing.css';

export function ShareNoteDialog({ id, connection, database, onPrepare, onClose }: {
  id: string;
  connection?: Connection;
  database?: Database;
  onPrepare: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [share, setShare] = useState<ShareInfo | null>(null);
  const [viewId, setViewId] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(Boolean(connection));
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const prepare = useRef(onPrepare);
  prepare.current = onPrepare;
  const server = connection?.server;
  const token = connection?.token;
  const workspace = connection?.workspace;
  const databaseEnabled = Boolean(database?.enabled);
  const selectedView = database?.views.find(view => view.id === viewId);
  const properties = database ? databaseProperties(database) : [];
  const privateFilter = selectedView && usesPrivateFilter(selectedView, properties);
  const sharedFields = selectedView ? shareViewFields(selectedView, properties).fields
    .map(field => properties.find(property => property.id === field.id)?.name).filter(Boolean) : [];

  useEffect(() => {
    if (!server || !token || !workspace) return;
    const target = { server, token, workspace };
    const abort = new AbortController();
    setBusy(true);
    async function load() {
      try {
        let current = await manageNoteShare(target, id, undefined, abort.signal);
        if (!current && !databaseEnabled) {
          if (!await prepare.current()) throw new Error(t("Zsynchronizuj notatkę i spróbuj ponownie."));
          current = await manageNoteShare(target, id, { type: 'create', days: null, viewId: null }, abort.signal);
        }
        if (!abort.signal.aborted) {
          setShare(current);
          setViewId(current?.viewId ?? '');
          setDays(current?.expiresAt ? String(current.expiresAt - Date.now() > 7 * 86400000 ? 30 : 7) : '');
        }
      } catch (reason) {
        if (!abort.signal.aborted) setError(reason instanceof Error && !(reason instanceof TypeError)
          ? reason.message : t("Link jest chwilowo niedostępny."));
      } finally {
        if (!abort.signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => abort.abort();
  }, [server, token, workspace, databaseEnabled, id]);

  const link = share && connection ? new URL('/s/' + share.code, connection.server).href : '';

  async function change(type: 'create' | 'rotate') {
    if (!connection || busy || privateFilter) return;
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      if (!await onPrepare()) throw new Error(t("Zsynchronizuj notatkę i spróbuj ponownie."));
      const next = await manageNoteShare(connection, id, { type, code: share?.code, viewId: viewId || null, days: days ? Number(days) : null });
      setShare(next);
      setViewId(next?.viewId ?? viewId);
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof TypeError) ? reason.message : t("Nie udało się zmienić udostępniania."));
    } finally { setBusy(false); }
  }

  async function copy() {
    try {
      await Clipboard.write({ string: link });
      setCopied(true);
    } catch { setError(t("Nie udało się skopiować linku.")); }
  }

  return <DatabaseDialog label={t("Udostępnij notatkę")} onClose={onClose} className="share-note-dialog" focusHeading>
    {!connection ? <div className="db-form"><p>{t("Połącz notes z serwerem, aby utworzyć link.")}</p></div> :
      <div className="db-form" aria-busy={busy}>
        {link && <label className="share-note-field">{t("Link do odczytu")}
          <input className="db-input" type="url" readOnly value={link} spellCheck={false} onFocus={event => event.currentTarget.select()} />
        </label>}
        {share?.expiresAt && <p className="share-note-caption">
          {t("Wygasa")} {dateFormatter({ dateStyle: 'medium' }).format(share.expiresAt)}.
        </p>}
        {databaseEnabled && <label className="share-note-field">{t("Widok nowego linku")}
          <select className="db-input" value={viewId} disabled={busy} onChange={event => setViewId(event.currentTarget.value)}>
            <option value="">{t("Treść notatki")}</option>
            {database?.views.map(view => <option key={view.id} value={view.id}>{view.name}</option>)}
          </select>
        </label>}
        {privateFilter && <p className="db-error" role="alert">{t("Wybierz widok bez filtrów relacji i ich podsumowań.")}</p>}
        {sharedFields.length > 0 && <p className="share-note-caption">{sharedFields.join(', ')}</p>}
        {!busy || share ? <label className="share-note-field">{t("Ważność nowego linku")}
          <select className="db-input" value={days} disabled={busy} onChange={event => setDays(event.currentTarget.value)}>
            <option value="">{t("Bez terminu")}</option><option value="7">{t("{0} dni", 7)}</option><option value="30">{t("{0} dni", 30)}</option>
          </select>
        </label> : <p className="share-note-caption" role="status">{t("Przygotowywanie linku…")}</p>}
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <div className="share-note-actions">
          {share ? <>
            <Button className="db-action" onClick={() => void change('rotate')} disabled={busy || privateFilter}>
              <RefreshCw size={15} aria-hidden="true" />{t("Zmień link")}
            </Button>
            <Button className="primary-button" onClick={() => void copy()} disabled={busy}>
              <Copy size={15} aria-hidden="true" /><span aria-live="polite">{copied ? t("Skopiowano") : t("Kopiuj link")}</span>
            </Button>
          </> : !busy && <Button className="primary-button" disabled={privateFilter} onClick={() => void change('create')}>
            <Share2 size={15} aria-hidden="true" />{t("Utwórz link")}
          </Button>}
        </div>
      </div>}
  </DatabaseDialog>;
}

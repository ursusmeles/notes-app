import { dateFormatter, t } from './language';
import { Clipboard } from '@capacitor/clipboard';
import { KeyRound, RefreshCw, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { manageNotebookAccess, refreshNotebook, type AccessChange, type Device, type Notebook, type NotebookAccess } from './notebooks';
import { autoFocusOptionalField, Button } from './ui';


export function NotebookAccessPanel({ notebook, onBack, busy, onBusy }: {
  notebook: Notebook; onBack: () => void; busy: boolean; onBusy: (busy: boolean) => void;
}) {
  const [ownerKey, setOwnerKey] = useState('');
  const [access, setAccess] = useState<NotebookAccess>();
  const [confirm, setConfirm] = useState<{ device?: Device }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function load(change?: AccessChange) {
    if (busy) return;
    onBusy(true);
    setError('');
    setMessage('');
    try {
      let next = await manageNotebookAccess(notebook, ownerKey, change);
      if (!change && !notebook.deviceId) {
        await refreshNotebook(notebook, () => true).catch(() => {});
        next = await manageNotebookAccess(notebook, ownerKey);
      }
      setAccess(next);
      if (change) {
        setConfirm(undefined);
        setMessage(change.action === 'rotate' ? t("Klucz zaproszenia został zmieniony.") : t("Dostęp urządzenia został cofnięty. Klucz zaproszenia został zmieniony."));
      }
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof TypeError) && cause.name !== 'TimeoutError'
        ? cause.message : t("Połączenie z serwerem notesów jest niedostępne."));
    } finally { onBusy(false); }
  }

  async function copyInvitation() {
    if (!access) return;
    setError('');
    try { await Clipboard.write({ string: access.key }); setMessage(t("Skopiowano klucz zaproszenia.")); }
    catch { setError(t("Nie udało się skopiować klucza.")); }
  }

  const feedback = <>{error && <p className="dialog-error" role="alert">{error}</p>}
    {message && <p className="notebook-status" role="status">{message}</p>}</>;
  if (!access) return <form className="db-form" onSubmit={event => { event.preventDefault(); void load(); }}>
    <label>{t("Klucz właściciela serwera")}
      <input type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} required autoFocus={autoFocusOptionalField()}
        value={ownerKey} onChange={event => setOwnerKey(event.target.value)} />
    </label>
    {feedback}
    <footer className="db-dialog-actions">
      <Button className="db-action" onClick={onBack} disabled={busy}>{t("Wróć")}</Button>
      <Button type="submit" className="db-action db-primary" disabled={busy || !ownerKey.trim()}>{t("Pokaż dostęp")}</Button>
    </footer>
  </form>;

  return <div className="db-form">
    {confirm ? <>
      <p className="notebook-status">{confirm.device ? t("Cofnąć dostęp urządzenia „{0}”?", confirm.device.name) : t("Zmienić klucz zaproszenia?")}</p>
      <p className="notebook-status">{t("Stary klucz zaproszenia przestanie działać. Urządzenia połączone w Notes 1.0 zachowają dostęp, o ile nie został im cofnięty.")}</p>
      {feedback}
      <footer className="db-dialog-actions">
        <Button className="db-action" disabled={busy} onClick={() => { setConfirm(undefined); setError(''); }}>{t("Anuluj")}</Button>
        <Button className={confirm.device ? 'db-action db-danger' : 'db-action db-primary'} disabled={busy}
          onClick={() => void load(confirm.device ? { action: 'revoke', deviceId: confirm.device.id } : { action: 'rotate' })}>
          {confirm.device ? t("Cofnij dostęp") : t("Zmień klucz")}
        </Button>
      </footer>
    </> : <>
      <div className="notebook-controls">
        <Button className="db-action" disabled={busy} onClick={() => void copyInvitation()}><KeyRound size={15} aria-hidden="true" /> {t("Kopiuj klucz zaproszenia")}</Button>
        <Button className="db-action" disabled={busy} onClick={() => { setConfirm({}); setMessage(''); setError(''); }}><RefreshCw size={15} aria-hidden="true" /> {t("Zmień klucz")}</Button>
      </div>
      <h3 className="notebook-devices-heading">{t("Urządzenia")}</h3>
      {access.devices.length ? <ul className="notebook-devices">
        {access.devices.map(device => <li key={device.id}>
          <div>
            <strong>{device.name}</strong>
            <small>{device.id === notebook.deviceId ? t("To urządzenie · ") : ''}{dateFormatter({ dateStyle: 'medium', timeStyle: 'short' }).format(device.seen)}</small>
          </div>
          <Button className="db-action db-danger" aria-label={t("Cofnij dostęp urządzenia ") + device.name}
            disabled={busy} onClick={() => { setConfirm({ device }); setMessage(''); setError(''); }}>
            <ShieldOff size={15} aria-hidden="true" /> {t("Cofnij")}
          </Button>
        </li>)}
      </ul> : <p className="notebook-status">{t("Urządzenia pojawią się po synchronizacji w Notes 1.0.")}</p>}
      {feedback}
      <footer className="db-dialog-actions"><Button className="db-action" disabled={busy} onClick={onBack}>{t("Wróć")}</Button></footer>
    </>}
  </div>;
}

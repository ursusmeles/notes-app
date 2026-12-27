import { Clipboard } from '@capacitor/clipboard';
import { ArrowUpRight, Check, Copy, FileJson, Globe } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { WebsiteManifest } from '../shared/websiteManifest.mjs';
import { DatabaseDialog } from './DatabaseCells';
import { dateFormatter, t } from './language';
import type { Connection } from './notebooks';
import { Button } from './ui';
import { loadWebsite, manageWebsite, type Website, type WebsiteAction, type WebsiteIssue } from './website';
import './website.css';

function message(error: unknown) {
  return error instanceof Error && error.name === 'Error' ? error.message : t("Połączenie z serwerem notesów jest niedostępne.");
}

function guidance(issue?: WebsiteIssue) {
  if (issue?.reason === 'unavailable') return t("Przywróć brakujące strony do bazy danych.");
  if (issue?.reason === 'field' && issue.label) return issue.max
    ? t("Sprawdź pole „{0}” · maks. {1} znaków.", issue.label, issue.max) : t("Sprawdź pole „{0}”.", issue.label);
  if (issue?.reason === 'length' && issue.max && issue.index) return t("Blok {0} · maks. {1} znaków.", issue.index, issue.max);
  return t("Zachowaj kolejność nagłówków i akapitów. Użyj zwykłego tekstu.");
}

export default function WebsiteDialog({ id, connection, onSync, onClose }: {
  id: string; connection: Connection; onSync: () => Promise<boolean>; onClose: () => void;
}) {
  const [site, setSite] = useState<Website>();
  const [manifest, setManifest] = useState<WebsiteManifest>();
  const [address, setAddress] = useState('');
  const [automatic, setAutomatic] = useState(true);
  const [confirm, setConfirm] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const sync = useRef(onSync);
  sync.current = onSync;
  const { server, token, workspace } = connection;
  const connected = site?.connected;

  useEffect(() => {
    if (busy || connected === false) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    async function read() {
      try {
        const next = await manageWebsite({ server, token, workspace }, id, undefined, signal);
        if (!signal.aborted) {
          setSite(next);
          setLoadError('');
        }
      } catch (reason) {
        if (!signal.aborted) setLoadError(message(reason));
      } finally {
        if (!signal.aborted && connected) timer = window.setTimeout(read, 5000);
      }
    }
    if (connected) timer = window.setTimeout(read, 5000);
    else void sync.current().then(() => { if (!signal.aborted) void read(); });
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id, server, token, workspace, connected, busy, retry]);

  const loading = useRef<AbortController | null>(null);
  useEffect(() => () => loading.current?.abort(), []);

  async function preview(source: string | File) {
    if (busy) return;
    setError('');
    setBusy(true);
    loading.current = new AbortController();
    try {
      setManifest(await loadWebsite(source, loading.current.signal));
    } catch {
      setError(typeof source === 'string' ? t("Nie udało się odczytać notes-site.json. Sprawdź adres lub wybierz plik.")
        : t("Nieprawidłowy plik notes-site.json."));
    } finally { loading.current = null; setBusy(false); }
  }

  async function change(action: WebsiteAction) {
    if (busy) return;
    setBusy(true);
    setError('');
    setConfirm('');
    setCopied(false);
    const controller = new AbortController();
    loading.current = controller;
    try {
      // Pausing and revoking a feed should also work when local edits cannot sync.
      if ((action.action === 'connect' || action.action === 'publish' || action.action === 'automatic' && action.enabled) &&
          !await onSync()) throw new Error(t("Zsynchronizuj notatkę i spróbuj ponownie."));
      const next = await manageWebsite(connection, id, action, controller.signal);
      setSite(next);
      setLoadError('');
      setManifest(undefined);
      if (action.action === 'connect' && !await onSync()) setError(t("Połączono. Zsynchronizuj notes, aby pobrać strony."));
      if (action.action === 'disconnect') onClose();
    } catch (reason) {
      setError(message(reason));
    } finally { loading.current = null; setBusy(false); }
  }

  const source = site?.connected ? site : manifest;
  const properties = [...new Set(manifest?.pages.flatMap(page => page.fields.map(field => field.label)))];
  const link = site?.connected ? server + '/api/websites/' + site.code : '';
  const published = site?.connected && site.updatedAt ? dateFormatter({ dateStyle: 'medium', timeStyle: 'short' }).format(site.updatedAt) : null;

  async function copy() {
    try {
      await Clipboard.write({ string: link });
      setCopied(true);
    } catch { setError(t("Nie udało się skopiować linku.")); }
  }

  return <DatabaseDialog label={t("Publikacja w witrynie")} onClose={onClose} className="website-dialog" focusHeading>
    <div className="db-form" aria-busy={busy}>
      {!site && (!loadError ? <p role="status">{t("Wczytywanie…")}</p> :
        <Button className="db-action" onClick={() => { setLoadError(''); setRetry(retry + 1); }}>{t("Ponów")}</Button>)}
      {site && !source && <form onSubmit={event => { event.preventDefault(); void preview(address.trim()); }}>
        <label>{t("Adres witryny")}
          <input type="text" inputMode="url" required spellCheck={false} autoComplete="off" autoCapitalize="none"
            value={address} disabled={busy} placeholder="https://example.com" onChange={event => setAddress(event.currentTarget.value)} />
        </label>
        <p>{t("Witryna wymaga integracji z Notes. Podaj adres lub wybierz plik notes-site.json.")}</p>
        <div className="website-actions">
          <input type="file" ref={input} hidden accept=".json,application/json" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void preview(file);
          }} />
          <Button className="db-action" disabled={busy} onClick={() => input.current?.click()}>
            <FileJson size={15}/>{t("Wybierz plik")}
          </Button>
          <Button className="primary-button" type="submit" disabled={busy || !address.trim()}>
            {busy ? t("Wczytywanie…") : t("Pobierz strony")}
          </Button>
        </div>
      </form>}
      {source && <>
        <div className="website-name">
          <Globe size={17} aria-hidden="true"/><strong>{source.name}</strong>
          <small>{t("Strony · {0}", source.pages.length)}</small>
          <span>{new URL(source.origin).host}</span>
        </div>
        <ul className="website-pages" aria-label={t("Strony w witrynie")}>
          {source.pages.map(page => <li key={page.id}>
            <a href={source.origin + page.path} rel="noreferrer" target="_blank">
              <span>{page.title}</span><small>{page.path}</small><ArrowUpRight size={14} aria-hidden="true"/>
            </a>
          </li>)}
        </ul>
        {properties.length > 0 && <details className="website-fields">
          <summary>{t("Edytowalne właściwości · {0}", properties.length)}</summary>
          <p>{properties.join(' · ')}</p>
        </details>}
        {manifest && <p>{t("W tej notatce powstanie baza danych. Do witryny trafią tylko tekst i wybrane właściwości zaimportowanych wierszy. Ta i inne notatki pozostaną poza publikacją.")}</p>}
        <label className="website-auto">
          {t("Publikuj automatycznie")}
          <input type="checkbox" role="switch" disabled={busy} checked={site?.connected ? site.automatic : automatic}
            onChange={event => site?.connected
              ? void change({ action: 'automatic', enabled: event.currentTarget.checked, code: site.code })
              : setAutomatic(event.currentTarget.checked)} />
        </label>
        {site?.connected && <>
          <div className="website-status" role="status">
            {site.issues.length ? <p className="db-error">{t("Wstrzymano publikację · {0}", site.issues.join(', '))}<br/>{guidance(site.details?.[0])}</p>
              : site.pending && <p>{site.automatic ? t("Publikacja około 30 s po ostatniej zmianie.") : t("Zmiany czekają na publikację.")}</p>}
            {published && <p>{t("Ostatnia publikacja · {0}", published)}</p>}
          </div>
          <div className="website-feed">
            <label>{t("Publiczny adres danych")}
              <input type="url" readOnly value={link} spellCheck={false} onFocus={event => event.currentTarget.select()} />
            </label>
            <Button className="db-square" onClick={() => void copy()} title={t("Kopiuj link")} aria-label={copied ? t("Skopiowano") : t("Kopiuj link")}>
              {copied ? <Check size={16}/> : <Copy size={16}/>}
            </Button>
          </div>
          <p>{t("Podłącz ten adres w witrynie. Edytuj tekst i właściwości stron bez zmiany układu bloków.")}</p>
        </>}
        {site?.connected && confirm === site.code ? <>
          <p role="alert">{t("Publiczny adres przestanie działać. Notatki zostaną w bazie.")}</p>
          <div className="website-actions">
            <Button className="db-action" onClick={() => setConfirm('')}>{t("Anuluj")}</Button>
            <Button className="db-action db-danger" onClick={() => void change({ action: 'disconnect', code: site.code })}>{t("Odłącz witrynę")}</Button>
          </div>
        </> : site?.connected ? <div className="website-actions">
          <Button className="db-action db-danger" disabled={busy} onClick={() => setConfirm(site.code)}>{t("Odłącz…")}</Button>
          <Button className="primary-button" disabled={busy || !!site.issues.length} onClick={() => void change({ action: 'publish', code: site.code })}>{t("Publikuj teraz")}</Button>
        </div> : manifest && <div className="website-actions">
          <Button className="db-action" disabled={busy} onClick={() => { setManifest(undefined); setError(''); }}>{t("Wstecz")}</Button>
          <Button className="primary-button" disabled={busy} onClick={() => void change({ action: 'connect', manifest, automatic })}>
            {automatic ? t("Połącz i opublikuj") : t("Połącz witrynę")}
          </Button>
        </div>}
      </>}
      {(error || loadError) && <p className="db-error" role="alert">{error || loadError}</p>}
    </div>
  </DatabaseDialog>;
}

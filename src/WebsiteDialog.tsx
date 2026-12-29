import { Clipboard } from '@capacitor/clipboard';
import { ArrowUpRight, Check, Copy, FileJson, Globe } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { WebsiteManifest } from '../shared/websiteManifest.mjs';
import { DatabaseDialog } from './DatabaseCells';
import { dateFormatter, t } from './language';
import type { Connection } from './notebooks';
import { Button } from './ui';
import { loadWebsite, manageWebsite, type Website, type WebsiteAction, type WebsiteIssue } from './website';
import { WebsiteCheck, WebsitePreview, type Review } from './WebsitePreview';
import './website.css';

function message(error: unknown) {
  return error instanceof Error && error.name === 'Error' ? error.message : t("Połączenie z serwerem notesów jest niedostępne.");
}

function guidance(issue: WebsiteIssue | undefined, blog: boolean) {
  if (issue?.reason === 'duplicate') return t("Użyj unikalnego slugu dla każdego wpisu w tym samym języku.");
  if (issue?.reason === 'article') return t("Sprawdź treść wpisu. Użyj zwykłych akapitów, nagłówków H2 lub H3, list i cytatów.");
  if (issue?.reason === 'limit') return t("Zaznacz do publikacji maksymalnie 100 wpisów.");
  if (issue?.reason === 'unavailable') return blog ? t("Przywróć bazę wpisów.") : t("Przywróć brakujące strony do bazy danych.");
  if (issue?.reason === 'field' && issue.label) {
    const label = blog && issue.label === 'title' ? t("Tytuł") : issue.label;
    return issue.max ? t("Sprawdź pole „{0}” · maks. {1} znaków.", label, issue.max) : t("Sprawdź pole „{0}”.", label);
  }
  if (issue?.reason === 'length' && issue.max && issue.index) return t("Blok {0} · maks. {1} znaków.", issue.index, issue.max);
  return blog ? t("Sprawdź tytuł, treść i właściwości wpisu.") : t("Zachowaj kolejność nagłówków i akapitów. Użyj zwykłego tekstu.");
}

function PublicationIssues({ site }: { site: Extract<Website, { connected: true }> }) {
  const hint = (index: number) => guidance(site.details?.[index], site.kind === 'blog');
  return <>
    <p className="db-error">{t("Wstrzymano publikację · {0}", site.issues[0] || t("Bez tytułu"))}<br/>{hint(0)}</p>
    {site.issues.length > 1 && <details className="website-fields">
      <summary>{t("Pozostałe błędy · {0}", site.issues.length - 1)}</summary>
      {site.issues.slice(1).map((title, index) => <p key={index}>{title || t("Bez tytułu")} · {hint(index + 1)}</p>)}
    </details>}
  </>;
}

function PostingHelp({ automatic }: { automatic: boolean }) {
  return <div className="website-posting">
    <p>{t("„Nowa” dodaje szkic. Wpisz tytuł i treść. Język możesz ustawić dla każdego wpisu.")} {automatic
      ? t("Zaznacz „Publikuj”, by wpis i kolejne zmiany trafiły na stronę po synchronizacji.")
      : t("Zaznacz „Publikuj” w wybranych wierszach, a następnie wybierz „Publikuj teraz”.")}</p>
    <p>{t("Wstęp, data i slug są opcjonalne. Podnotatki i dodatkowe pola pozostają prywatne.")}</p>
  </div>;
}

export default function WebsiteDialog({ id, connection, onSync, onClose }: {
  id: string; connection: Connection; onSync: () => Promise<boolean>; onClose: () => void;
}) {
  const [site, setSite] = useState<Website>();
  const [review, setReview] = useState<Review>();
  const [comparing, setComparing] = useState(false);
  const [notice, setNotice] = useState('');
  const [manifest, setManifest] = useState<WebsiteManifest>();
  const [blogSelected, setBlogSelected] = useState(false);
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
          setReview(old => next.connected && old?.code === next.code && old.copyRevision === next.copyRevision ? old : undefined);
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

  function chooseBlog(selected: boolean) {
    setBlogSelected(selected);
    setError('');
  }

  async function preview(source: string | File) {
    if (busy) return;
    setError('');
    setBusy(true);
    loading.current = new AbortController();
    try {
      setManifest(await loadWebsite(source, loading.current.signal));
      setBlogSelected(false);
    } catch {
      setError(typeof source === 'string' ? t("Nie udało się odczytać notes-site.json. Sprawdź adres lub wybierz plik.")
        : t("Nieprawidłowy plik notes-site.json."));
    } finally { loading.current = null; setBusy(false); }
  }

  async function check(selected?: number[]) {
    if (busy || !site?.connected || (selected && !review)) return;
    setBusy(true);
    setError('');
    setConfirm('');
    setNotice(selected ? t("Pobieranie zmian…") : t("Sprawdzanie…"));
    const controller = new AbortController();
    loading.current = controller;
    const { signal } = controller;
    try {
      if (!await onSync()) throw new Error(t("Zsynchronizuj notatkę i spróbuj ponownie."));
      // Fetch again on apply. The server checks both snapshots before changing a note.
      const current = await loadWebsite(site.origin, signal).catch(() => {
        throw new Error(t("Nie udało się sprawdzić witryny. Spróbuj ponownie."));
      });
      if (selected && review) {
        const updated = await manageWebsite(connection, id, {
          action: 'pull', code: site.code, manifest: current, revision: review.revision, selected,
        }, signal);
        setSite(updated);
        setReview(undefined);
        setComparing(false);
        if (!await onSync()) throw new Error(t("Pobrano zmiany. Zsynchronizuj notes, aby je zobaczyć."));
      }
      const result = await manageWebsite(connection, id, { action: 'compare', code: site.code, manifest: current }, signal);
      if (!result.connected || !result.comparison || !result.copyRevision) throw new Error(t("Nie udało się sprawdzić witryny. Spróbuj ponownie."));
      setSite(result);
      setLoadError('');
      setReview({ ...result.comparison, code: result.code, copyRevision: result.copyRevision, time: Date.now() });
      setComparing(!selected && result.comparison.differences.length > 0);
      setNotice(selected ? t("Pobrano wybrane zmiany.") : '');
    } catch (reason) {
      setReview(undefined);
      setComparing(false);
      setNotice('');
      setError(message(reason));
    } finally { loading.current = null; setBusy(false); }
  }

  async function change(action: WebsiteAction) {
    if (busy) return;
    setBusy(true);
    setError('');
    setConfirm('');
    setCopied(false);
    setReview(undefined);
    setNotice('');
    const connecting = action.action === 'connect' || action.action === 'connectBlog';
    const controller = new AbortController();
    loading.current = controller;
    try {
      // Pausing and revoking a feed should also work when local edits cannot sync.
      if ((connecting || action.action === 'publish' || action.action === 'automatic' && action.enabled) &&
          !await onSync()) throw new Error(t("Zsynchronizuj notatkę i spróbuj ponownie."));
      const next = await manageWebsite(connection, id, action, controller.signal);
      setSite(next);
      setLoadError('');
      setManifest(undefined);
      if (connecting && !await onSync()) setError(t("Połączono. Zsynchronizuj notes, aby pobrać zawartość."));
      if (action.action === 'disconnect') onClose();
    } catch (reason) {
      setError(message(reason));
    } finally { loading.current = null; setBusy(false); }
  }

  const source = site?.connected ? site : manifest;
  const connectedBlog = site?.connected && site.kind === 'blog' ? site : undefined;
  const importBlog = blogSelected ? manifest?.blog : undefined;
  const blog = !!(connectedBlog || importBlog);
  const items = importBlog?.posts ?? source?.pages ?? [];
  const properties = [...new Set(manifest?.pages.flatMap(page => page.fields.map(field => field.label)))];
  const link = site?.connected ? server + '/api/websites/' + site.code : '';
  const published = site?.connected && site.updatedAt ? dateFormatter({ dateStyle: 'medium', timeStyle: 'short' }).format(site.updatedAt) : null;

  async function copy() {
    try {
      await Clipboard.write({ string: link });
      setCopied(true);
    } catch { setError(t("Nie udało się skopiować linku.")); }
  }

  if (review && comparing && !loadError) return <DatabaseDialog key="review" label={t("Pobierz z witryny")}
    onClose={onClose} className="website-dialog website-preview" focusHeading>
    <div className="db-form" aria-busy={busy}>
      <WebsitePreview review={review} busy={busy} onCancel={() => setComparing(false)} onPull={selected => void check(selected)}/>
      {busy && <p role="status">{notice}</p>}
    </div>
  </DatabaseDialog>;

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
            {busy ? t("Wczytywanie…") : t("Podgląd")}
          </Button>
        </div>
      </form>}
      {source && <>
        <div className="website-name">
          <Globe size={17} aria-hidden="true"/><strong>{source.name}</strong>
          <small>{connectedBlog ? t("Blog") : importBlog ? t("Wpisy · {0}", items.length) : t("Strony · {0}", items.length)}</small>
          <span>{new URL(source.origin).host}</span>
        </div>
        {site?.connected && <>
          <WebsiteCheck review={loadError ? undefined : review} busy={busy} onCheck={() => void check()}/>
          {notice && <p role="status">{notice}</p>}
          {!!review?.differences.length && !loadError && <Button className="db-action" disabled={busy}
            onClick={() => setComparing(true)}>{t("Pokaż różnice")}</Button>}
        </>}
        {manifest?.blog && <div className="website-kind" role="group" aria-label={t("Treść witryny")}>
          <Button className="db-tab" disabled={busy} aria-pressed={!blog} onClick={() => chooseBlog(false)}>{t("Strony")}</Button>
          <Button className="db-tab" disabled={busy} aria-pressed={blog} onClick={() => chooseBlog(true)}>{t("Blog")}</Button>
        </div>}
        {connectedBlog && <p className="website-counts">
          <span>{t("Opublikowane · {0}", connectedBlog.pages.length)}</span>
          <span>{t("Zaznaczone · {0}", connectedBlog.checked)}</span>
          <span>{t("Szkice · {0}", connectedBlog.drafts)}</span>
        </p>}
        {!!items.length && <ul className="website-pages" aria-label={blog ? t("Wpisy na blogu") : t("Strony w witrynie")}>
          {items.map(page => 'path' in page ? <li key={page.id}>
            <a href={source.origin + page.path} rel="noreferrer" target="_blank">
              <span>{page.title}</span><small>{blog ? page.language.toUpperCase() : page.path}</small><ArrowUpRight size={14} aria-hidden="true"/>
            </a>
          </li> : <li key={page.language + '/' + page.slug} className="website-post">
            <span>{page.title}</span><small>{page.language.toUpperCase()}</small>
          </li>)}
        </ul>}
        {importBlog && <>
          <p>{importBlog.posts.length ? t("Powstanie osobna baza wpisów. Zaimportowane wpisy będą miały zaznaczoną opcję „Publikuj”.")
            : t("W tej notatce powstanie pusta baza wpisów.")}</p>
          <PostingHelp automatic={automatic}/>
        </>}
        {connectedBlog && <details className="website-fields">
          <summary>{t("Jak dodać wpis")}</summary>
          <PostingHelp automatic={connectedBlog.automatic}/>
        </details>}
        {!blog && properties.length > 0 && <details className="website-fields">
          <summary>{t("Edytowalne właściwości · {0}", properties.length)}</summary>
          <p>{properties.join(' · ')}</p>
        </details>}
        {manifest && !blog && <p>{t("W tej notatce powstanie baza danych. Do witryny trafią tylko tekst i wybrane właściwości zaimportowanych wierszy. Ta i inne notatki pozostaną poza publikacją.")}</p>}
        <label className="website-auto">
          {t("Publikuj automatycznie")}
          <input type="checkbox" role="switch" disabled={busy} checked={site?.connected ? site.automatic : automatic}
            onChange={event => site?.connected
              ? void change({ action: 'automatic', enabled: event.currentTarget.checked, code: site.code })
              : setAutomatic(event.currentTarget.checked)} />
        </label>
        {site?.connected && <>
          <div className="website-status" role="status">
            {site.issues.length ? <PublicationIssues site={site}/>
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
          <p>{blog ? t("Podłącz ten adres jako źródło wpisów na blogu.") : t("Podłącz ten adres w witrynie. Edytuj tekst i właściwości stron bez zmiany układu bloków.")}</p>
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
          <Button className="primary-button" disabled={busy} onClick={() => void change({ action: importBlog ? 'connectBlog' : 'connect', manifest, automatic })}>
            {automatic ? t("Połącz i opublikuj") : t("Połącz witrynę")}
          </Button>
        </div>}
      </>}
      {(error || loadError) && <p className="db-error" role="alert">{error || loadError}</p>}
    </div>
  </DatabaseDialog>;
}

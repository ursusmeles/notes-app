import { Capacitor, registerPlugin } from '@capacitor/core';
import { Download, RefreshCw, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { version as installed } from '../package.json';
import { t } from './language';
import { Button } from './ui';

const android = Capacitor.getPlatform() === 'android';
const updates = registerPlugin<{
  check(): Promise<{ version: string }>;
  install(options: { version: string }): Promise<void>;
}>('AndroidUpdates');

const key = 'notes-android-update';
const day = 24 * 60 * 60 * 1000;
const listeners = new Set<() => void>();
let checkedAt = 0;
let available = '';
let pending: Promise<string> | undefined;
let downloading = false;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Cache only the notice. Native code obtains and verifies the release independently.
function remember(version: string) {
  available = version;
  try { localStorage.setItem(key, JSON.stringify({ installed, checkedAt, version })); }
  catch { /* The in-memory schedule still applies. */ }
  for (const listener of listeners) listener();
}

function check() {
  pending ??= updates.check().then(({ version }) => {
    checkedAt = Date.now();
    remember(version);
    return version;
  }).finally(() => { pending = undefined; });
  return pending;
}

export function startAndroidUpdates() {
  if (!android) return;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved?.installed === installed && Number.isFinite(saved.checkedAt) && typeof saved.version === 'string' &&
        (!saved.version || /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(saved.version))) {
      checkedAt = saved.checkedAt;
      available = saved.version;
    }
  } catch { /* Missing or unreadable cache. */ }

  function automatic() {
    if (document.hidden || !navigator.onLine || downloading) return;
    const age = Date.now() - checkedAt;
    if (age >= 0 && age < day) return;
    void check().catch(() => {
      // A network error should never interrupt writing or cause a burst of retries.
      checkedAt = Date.now();
      remember(available);
    });
  }
  automatic();
  window.addEventListener('online', automatic);
  document.addEventListener('visibilitychange', automatic);
  window.setInterval(automatic, 60 * 60 * 1000);
}

export function CheckForUpdates({ onAvailable }: { onAvailable: () => void }) {
  const [status, setStatus] = useState<'idle' | 'checking' | 'current' | 'error'>('idle');
  useEffect(() => {
    if (status !== 'current' && status !== 'error') return;
    const timer = window.setTimeout(() => setStatus('idle'), 3500);
    return () => window.clearTimeout(timer);
  }, [status]);
  if (!android) return null;
  async function manual() {
    if (downloading) { onAvailable(); return; }
    setStatus('checking');
    try {
      if (await check()) {
        setStatus('idle');
        onAvailable();
      } else setStatus('current');
    } catch { setStatus('error'); }
  }
  return <Button className="update-check" disabled={status === 'checking'} onClick={() => void manual()}>
    <RefreshCw size={15} aria-hidden="true" />
    <span aria-live="polite">{status === 'checking' ? t("Sprawdzanie…") : status === 'current'
      ? t("Masz najnowszą wersję") : status === 'error' ? t("Nie udało się sprawdzić") : t("Sprawdź aktualizacje")}</span>
  </Button>;
}

export function AndroidUpdateNotice() {
  const version = useSyncExternalStore(subscribe, () => available);
  const busy = useSyncExternalStore(subscribe, () => downloading);
  const [failed, setFailed] = useState('');
  if (!android || !version) return null;

  async function download() {
    if (downloading) return;
    downloading = true;
    setFailed('');
    for (const listener of listeners) listener();
    try { await updates.install({ version }); }
    catch {
      setFailed(version);
      // A newer release may have replaced a cached notice. Require a fresh tap.
      await check().catch(() => {});
    } finally {
      downloading = false;
      for (const listener of listeners) listener();
    }
  }

  return <div className="notebook-row update-notice">
    <Button className="note-row" disabled={busy} onClick={() => void download()}>
      <Download size={16} aria-hidden="true" />
      <span className="note-row-title" aria-live="polite">{busy ? t("Pobieranie aktualizacji…")
        : failed === version ? t("Pobierz ponownie · {0}", version) : t("Pobierz Notes {0}", version)}</span>
    </Button>
    <Button className="icon-button" disabled={busy} aria-label={t("Przypomnij później")} onClick={() => remember('')}>
      <X size={16} aria-hidden="true" />
    </Button>
  </div>;
}

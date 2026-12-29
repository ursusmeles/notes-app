import { parseWebsiteManifest, type WebsiteManifest } from '../shared/websiteManifest.mjs';
import { currentLanguage, t } from './language';
import type { Connection } from './notebooks';

export type Difference = {
  title: string; language: string; label?: string; before: string; after: string;
  kind: 'field' | 'block' | 'title' | 'markdown' | 'intro' | 'date' | 'cover' | 'local' | 'draft' | 'new';
};
export type Comparison = { differences: Difference[]; revision: string };

type Page = { id: string; path: string; title: string; language: string };
export type WebsiteIssue = {
  title: string; reason: 'length' | 'structure' | 'field' | 'unavailable' | 'article' | 'duplicate' | 'limit'; label?: string; index?: number; max?: number;
};
export type Website = { connected: false } | ({
  copyRevision?: string; comparison?: Comparison;
  connected: true; name: string; origin: string; code: string; automatic: boolean;
  updatedAt: number | null; pending: boolean; issues: string[]; details?: WebsiteIssue[]; pages: Page[]; parentId: string;
} & ({ kind?: 'pages' } | { kind: 'blog'; drafts: number; checked: number }));
export type WebsiteAction =
  | { action: 'connect' | 'connectBlog'; manifest: WebsiteManifest; automatic: boolean }
  | { action: 'compare'; code: string; manifest: WebsiteManifest }
  | { action: 'pull'; code: string; manifest: WebsiteManifest; revision: string; selected: number[] }
  | { action: 'automatic'; code: string; enabled: boolean }
  | { action: 'disconnect' | 'publish'; code: string };

export async function manageWebsite(connection: Connection, id: string, action: WebsiteAction | undefined, signal: AbortSignal): Promise<Website> {
  // A server without blog support must reject the action instead of publishing the fixed pages.
  const connecting = action?.action === 'connect' || action?.action === 'connectBlog';
  const response = await fetch(connection.server + '/api/notes/' + encodeURIComponent(id) + '/website', {
    method: action ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: { Authorization: 'Bearer ' + connection.token, ...(action && { 'Content-Type': 'application/json' }) },
    body: action && JSON.stringify(connecting ? { ...action, language: currentLanguage() } : action),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (response.status === 401) throw new Error(t("Klucz notesu jest nieprawidłowy lub został cofnięty."));
  if (response.status === 404) throw new Error(t("Zsynchronizuj notatkę i spróbuj ponownie."));
  if (action?.action === 'pull' || action?.action === 'compare') {
    if (response.status === 409) throw new Error(t("Treść zmieniła się. Sprawdź zmiany ponownie."));
    if (response.status === 422) throw new Error(t("Nie można dopasować treści. Sprawdź strukturę witryny i notatek."));
  }
  if (response.status === 409 && action?.action === 'connectBlog') {
    throw new Error(t("Wybierz notatkę bez bazy i podnotatek. Sprawdź, czy serwer Notes obsługuje blogi."));
  }
  if (response.status === 409) throw new Error(connecting
    ? t("Wybierz notatkę bez bazy danych i podnotatek.") : t("Połączenie zmieniło się. Otwórz okno ponownie."));
  if (response.status === 422) throw new Error(t("Sprawdź strukturę i długość tekstów."));
  if (response.status === 400 || response.status === 413) throw new Error(t("Nieprawidłowy plik notes-site.json."));
  if (!response.ok) throw new Error(t("Połączenie z serwerem notesów jest niedostępne."));
  return await response.json() as Website;
}

const limit = 512 * 1024;

export async function loadWebsite(source: string | File, signal: AbortSignal) {
  if (typeof source !== 'string') {
    if (source.size > limit) throw new TypeError();
    return parseWebsiteManifest(JSON.parse(await source.text()));
  }

  const url = new URL(source.includes('://') ? source : 'https://' + source);
  if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError();
  const response = await fetch(url.origin + '/notes-site.json', {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!response.ok || !response.body) throw new TypeError();

  // Enforce the limit on decoded bytes even for compressed or chunked responses.
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new TypeError();
      text += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel(); }
  const manifest = parseWebsiteManifest(JSON.parse(text + decoder.decode()));
  if (manifest.origin !== url.origin) throw new TypeError();
  return manifest;
}

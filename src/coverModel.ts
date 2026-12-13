import { t } from './language';
import type { Connection } from './notebooks';

export type CoverPosition = { x: number; y: number };
type Credit = { author: string; authorUrl: string };
export type Cover = (CoverPosition & { image: string }) & (
  { kind: 'upload'; illustration?: string } | ({ kind: 'unsplash'; id: string; alt: string; color?: string } & Credit)
);
export type CoverPhoto = Credit & {
  id: string; image: string; thumb: string; download: string; alt: string; color?: string;
};

export const centeredCover = { x: 50, y: 50 };

export function readCover(data?: string): Cover | undefined {
  if (!data) return;
  try {
    const cover = JSON.parse(data) as Cover | null;
    if (!cover || typeof cover.image !== 'string' ||
        ![cover.x, cover.y].every(value => Number.isFinite(value) && value >= 0 && value <= 100)) return;
    if (cover.kind === 'upload' && /^data:image\/webp;base64,[a-zA-Z0-9+/=]+$/.test(cover.image)) return cover;
    if (cover.kind === 'unsplash' && /^https:\/\/images\.unsplash\.com\//.test(cover.image) &&
        typeof cover.id === 'string' && typeof cover.alt === 'string' &&
        typeof cover.author === 'string' && typeof cover.authorUrl === 'string' &&
        /^https:\/\/unsplash\.com\//.test(cover.authorUrl) &&
        (cover.color === undefined || /^#[a-f0-9]{6}$/i.test(cover.color))) return cover;
  } catch { /* Older notes have no cover metadata. */ }
}

async function unsplashRequest(connection: Connection, path: string, signal: AbortSignal, download?: string) {
  const response = await fetch(connection.server + '/api/unsplash/' + path, {
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    method: download ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + connection.token, ...(download && { 'Content-Type': 'application/json' }) },
    body: download ? JSON.stringify({ download }) : undefined,
  });
  if (response.status === 401) throw new Error(t("Połącz notes z serwerem, aby korzystać z Unsplash."));
  if (response.status === 404 || response.status === 503) throw new Error(t("Unsplash nie jest skonfigurowany na tym serwerze."));
  if (response.status === 429) throw new Error(t("Limit wyszukiwania Unsplash został wyczerpany. Spróbuj później."));
  if (!response.ok) throw new Error(t("Nie udało się połączyć z Unsplash."));
  return response;
}

export async function searchCovers(connection: Connection, query: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ q: query, page: String(page) });
  const response = await unsplashRequest(connection, 'photos?' + params, signal);
  return await response.json() as { photos: CoverPhoto[]; hasMore: boolean };
}

export async function registerCoverSelection(connection: Connection, download: string) {
  await unsplashRequest(connection, 'selection', AbortSignal.timeout(10000), download);
}

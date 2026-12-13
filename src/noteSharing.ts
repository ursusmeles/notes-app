import { t } from './language';
import type { SharedView } from '../shared/shareView.mjs';
import type { Note } from './noteModel';
import type { Connection } from './notebooks';

export type ShareInfo = { code: string; expiresAt: number | null; viewId: string | null };
export type ShareAction = { type: 'create' | 'rotate'; code?: string; days: number | null; viewId: string | null };
export type SharedNote = Pick<Note, 'title' | 'font' | 'icon' | 'coverData'> & { markdown?: string; view?: SharedView };
export const shareRoute = /^\/s\/([A-Za-z0-9_-]{16})$/;

export async function manageNoteShare(connection: Connection, id: string, action?: ShareAction, signal?: AbortSignal): Promise<ShareInfo | null> {
  const response = await fetch(connection.server + '/api/notes/' + encodeURIComponent(id) + '/share', {
    method: action ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: { Authorization: 'Bearer ' + connection.token, ...(action && { 'Content-Type': 'application/json' }) },
    body: action ? JSON.stringify(action) : undefined,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  });
  if (response.status === 404 && !action) return null;
  if (response.status === 404) throw new Error(t("Zsynchronizuj notatkę i spróbuj ponownie."));
  if (response.status === 409) throw new Error(t("Link został zmieniony. Zamknij i otwórz udostępnianie ponownie."));
  if (!response.ok) throw new Error(t("Nie udało się zmienić udostępniania."));
  return await response.json() as ShareInfo | null;
}

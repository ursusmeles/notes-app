import { t } from './language';
import type { Note } from './noteModel';
import type { Connection } from './notebooks';
import { validNote } from './sync';

export type Version = { hash: string; savedAt: number; updatedAt: number; title: string };

async function request(connection: Connection, id: string, signal: AbortSignal, hash?: string) {
  const path = '/api/notes/' + encodeURIComponent(id) + '/history' + (hash ? '/' + encodeURIComponent(hash) : '');
  const response = await fetch(connection.server + path, {
    credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + connection.token },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw new Error(t("Nie udało się wczytać historii wersji."));
  return response.json();
}

function validVersion(item: Version) {
  return item && typeof item.hash === 'string' && /^[a-f0-9]{64}$/.test(item.hash) &&
    Number.isSafeInteger(item.savedAt) && Number.isFinite(new Date(item.savedAt).getTime()) &&
    Number.isSafeInteger(item.updatedAt) && typeof item.title === 'string';
}

export async function listVersions(connection: Connection, id: string, signal: AbortSignal): Promise<Version[]> {
  const { versions } = await request(connection, id, signal);
  if (!Array.isArray(versions) || !versions.every(validVersion)) throw new Error(t("Nieprawidłowa odpowiedź serwera."));
  return versions;
}

export async function loadVersion(connection: Connection, id: string, version: Version, signal: AbortSignal): Promise<Note> {
  const { note } = await request(connection, id, signal, version.hash);
  if (!validNote(note) || note.partial || note.id !== id || note.updatedAt !== version.updatedAt || note.title !== version.title)
    throw new Error(t("Nieprawidłowa odpowiedź serwera."));
  return note;
}

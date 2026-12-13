import { cacheText } from './searchCache';
import { t } from './language';
import { restoreAttachmentFiles } from './attachments';
import { Capacitor } from '@capacitor/core';
import type { NotebookArchive } from '../shared/notebookArchive.mjs';
import { deleteNotes, initializeNotebook, legacyNotebookId, readCheckpoint } from './notes';

const legacyConnectionKey = 'notes-sync-connection';
export const registryKey = 'notes-notebooks-v1';
export const defaultServer = Capacitor.isNativePlatform() || location.protocol !== 'https:'
  ? '' : location.origin;
export type Connection = { server: string; token: string; workspace: string };
export type Notebook = { id: string; name: string; connection?: Connection; shareKey?: string; deviceId?: string };
type LegacyBinding = Pick<Connection, 'server' | 'workspace'>;
type Registry = { activeId: string | null; notebooks: Notebook[]; legacyBinding?: LegacyBinding; detachedLocal?: Notebook; detachedLocals?: Notebook[] };
type NotebookInfo = { id: string; name: string; key: string; legacy: boolean; deviceProtocol?: number; deviceId?: string };
export type Device = { id: string; name: string; enrolled: number; seen: number };
export type NotebookAccess = { key: string; devices: Device[] };
export type AccessChange = { action: 'rotate' } | { action: 'revoke'; deviceId: string };
type Credentials = Pick<Connection, 'server' | 'token'>;
const validKey = (key: unknown): key is string => typeof key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const enrollmentKey = (server: string, id: string) => 'notes-device-enrollment:' + server + '/' + id;

function stored<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
  catch { return null; }
}

export function readRegistry(): Registry {
  const saved = stored<Registry>(registryKey);
  if (saved && Array.isArray(saved.notebooks)) return saved;
  const connection = stored<Connection>(legacyConnectionKey) ?? undefined;
  return {
    activeId: legacyNotebookId,
    notebooks: [{ id: legacyNotebookId, name: t("Mój notes"), connection }],
    legacyBinding: connection && { server: connection.server, workspace: connection.workspace },
  };
}

function updateRegistry(change: (current: Registry) => Registry) {
  const current = readRegistry();
  const next = change(current);
  if (next !== current || !localStorage.getItem(registryKey)) {
    localStorage.setItem(registryKey, JSON.stringify(next));
    window.dispatchEvent(new Event(registryKey));
  }
}

export function selectNotebook(id: string) {
  updateRegistry(current => current.activeId === id || !current.notebooks.some(n => n.id === id)
    ? current : { ...current, activeId: id });
}

export function removeNotebook(id: string) {
  void cacheText(id, [], 'all');
  updateRegistry(current => {
    const removed = current.notebooks.find(n => n.id === id);
    const notebooks = current.notebooks.filter(n => n.id !== id);
    const detachedLocals = removed && !removed.connection ? [...recoverableNotebooks(current), removed] : recoverableNotebooks(current);
    return { ...current, notebooks, detachedLocal: undefined, detachedLocals, activeId: current.activeId === id ? notebooks[0]?.id ?? null : current.activeId };
  });
}

export function recoverableNotebooks(registry: Registry) {
  return registry.detachedLocals ?? (registry.detachedLocal ? [registry.detachedLocal] : []);
}

export function restoreLocalNotebook(id: string) {
  updateRegistry(current => {
    const detached = recoverableNotebooks(current);
    const notebook = detached.find(n => n.id === id);
    return notebook ? { ...current, activeId: id, notebooks: [...current.notebooks, notebook],
      detachedLocal: undefined, detachedLocals: detached.filter(n => n.id !== id) } : current;
  });
}

export function preferredConnection(registry = readRegistry()) {
  return registry.notebooks.find(n => n.id === registry.activeId)?.connection
    ?? registry.notebooks.find(n => n.connection)?.connection;
}

function serverOrigin(address: string) {
  let url: URL;
  try { url = new URL(address); }
  catch { throw new Error(t("Podaj adres HTTPS serwera.")); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error(t("Podaj adres HTTPS serwera bez ścieżki."));
  }
  return url.origin;
}

function ownerToken(key: string) {
  const token = key.trim();
  if (!/^create_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error(t("Podaj klucz właściciela serwera."));
  return token;
}

async function request(config: Credentials, path: string, method: 'GET' | 'POST' | 'PATCH', data?: unknown, timeout = 15000): Promise<unknown> {
  const response = await fetch(config.server + path, {
    method, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(timeout),
    headers: { Authorization: 'Bearer ' + config.token, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (response.status === 401) throw new Error(t("Klucz notesu jest nieprawidłowy lub został cofnięty."));
  if (response.status === 403) throw new Error(t("Klucz właściciela serwera jest nieprawidłowy lub został zmieniony."));
  if (response.status === 404) throw new Error(t("Serwer nie udostępnia tej funkcji lub notes jest niedostępny."));
  if (response.status === 413) throw new Error(t("Plik notesu przekracza limit rozmiaru serwera."));
  if (response.status === 400 && path === '/api/notebooks/import') throw new Error(t("Serwer odrzucił nieprawidłowy plik notesu."));
  if (response.status === 409 && path === '/api/notebooks/import') throw new Error(t("Wybierz plik ponownie, aby rozpocząć nowy import."));
  if (!response.ok) throw new Error(t("Serwer notesów jest niedostępny."));
  return await response.json();
}

async function requestInfo(config: Credentials, path: string, method: 'GET' | 'POST' | 'PATCH', data?: unknown, timeout?: number) {
  const info = await request(config, path, method, data, timeout) as NotebookInfo;
  if (typeof info?.id !== 'string' || !uuid.test(info.id) || typeof info.name !== 'string' ||
      !validKey(info.key) || typeof info.legacy !== 'boolean' ||
      (info.deviceId !== undefined && (typeof info.deviceId !== 'string' || !uuid.test(info.deviceId)))) {
    throw new Error(t("Nieprawidłowa odpowiedź serwera notesów."));
  }
  return info;
}

function deviceName() {
  const agent = navigator.userAgent;
  const system = /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows'
    : /iPhone|iPad/.test(agent) ? 'iOS' : /Macintosh/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : t("Przeglądarka");
  return system === 'Android' && Capacitor.isNativePlatform() ? system :
    (/Edg\//.test(agent) ? 'Edge · ' : /Chrome\//.test(agent) ? 'Chrome · ' : /Firefox\//.test(agent) ? 'Firefox · ' : '') + system;
}

async function enrollDevice(config: Credentials, info: NotebookInfo): Promise<NotebookInfo> {
  if (info.deviceId || info.deviceProtocol !== 1) return info;
  const storage = enrollmentKey(config.server, info.id);
  const enroll = async () => {
    const saved = readRegistry().notebooks.find(n => n.deviceId && n.connection?.server === config.server && n.connection.workspace === info.id);
    if (saved?.connection) {
      try { return await requestInfo(saved.connection, '/api/notebooks/current', 'GET'); }
      catch { /* Joining with a new invitation also reconnects a previously revoked device. */ }
    }
    const pending = localStorage.getItem(storage);
    const key = validKey(pending) ? pending : btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem(storage, key);
    const enrolled = await requestInfo(config, '/api/notebooks/device', 'POST', { key, name: deviceName(), workspace: info.id });
    if (enrolled.id !== info.id || !enrolled.deviceId || enrolled.key !== key) throw new Error(t("Serwer nie potwierdził urządzenia."));
    return enrolled;
  };
  return navigator.locks ? navigator.locks.request(storage, enroll) : enroll();
}

function accessFields(info: NotebookInfo) {
  return { shareKey: info.deviceId ? undefined : info.key, deviceId: info.deviceId };
}

async function addNotebook(server: string, info: NotebookInfo) {
  const workspace = info.id;
  const connection = { server, token: info.key, workspace };
  const checkpoint = info.legacy ? await readCheckpoint(legacyNotebookId) : null;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(server + '/' + workspace));
  const partition = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
  updateRegistry(current => {
    const existing = current.notebooks.find(n => n.connection?.server === server && n.connection.workspace === workspace);
    // The old database belongs to the old library, even when it lacks a sync checkpoint.
    const binding = current.legacyBinding;
    const useLegacy = info.legacy && (binding
      ? binding.server === server && binding.workspace === workspace
      : !checkpoint || workspace === checkpoint.workspace);
    const id = existing?.id ?? (useLegacy ? legacyNotebookId : partition);
    const notebook: Notebook = { id, name: info.name, connection, ...accessFields(info) };
    const notebooks = current.notebooks.some(n => n.id === id)
      ? current.notebooks.map(n => n.id === id ? notebook : n) : [...current.notebooks, notebook];
    return { activeId: id, notebooks, legacyBinding: useLegacy ? { server, workspace } : binding,
      detachedLocals: recoverableNotebooks(current).filter(n => n.id !== id) };
  });
  if (info.deviceId) localStorage.removeItem(enrollmentKey(server, workspace));
}

export async function joinNotebook(address: string, key: string) {
  const server = serverOrigin(address);
  const token = key.trim();
  if (!validKey(token)) throw new Error(t("Wpisz prawidłowy klucz notesu."));
  const config = { server, token };
  const info = await requestInfo(config, '/api/notebooks/current', 'GET');
  await addNotebook(server, await enrollDevice(config, info));
}

export async function createNotebook(name: string, key: string, address: string) {
  const server = serverOrigin(address);
  const info = await requestInfo({ server, token: ownerToken(key) }, '/api/notebooks', 'POST', { name });
  await addNotebook(server, info);
}

export async function importNotebook(archive: NotebookArchive, requestId: string, ownerKey: string, address: string) {
  if (ownerKey) {
    const server = serverOrigin(address);
    const info = await requestInfo({ server, token: ownerToken(ownerKey) }, '/api/notebooks/import', 'POST',
      { archive, requestId }, 120000);
    await addNotebook(server, info);
    return;
  }
  const id = 'local-' + requestId.replace(/-/g, '');
  const present = readRegistry().notebooks.some(n => n.id === id);
  if (present) { selectNotebook(id); return; }
  await restoreAttachmentFiles(id, archive.attachments);
  await initializeNotebook(id, archive.notes);
  try {
    updateRegistry(current => ({ ...current, activeId: id, notebooks: [...current.notebooks, { id, name: archive.name }] }));
  } catch (error) {
    await deleteNotes(id, new Set(archive.notes.map(note => note.id))).catch(() => {});
    throw error;
  }
}

export async function manageNotebookAccess(notebook: Notebook, key: string, change?: AccessChange) {
  const config = notebook.connection;
  if (!config) throw new Error(t("Ten notes jest lokalny."));
  const info = await request({ server: config.server, token: ownerToken(key) }, '/api/notebooks/' + config.workspace + '/access',
    change ? 'PATCH' : 'GET', change) as NotebookAccess;
  if (!validKey(info?.key) || !Array.isArray(info.devices) || !info.devices.every(device =>
    device && typeof device.id === 'string' && uuid.test(device.id) && typeof device.name === 'string' &&
    Number.isSafeInteger(device.enrolled) && Number.isSafeInteger(device.seen))) {
    throw new Error(t("Nieprawidłowa odpowiedź serwera notesów."));
  }
  return info;
}

function updateNotebookInfo(notebook: Notebook, name: string, info?: NotebookInfo) {
  updateRegistry(current => {
    const saved = current.notebooks.find(n => n.id === notebook.id);
    if (!saved || saved.connection?.token !== notebook.connection?.token ||
        saved.connection?.server !== notebook.connection?.server || saved.connection?.workspace !== notebook.connection?.workspace) return current;
    const fields = info ? accessFields(info) : { shareKey: saved.shareKey, deviceId: saved.deviceId };
    const connection = saved.connection && info ? { ...saved.connection, token: info.key } : saved.connection;
    if (saved.name === name && saved.shareKey === fields.shareKey && saved.deviceId === fields.deviceId &&
      saved.connection?.token === connection?.token) return current;
    const next = { ...saved, name, ...fields, connection };
    return { ...current, notebooks: current.notebooks.map(n => n === saved ? next : n) };
  });
}

export async function renameNotebook(notebook: Notebook, name: string) {
  const config = notebook.connection;
  if (!config) {
    updateNotebookInfo(notebook, name);
    return;
  }
  const info = await requestInfo(config, '/api/notebooks/current', 'PATCH', { name });
  if (info.id !== config.workspace) throw new Error(t("Serwer wskazuje inny notes."));
  updateNotebookInfo(notebook, info.name, info);
}

export async function refreshNotebook(notebook: Notebook, isCurrent: () => boolean) {
  const config = notebook.connection;
  if (!config) return;
  const info = await requestInfo(config, '/api/notebooks/current', 'GET');
  if (info.id !== config.workspace || !isCurrent()) return;
  const enrolled = await enrollDevice(config, info);
  if (!isCurrent()) return;
  updateNotebookInfo(notebook, enrolled.name, enrolled);
  if (enrolled.deviceId) localStorage.removeItem(enrollmentKey(config.server, info.id));
}

import { Capacitor, registerPlugin } from '@capacitor/core';
import { attachmentLimit, attachmentType, validAttachment, type Attachment } from '../shared/attachments.mjs';
import type { ArchivedAttachment } from '../shared/notebookArchive.mjs';
import { readDatabaseData } from './databaseModel';
import type { Note } from './noteModel';
import type { Connection } from './notebooks';
import { t } from './language';

type StoredFile = { notebook: string; id: string; blob: Blob; uploadedTo?: string };
const NotebookFiles = registerPlugin<{ saveAttachment(options: { name: string; mime: string; data: string }): Promise<{ saved: boolean }> }>('NotebookFiles');
let storage: Promise<IDBDatabase> | undefined;

function openFiles() {
  return storage ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('notes-attachments', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: ['notebook', 'id'] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { storage = undefined; reject(request.error); };
  });
}

export async function discardSampleFiles(id: string) {
  if (!id.startsWith('demo-')) throw new Error('Expected a demo notebook');
  const db = await openFiles();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.objectStore('files').delete(IDBKeyRange.bound([id], [id, []]));
  });
}

async function attachmentRecord(notebook: string, id: string) {
  const db = await openFiles();
  return await new Promise<StoredFile | undefined>((resolve, reject) => {
    const get = db.transaction('files').objectStore('files').get([notebook, id]);
    get.onsuccess = () => resolve(get.result);
    get.onerror = () => reject(get.error);
  });
}

async function saveLocalFile(record: StoredFile) {
  const db = await openFiles();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('files', 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore('files').put(record);
  });
}

export async function fileDigest(data: Blob) {
  const bytes = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
}

export function noteAttachments(note: Note) {
  return note.databaseData?.includes('"files"') ? (readDatabaseData(note).files ?? []).filter(validAttachment) : [];
}

export async function attachLocalFile(notebook: string, file: File): Promise<Attachment> {
  const type = attachmentType(file.name);
  const name = file.name.replace(/[\\/\u0000-\u001f\u007f]/gu, '_');
  if (!type || !file.size || name.length > 180) throw new Error(t("Wybierz dokument, arkusz lub PDF."));
  if (file.size > attachmentLimit) throw new Error(t("Załącznik przekracza 20 MB."));
  const id = await fileDigest(file);
  if (!await attachmentRecord(notebook, id)) await saveLocalFile({ notebook, id, blob: file });
  return { id, name, size: file.size, type };
}

async function requestFile(connection: Connection, id: string, body?: Blob) {
  const headers = { Authorization: 'Bearer ' + connection.token,
    ...(body ? { 'Content-Type': 'application/octet-stream' } : {}) };
  const response = await fetch(connection.server + '/api/attachments/' + id, {
    method: body ? 'PUT' : 'GET', body, headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error(t("Nie udało się przesłać załącznika."));
  return response;
}

export async function uploadAttachments(notebook: string, connection: Connection, notes: Note[]) {
  const ids = new Set(notes.flatMap(note => noteAttachments(note).map(file => file.id)));
  for (const id of ids) {
    const record = await attachmentRecord(notebook, id);
    if (!record || record.uploadedTo === connection.workspace) continue;
    await requestFile(connection, id, record.blob);
    await saveLocalFile({ ...record, uploadedTo: connection.workspace });
  }
}

export async function attachmentBlob(notebook: string, file: Attachment, connection?: Connection) {
  const local = await attachmentRecord(notebook, file.id);
  if (local) return local.blob;
  if (!connection) throw new Error(t("Ten plik nie jest dostępny offline."));
  const response = await requestFile(connection, file.id);
  const blob = await response.blob();
  if (blob.size !== file.size || await fileDigest(blob) !== file.id) throw new Error(t("Plik jest niekompletny."));
  await saveLocalFile({ notebook, id: file.id, blob, uploadedTo: connection.workspace });
  return blob;
}

export function attachmentBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function saveAttachment(file: Attachment, blob: Blob) {
  if (Capacitor.getPlatform() === 'android') {
    return (await NotebookFiles.saveAttachment({ name: file.name, mime: file.type, data: await attachmentBase64(blob) })).saved;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export async function restoreAttachmentFiles(notebook: string, files: ArchivedAttachment[] = []) {
  for (const { id, data } of files) {
    const bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0));
    const blob = new Blob([bytes]);
    if (await fileDigest(blob) !== id) throw new Error(t("Plik jest niekompletny."));
    await saveLocalFile({ notebook, id, blob });
  }
}

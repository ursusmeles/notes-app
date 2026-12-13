import { t } from './language';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { makeNotebookArchive, notebookArchiveLimit, readNotebookArchive } from '../shared/notebookArchive.mjs';
import type { Notebook } from './notebooks';
import { attachmentBase64, attachmentBlob, noteAttachments } from './attachments';
import { listNotes, readCheckpoint, withNotesLock } from './notes';

const NotebookFiles = registerPlugin<{ save(options: { name: string; data: string }): Promise<{ saved: boolean }> }>('NotebookFiles');

export async function readNotebookFile(file: File) {
  if (file.size > notebookArchiveLimit) throw new Error(t("Plik notesu przekracza 64 MB."));
  try { return readNotebookArchive(JSON.parse(await file.text())); }
  catch { throw new Error(t("Wybierz prawidłowy plik eksportu Notes.")); }
}

export async function exportNotebook(notebook: Notebook) {
  const read = async () => {
    const notes = await listNotes(notebook.id);
    if (notebook.connection && !notes.length && !await readCheckpoint(notebook.id)) {
      throw new Error(t("Otwórz ten notes i poczekaj na pierwszą synchronizację."));
    }
    return notes;
  };
  const notes = await (navigator.locks ? withNotesLock(notebook.id, read) : read());
  const files = new Map(notes.flatMap(note => noteAttachments(note)).map(file => [file.id, file]));
  const attachments = [];
  let encodedSize = 0;
  for (const file of files.values()) {
    encodedSize += Math.ceil(file.size / 3) * 4;
    if (encodedSize >= notebookArchiveLimit) throw new Error(t("Eksport tego notesu przekracza 64 MB."));
    attachments.push({ id: file.id, data: await attachmentBase64(await attachmentBlob(notebook.id, file, notebook.connection)) });
  }
  const archive = makeNotebookArchive(notebook.name, notes, attachments);
  const filename = (archive.name.replace(/[^\p{L}\p{N}._ -]+/gu, '-').slice(0, 100).trim() || 'Notes') + '.notes.json';
  const data = JSON.stringify(archive);
  const blob = new Blob([data], { type: 'application/json' });
  if (blob.size > notebookArchiveLimit) throw new Error(t("Eksport tego notesu przekracza 64 MB."));
  if (Capacitor.getPlatform() === 'android') return (await NotebookFiles.save({ name: filename, data })).saved;
  const url = URL.createObjectURL(blob);
  const download = document.createElement('a');
  download.href = url;
  download.download = filename;
  document.body.append(download);
  download.click();
  download.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

import { attachmentBase64, attachmentBlob, fileDigest, noteAttachments } from './attachments';
import { makeNotebookArchive, type ArchivedAttachment } from '../shared/notebookArchive.mjs';
import { attachmentLimit } from '../shared/attachments.mjs';
import { pickImportDirectory, type Folder } from './folderAccess';
import { basename, dirname, lower } from './markdownTree';
import { mergeFields, parseMarkdown, type Frontmatter } from './markdownProperties';
import type { Note } from './noteModel';
import type { Notebook } from './notebooks';

const manifest = '.notes.json';
const assets = '.assets';
const assetName = /^[a-f0-9]{64}\.[a-z0-9]{1,8}$/;
const join = (dir: string, name: string) => dir ? dir + '/' + name : name;
const digest = (data: string) => fileDigest(new Blob([data]));
const attachmentName = (file: { id: string; name: string }) => file.id + '.' + file.name.split('.').at(-1)!.toLowerCase();

export type Metadata = Omit<Note, 'title' | 'markdown' | 'partial' | 'databaseData' | 'coverData'> & {
  database?: object; cover?: { image?: string }; images?: string[];
};
type RecordFile = Metadata & { file: string };
type Directory = {
  format: 'notes-folder'; version: 1; instance: string; name: string; root: boolean;
  folders: {name: string; checksum: string}[]; notes: RecordFile[];
};

async function checkedManifest(raw: string, expected?: string) {
  const { checksum, ...data } = JSON.parse(raw);
  if (data.format !== 'notes-folder' || data.version !== 1 || typeof data.instance !== 'string' ||
      (expected && data.instance !== expected) || checksum !== await digest(JSON.stringify(data))) {
    throw new Error('Unrecognised or modified Notes metadata');
  }
  return { ...data as Directory, checksum: checksum as string };
}

export async function removeManifest(root: Folder, path: string, instance: string) {
  const old = await root.read(path, manifest);
  await checkedManifest(old, instance);
  await root.replace(path, manifest, old, null);
}

async function verifiedAsset(root: Folder, dir: string, name: string) {
  if (!assetName.test(name)) throw new Error('Invalid asset name');
  const file = await root.assets!.read(dir, name);
  if (file.size > attachmentLimit || await fileDigest(file) !== name.slice(0, 64)) throw new Error('Damaged asset');
  return file;
}

// Original Markdown image blocks remain readable by other clients. Also
// expose their bytes as ordinary image files, deduplicated across the notebook.
export function assetWriter(root: Folder, dir: string, notebook: Notebook) {
  const folder = join(dir, assets);
  const written = new Set<string>();
  let existing: Set<string> | undefined;
  async function put(name: string, source: () => Promise<Blob>) {
    if (written.has(name)) return;
    if (!assetName.test(name)) throw new Error('Invalid asset name');
    existing ??= new Set((await root.list(folder, true)).map(entry => entry.name));
    if (!existing.has(name)) {
      const file = await source();
      if (await fileDigest(file) !== name.slice(0, 64)) throw new Error('Invalid attachment');
      await root.assets!.create(folder, name, file);
    }
    await verifiedAsset(root, folder, name);
    written.add(name);
  }
  async function image(uri: string) {
    const [prefix, data] = uri.split(',');
    const ext = prefix?.match(/^data:image\/(jpeg|png|gif|webp|avif);base64$/i)?.[1];
    if (!data || !ext) throw new Error('Invalid image');
    const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))]);
    const name = await fileDigest(blob) + '.' + ext.toLowerCase();
    await put(name, async () => blob);
    return name;
  }
  return async (note: Note): Promise<Metadata> => {
    const { id, parentId, position, archivedAt, updatedAt, icon, font } = note;
    const record: Metadata = { id, parentId, position, archivedAt, updatedAt, icon, font };
    if (note.databaseData) record.database = JSON.parse(note.databaseData);
    if (note.coverData) {
      const cover = JSON.parse(note.coverData);
      if (cover?.kind === 'upload' && cover.image?.startsWith('data:image/webp;base64,')) {
        cover.image = assets + '/' + await image(cover.image);
      }
      record.cover = cover;
    }
    for (const file of noteAttachments(note)) {
      await put(attachmentName(file), () => attachmentBlob(notebook.id, file, notebook.connection));
    }
    for (const match of note.markdown.matchAll(/!\[[^\]\n]*\]\(<?(data:image\/(?:jpeg|png|gif|webp|avif);base64,[a-z0-9+/=]+)/gi)) {
      try {
        const name = await image(match[1]!);
        (record.images ??= []).push(name);
      } catch (error) {
        // Literal Markdown examples can include an incomplete base64 string.
        if (!(error instanceof DOMException && error.name === 'InvalidCharacterError')) throw error;
      }
    }
    return record;
  };
}

export async function publishMetadata(root: Folder, book: string, name: string, instance: string,
  entries: Iterable<{path: string; record?: Metadata}>, existing: Set<string>) {
  const folders = new Map<string, Directory>();
  function directory(path: string) {
    let dir = folders.get(path);
    if (!dir) {
      dir = { format: 'notes-folder', version: 1, instance, name, root: !path, folders: [], notes: [] };
      folders.set(path, dir);
      if (path) directory(dirname(path));
    }
    return dir;
  }
  directory('');
  for (const {path, record} of entries) {
    if (!record) throw new Error('Incomplete metadata');
    directory(dirname(path)).notes.push({ file: basename(path), ...record });
  }
  // Publish the root last. A restore can detect a partial copy or interrupted update.
  for (const [path, dir] of [...folders].sort(([a],[b]) => b.length - a.length)) {
    dir.folders.sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    dir.notes.sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const checksum = await digest(JSON.stringify(dir));
    if (path) directory(dirname(path)).folders.push({name: basename(path), checksum});
    const data = JSON.stringify({ ...dir, checksum }, null, 2) + '\n';
    const target = path ? join(book, path) : book;
    const previous = existing.has(path) ? await root.read(target, manifest) : null;
    if (previous === data) continue;
    if (previous !== null) await checkedManifest(previous, instance);
    await root.replace(target, manifest, previous, data);
  }
}

function component(name: string) {
  if (!name || typeof name !== 'string' || name.startsWith('.') || /[\\/\x00]/.test(name)) throw new Error('Unsafe path');
  return name;
}

// Import only the enumerated notebook, never unrelated siblings. Validate
// every file before exposing a new notebook in the registry.
export async function readPortableFolder(root: Folder) {
  const first = await checkedManifest(await root.read('', manifest));
  if (!first.root) throw new Error('Choose a notebook folder');
  const pending = [{ path: '', dir: first }];
  const notes = new Map<string, Note>();
  const files = new Map<string, Frontmatter>();
  const attachments = new Map<string, ArchivedAttachment>();
  for (const {path, dir} of pending) {
    const used = new Set<string>();
    function claim(name: string) {
      const key = lower(component(name));
      if (used.has(key)) throw new Error('Duplicate file');
      used.add(key);
    }
    for (const {name, checksum} of dir.folders) {
      claim(name);
      const child = join(path, name);
      const nested = await checkedManifest(await root.read(child, manifest), first.instance);
      if (nested.root || nested.checksum !== checksum) throw new Error('Incomplete notebook');
      pending.push({ path: child, dir: nested });
    }
    for (const record of dir.notes) {
      const { id, file, database, cover, parentId, position, archivedAt, updatedAt, icon, font } = record;
      claim(file);
      if (!/\.md$/i.test(file) || notes.has(id)) throw new Error('Invalid note record');
      const parsed = parseMarkdown(await root.read(path, file));
      if (parsed.id !== id || parsed.title === undefined) throw new Error('Mismatched note identity');
      if (cover?.image?.startsWith(assets + '/')) {
        const name = cover.image.slice(assets.length + 1);
        if (!name.endsWith('.webp')) throw new Error('Invalid cover');
        cover.image = 'data:image/webp;base64,' + await attachmentBase64(await verifiedAsset(root, assets, name));
      }
      const note: Note = { id, title: parsed.title, markdown: parsed.markdown, icon, font, parentId, position, archivedAt, updatedAt,
        ...(database && { databaseData: JSON.stringify(database) }), ...(cover && { coverData: JSON.stringify(cover) }) };
      for (const f of noteAttachments(note)) {
        if (attachments.has(f.id)) continue;
        const blob = await verifiedAsset(root, assets, attachmentName(f));
        if (blob.size !== f.size) throw new Error('Incorrect attachment size');
        attachments.set(f.id, {id:f.id, data:await attachmentBase64(blob)});
      }
      notes.set(id, note);
      files.set(id, parsed);
    }
    for (const entry of await root.list(path)) {
      if (!entry.directory && !entry.name.startsWith('.') && /\.md$/i.test(entry.name) && !used.has(lower(entry.name))) {
        throw new Error('Unsynced Markdown file');
      }
    }
  }
  const restored = Array.from(notes.values(), note => {
    const parent = note.parentId ? notes.get(note.parentId) : undefined;
    return mergeFields(note, parent, files.get(note.id)!.properties).note;
  });
  return makeNotebookArchive(first.name, restored, [...attachments.values()]);
}

export async function pickPortableFolder() {
  const root = await pickImportDirectory();
  return navigator.locks.request('notes-markdown-folder', () => readPortableFolder(root));
}

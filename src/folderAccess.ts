import { Capacitor, registerPlugin } from '@capacitor/core';

export const folderLock = 'notes-markdown-folder';

export type Entry = { name: string; directory: boolean; size?: number; modified?: number };
export interface Folder {
  list(directory: string, create?: boolean): Promise<Entry[]>;
  read(directory: string, name: string): Promise<string>;
  // Only web builds with binary folder access publish portable notebooks.
  assets?: {
    read(directory: string, name: string): Promise<Blob>;
    create(directory: string, name: string, data: Blob): Promise<void>;
  };
  // Only for providers with a non-recursive, empty-directory operation.
  removeEmpty?(directory: string): Promise<void>;
  // null means the path must be unused. Only remove a file we have just verified.
  replace(directory: string, name: string, expected: string | null, data: string | null): Promise<void>;
}

type AccessHandle = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  values(): AsyncIterable<FileSystemHandle>;
};
type Picker = { showDirectoryPicker?: (options: { mode: 'readwrite' | 'read'; id: string }) => Promise<AccessHandle> };
const picker = window as Window & Picker;
const android = Capacitor.getPlatform() === 'android';
export const supportsFolders = import.meta.env.MODE !== 'demo' && !!navigator.locks && (android || !!picker.showDirectoryPicker);
export const canImportFolder = supportsFolders && !android && !!picker.showDirectoryPicker;
export async function pickImportDirectory() {
  if (!canImportFolder) throw new Error('Folder import unavailable');
  return browserFolder(await picker.showDirectoryPicker!({ mode: 'read', id: 'notes-import' }));
}

const native = registerPlugin<{
  choose(): Promise<{ connected: boolean }>;
  status(): Promise<{ connected: boolean }>;
  forget(): Promise<void>;
  list(options: { directory: string; create: boolean }): Promise<{ entries: Entry[] }>;
  read(options: { directory: string; name: string }): Promise<{ data: string }>;
  replace(options: { directory: string; name: string; expected: string | null; data: string | null }): Promise<void>;
}>('MarkdownFolder');

const phone: Folder = {
  async list(directory, create = false) { return (await native.list({directory, create})).entries; },
  async read(directory, name) { return (await native.read({directory, name})).data; },
  replace(directory, name, expected, data) { return native.replace({directory, name, expected, data}); },
};

// Handles and last common versions stay on this device. No account or folder path
// is sent to the sync server, or placed in the notebook's portable export.
let database: Promise<IDBDatabase> | undefined;
export async function folderState<T>(key: string, value?: T | null): Promise<T | undefined> {
  const db = await (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('notes-markdown', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('local');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  }));
  return new Promise((resolve, reject) => {
    const tx = db.transaction('local', value === undefined ? 'readonly' : 'readwrite');
    const store = tx.objectStore('local');
    const request = value === undefined ? store.get(key) : value === null ? store.delete(key) : store.put(value, key);
    tx.oncomplete = () => resolve(value === undefined ? request.result : undefined);
    tx.onabort = () => reject(tx.error);
  });
}

const mode = 'readwrite';
export async function chooseFolder() {
  if (android) return (await native.choose()).connected;
  const previous = await folderState<AccessHandle>('root');
  if (previous && await previous.queryPermission({ mode }) !== 'granted') {
    return await previous.requestPermission({ mode }) === 'granted';
  }
  const handle = await picker.showDirectoryPicker!({ mode, id: 'notes-markdown' });
  await folderState('root', handle);
  return true;
}

export async function forgetFolder() {
  if (android) await native.forget();
  else await folderState('root', null);
}

export async function openFolder(): Promise<Folder | undefined> {
  if (android) return (await native.status()).connected ? phone : undefined;
  const root = await folderState<AccessHandle>('root');
  if (!root) return;
  if (await root.queryPermission({ mode }) !== 'granted') throw new Error('Permission required');
  return browserFolder(root);
}

export function browserFolder(root: FileSystemDirectoryHandle): Folder {
  // Handles are local to one scan and resolved only through the granted root.
  const handles = new Map<string, FileSystemDirectoryHandle>();
  async function child(directory: string, create = false): Promise<FileSystemDirectoryHandle> {
    if (!directory) return root;
    const cached = handles.get(directory);
    if (cached) return cached;
    const at = directory.lastIndexOf('/');
    const name = directory.slice(at + 1);
    if (!name || name === '.' || name === '..' || name.includes('\\')) throw new Error('Invalid folder name');
    const parent = at < 0 ? root : await child(directory.slice(0, at));
    const handle = await parent.getDirectoryHandle(name, {create});
    handles.set(directory, handle);
    return handle;
  }
  async function text(handle: FileSystemFileHandle) {
    const file = await handle.getFile();
    if (file.size > 16 * 1024 * 1024) throw new Error('Large Markdown file');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  }
  return {
    async list(directory, create = false) {
      if (!directory) handles.clear();
      const dir = directory ? await child(directory, create) : root;
      const entries: Entry[] = [];
      const files: FileSystemFileHandle[] = [];
      for await (const handle of (dir as AccessHandle).values()) {
        if (directory && handle.kind === 'file' && /\.md$/i.test(handle.name)) files.push(handle as FileSystemFileHandle);
        else entries.push({name: handle.name, directory: handle.kind === 'directory'});
      }
      for (let i = 0; i < files.length; i += 24) {
        await Promise.all(files.slice(i, i + 24).map(async handle => {
          const file = await handle.getFile();
          entries.push({name: handle.name, directory: false, size: file.size, modified: file.lastModified});
        }));
      }
      return entries;
    },
    assets: {
      async read(directory, name) {
        return (await (await child(directory)).getFileHandle(name)).getFile();
      },
      async create(directory, name, data) {
        const dir = await child(directory, true);
        const file = await dir.getFileHandle(name, { create: true });
        if ((await file.getFile()).size) throw new Error('Asset already exists');
        const stream = await file.createWritable();
        try {
          await stream.write(data);
          if ((await file.getFile()).size) throw new Error('Asset changed during write');
          await stream.close();
        } catch (error) {
          await stream.abort().catch(() => {});
          throw error;
        }
      },
    },
    async removeEmpty(directory) {
      const at = directory.lastIndexOf('/');
      if (at < 1) throw new Error('Cannot remove a notebook folder');
      await (await child(directory.slice(0, at))).removeEntry(directory.slice(at + 1), {recursive: false});
      handles.delete(directory);
    },
    async read(directory, name) {
      return text(await (await child(directory)).getFileHandle(name));
    },
    async replace(directory, name, expected, data) {
      const dir = await child(directory);
      let file: FileSystemFileHandle;
      try {
        file = await dir.getFileHandle(name);
        if (expected === null || await text(file) !== expected) throw new Error('File changed');
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotFoundError' && expected === null && data !== null)) throw error;
        file = await dir.getFileHandle(name, {create: true});
      }
      if (data === null) return dir.removeEntry(name);
      const stream = await file.createWritable();
      try {
        await stream.write(data);
        if (await text(file) !== (expected ?? '')) throw new Error('File changed during write');
        await stream.close();
      } catch (error) {
        await stream.abort().catch(() => {});
        throw error;
      }
    },
  };
}

import type { Note } from './noteModel';
import type { Checkpoint } from './notes';

const stores = ['notes', 'headers', 'checkpoints', 'dirty'];
let opening: Promise<IDBDatabase> | undefined;
const initialized = new Map<string, Promise<void>>();

function open() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('notes-library', 1);
    req.onupgradeneeded = () => { for (const name of stores) req.result.createObjectStore(name); };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); opening = undefined; initialized.clear(); };
      resolve(req.result);
    };
    req.onerror = () => { opening = undefined; reject(req.error); };
  });
}
function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}
const range = (id: string) => IDBKeyRange.bound([id], [id, []]);
async function write<T>(db: IDBDatabase, task: (tx: IDBTransaction) => T | Promise<T>) {
  const tx = db.transaction(stores, 'readwrite');
  const done = complete(tx);
  try {
    const result = await task(tx);
    await done;
    return result;
  } catch (error) {
    // Synchronous clone/quota errors must also roll back earlier writes.
    try { tx.abort(); } catch { /* Already aborted by IndexedDB. */ }
    await done.catch(() => {});
    throw error;
  }
}

function put(tx: IDBTransaction, id: string, note: Note) {
  const { markdown, coverData, ...metadata } = note;
  const key = [id, note.id];
  tx.objectStore('notes').put(note, key);
  tx.objectStore('headers').put({ ...metadata, markdown: '', partial: true }, key);
}

// The marker, records, and checkpoint commit together. Never discard an unverified legacy copy.
export function ensureLibrary(id: string, key: string, parse: (data: unknown) => Note[]) {
  const pending = initialized.get(id);
  if (pending) return pending;
  async function migrate() {
    const db = await open();
    const raw = localStorage.getItem(key);
    const migrated = await write(db, async tx => {
      const marker = tx.objectStore('checkpoints');
      if (await request(marker.count(id))) return false;
      const source = raw ? JSON.parse(raw) : [];
      const notes = parse(Array.isArray(source) ? source : source.notes);
      const expected = new Map(notes.map(n => [n.id, n]));
      if (expected.size !== notes.length) throw new Error('Duplicate note');
      for (const note of notes) put(tx, id, note);
      const state = source.checkpoint ?? null;
      marker.put(state, id);
      const [saved, checkpoint] = await Promise.all([
        request(tx.objectStore('notes').getAll(range(id))), request(marker.get(id)),
      ]);
      if (saved.length !== notes.length || JSON.stringify(checkpoint) !== JSON.stringify(state) ||
          saved.some(n => JSON.stringify(n) !== JSON.stringify(expected.get(n.id)))) {
        throw new Error('Migration verification failed');
      }
      return true;
    });
    if (migrated && raw && localStorage.getItem(key) === raw) localStorage.removeItem(key);
  }
  const task = migrate().catch(error => { initialized.delete(id); throw error; });
  initialized.set(id, task);
  return task;
}

export async function discardSample(id: string) {
  if (!id.startsWith('demo-')) throw new Error('Expected a demo notebook');
  await write(await open(), tx => {
    for (const name of stores) tx.objectStore(name).delete(name === 'checkpoints' ? id : range(id));
    initialized.delete(id);
  });
}

export async function records(id: string, ids?: string[], headers = false): Promise<Note[]> {
  const name = headers ? 'headers' : 'notes';
  const store = (await open()).transaction(name).objectStore(name);
  if (!ids) return request(store.getAll(range(id)));
  const rows = await Promise.all(ids.map(note => request<Note | undefined>(store.get([id, note]))));
  return rows.filter((n): n is Note => !!n);
}

export async function checkpoint(id: string): Promise<Checkpoint | null> {
  return request((await open()).transaction('checkpoints').objectStore('checkpoints').get(id));
}

export async function pendingIds(id: string) {
  const keys = await request((await open()).transaction('dirty').objectStore('dirty').getAllKeys(range(id)));
  return keys.map(key => (key as string[])[1]!);
}

export async function commit(id: string, updates: Note[], removed: string[] = [], sync?: { state: Checkpoint; clear: string[] }) {
  if (updates.some(n => n.partial)) throw new Error('Cannot save a partial note');
  await write(await open(), tx => {
    for (const note of updates) put(tx, id, note);
    for (const noteId of removed) {
      tx.objectStore('notes').delete([id, noteId]);
      tx.objectStore('headers').delete([id, noteId]);
    }
    const dirty = tx.objectStore('dirty');
    if (sync) {
      tx.objectStore('checkpoints').put(sync.state, id);
      for (const key of sync.clear) dirty.delete([id, key]);
    } else {
      for (const key of [...updates.map(n => n.id), ...removed]) dirty.put(1, [id, key]);
    }
  });
}

// Disposable projection only. Never let a quota failure block the primary store.
export type Task = { label: string; checked: boolean; offset: number };
export type Heading = { title: string; level: number };
export type Entry = { id: string; updatedAt: number; display: string; folded: string;
  tasks?: Task[]; headings?: Heading[]; links?: { id: string; excerpt: string }[] };
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('notes-search', 2);
    req.onupgradeneeded = () => {
      if (req.result.objectStoreNames.contains('text')) req.result.deleteObjectStore('text');
      req.result.createObjectStore('text');
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); opening = undefined; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}
const range = (id: string) => IDBKeyRange.bound([id], [id, []]);
export async function cachedText(notebook: string): Promise<Entry[]> {
  try {
    const db = await database();
    return await new Promise<Entry[]>((resolve, reject) => {
      const req = db.transaction('text').objectStore('text').getAll(range(notebook));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch { return []; }
}
export async function cacheText(notebook: string, entries: Entry[], remove: string[] | 'all' = []) {
  if (!entries.length && !remove.length) return;
  try {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('text', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const store = tx.objectStore('text');
      if (remove === 'all') store.delete(range(notebook));
      else for (const id of remove) store.delete([notebook, id]);
      for (const entry of entries) store.put(entry, [notebook, entry.id]);
    });
  } catch { /* Rebuild on the next launch. */ }
}

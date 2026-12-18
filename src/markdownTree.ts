import type { Entry, Folder } from './folderAccess';
import type { Note } from './noteModel';

export const lower = (s: string) => s.normalize('NFC').toLowerCase();
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const join = (dir: string, name: string) => dir ? dir + '/' + name : name;

export function safe(name: string) {
  const clean = Array.from(name.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim())
    .slice(0, 55).join('').replace(/^[. ]+|[. ]+$/g, '') || 'Untitled';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? '_' + clean : clean;
}

type Branch = { id: string; marker: string };
type Location = { path: string; parentId: string | null };

// Paths are relative to one notebook. A marker travels with each branch so
// Explorer can move a whole folder without changing the links among its notes.
export async function scanTree(root: Folder, book: string, entries: Entry[], marker: string, instance: string) {
  const branches = new Map<string, Branch>();
  const occupied = new Map<string, string>();
  const files: Entry[] = [];
  const manifests = new Set<string>();
  const queue = [{ dir: '', entries }];
  for (const {dir, entries} of queue) {
    for (const entry of entries) {
      const path = join(dir, entry.name);
      occupied.set(lower(path), path);
      if (entry.name === '.notes.json') manifests.add(dir);
      if (entry.name.startsWith('.')) continue;
      if (!entry.directory) {
        if (/\.md$/i.test(entry.name)) files.push({...entry, name: path});
        continue;
      }
      const children = await root.list(join(book, path));
      if (!children.some(item => item.name === marker && !item.directory)) continue;
      const raw = await root.read(join(book, path), marker);
      const data = JSON.parse(raw);
      if (data.instance !== instance || typeof data.parent !== 'string' || !data.parent) continue;
      branches.set(path, {id: data.parent, marker: raw});
      queue.push({dir: path, entries: children});
    }
  }

  function parent(path: string, id?: string): string | null {
    const dir = dirname(path);
    const owner = branches.get(dir)?.id;
    // Projects/Projects.md belongs to the enclosing notebook, not to itself.
    return owner && owner === id ? branches.get(dirname(dir))?.id ?? null : owner ?? null;
  }

  function location(path: string) {
    const dir = dirname(path);
    if (dir && !branches.has(dir)) throw new Error('Unmanaged directory');
    return dir ? join(book, dir) : book;
  }
  const read = (path: string) => root.read(location(path), basename(path));
  const replace = (path: string, expected: string | null, data: string | null) =>
    root.replace(location(path), basename(path), expected, data);

  const active = new Set<string>();
  async function ensureBranch(path: string, id: string) {
    if (!branches.has(path)) {
      const existing = await root.list(join(book, path), true);
      if (existing.length) throw new Error('Directory in use');
      const raw = JSON.stringify({instance, parent: id});
      await root.replace(join(book, path), marker, null, raw);
      branches.set(path, {id, marker: raw});
      occupied.set(lower(path), path);
    }
    active.add(path);
  }

  // Allocate sibling names independently at each level. Never re-use a path
  // occupied by an unrelated entry, including case-only collisions on Windows.
  async function plan(notes: Note[], current: Map<string, Entry>) {
    const result = new Map<string, Location>();
    const children = new Map<string | null, Note[]>();
    const ids = new Set(notes.map(n => n.id));
    for (const note of notes) {
      const parent = note.parentId && ids.has(note.parentId) ? note.parentId : null;
      const group = children.get(parent) ?? [];
      group.push(note);
      children.set(parent, group);
    }
    const pending: { id: string | null; dir: string }[] = [{ id: null, dir: '' }];
    for (const {id, dir} of pending) {
      for (const note of children.get(id) ?? []) {
        const base = safe(note.title);
        const branch = children.has(note.id);
        const own = current.get(note.id)?.name;
        for (let i = 1; ; i++) {
          const stem = i === 1 ? base : base + ' (' + i + ')';
          let folder = dir;
          if (branch) {
            const wanted = join(dir, stem);
            const existing = occupied.get(lower(wanted));
            if (existing && branches.get(existing)?.id !== note.id) continue;
            folder = existing ?? wanted;
          }
          const candidate = join(folder, (branch ? basename(folder) : stem) + '.md');
          const existing = occupied.get(lower(candidate));
          if (existing && existing !== own) continue;
          if (branch) {
            // A restricted name or a path beyond the provider's limit must
            // leave this branch in place without blocking the other branches.
            try { await ensureBranch(folder, note.id); } catch { break; }
            pending.push({id: note.id, dir: folder});
          }
          const path = existing ?? candidate;
          occupied.set(lower(path), path);
          result.set(note.id, {path, parentId: note.parentId});
          break;
        }
      }
    }
    return result;
  }

  async function prune(removeManifest?: (path: string) => Promise<void>) {
    if (!root.removeEmpty) return;
    for (const [dir, branch] of Array.from(branches).reverse()) {
      if (active.has(dir)) continue;
      const path = join(book, dir);
      const entries = await root.list(path);
      if (!entries.some(e => e.name === marker) || entries.some(e => e.name !== marker && e.name !== '.notes.json')) continue;
      if (entries.length > 1) {
        if (!removeManifest) continue;
        await removeManifest(path);
      }
      await root.replace(path, marker, branch.marker, null);
      await root.removeEmpty(path);
    }
  }
  return {files, parent, read, replace, plan, prune, manifests};
}

export type MarkdownTree = Awaited<ReturnType<typeof scanTree>>;

import { folderState, type Entry, type Folder } from './folderAccess';
import { listNotes, saveFolderEdit } from './notes';
import type { Notebook } from './notebooks';
import type { Note } from './noteModel';

type Baseline = {
  id: string; path: string; title: string; body: string; raw: string; updatedAt: number;
  size?: number; modified?: number; checked: number;
};
type Disk = { entry: Entry; raw: string; id?: string; title?: string; markdown: string };
export type Report = { changed: boolean; errors: number; conflicts: number; count: number };
const lower = (s: string) => s.normalize('NFC').toLowerCase();

async function digest(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
}

function safe(name: string) {
  const clean = Array.from(name.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim())
    .slice(0, 55).join('').replace(/^[. ]+|[. ]+$/g, '') || 'Untitled';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? '_' + clean : clean;
}

function available(name: string, suffix: string, used: Set<string>) {
  const base = safe(name);
  let result = base + suffix;
  for (let i = 2; used.has(lower(result)); i++) result = base + ' (' + i + ')' + suffix;
  used.add(lower(result));
  return result;
}

// Never adopt an unrelated directory, even if its name happens to match.
async function directoryFor(root: Folder, notebook: Notebook) {
  const connection = notebook.connection;
  const owner = await digest(connection ? connection.server + '/' + connection.workspace : 'local/' + notebook.id);
  const marker = '.notes-' + owner + '.json';
  const previous = await folderState<string>(marker);
  const entries = await root.list('');
  const folders = entries.filter(e => e.directory);
  const name = safe(notebook.name);
  folders.sort((a, b) => Number(b.name === previous) - Number(a.name === previous));
  for (const dir of folders) {
    if (dir.name !== previous && dir.name !== name && !dir.name.startsWith(name + ' (')) continue;
    const files = await root.list(dir.name);
    if (!files.some(f => f.name === marker && !f.directory)) continue;
    const instance = JSON.parse(await root.read(dir.name, marker)).instance;
    if (typeof instance !== 'string' || !/^[a-f0-9-]{36}$/.test(instance)) throw new Error('Invalid marker');
    if (dir.name !== previous) await folderState(marker, dir.name);
    return { dir: dir.name, files, key: owner + '/' + instance };
  }
  const dir = available(name, '', new Set(entries.map(e => lower(e.name))));
  const files = await root.list(dir, true);
  if (files.length) throw new Error('Directory in use');
  const instance = crypto.randomUUID();
  await root.replace(dir, marker, null, JSON.stringify({instance}));
  await folderState(marker, dir);
  return { dir, files, key: owner + '/' + instance };
}

const format = (n: Note) => '---\nnotes-id: ' + JSON.stringify(n.id) + '\ntitle: ' + JSON.stringify(n.title) + '\n---\n' + n.markdown;
const body = (s: string) => s.replace(/\r\n?/g, '\n');

async function load(root: Folder, dir: string, entry: Entry): Promise<Disk> {
  const raw = await root.read(dir, entry.name);
  const text = body(raw.replace(/^\uFEFF/, ''));
  if (!text.startsWith('---\nnotes-id:')) return { entry, raw, markdown: text };
  const header = /^---\nnotes-id: (.*)\ntitle: (.*)\n---(?:\n|$)/.exec(text);
  if (!header) throw new Error('Invalid Notes header');
  const id = JSON.parse(header[1]!);
  const field = header[2]!.trim();
  const title = field.startsWith('"') ? JSON.parse(field) : field;
  if (typeof id !== 'string' || !id || typeof title !== 'string') throw new Error('Invalid Notes fields');
  return { entry, raw, id, title, markdown: text.slice(header[0].length) };
}

async function reconcile(notebook: string, note: Note, disk: Disk, base: Baseline | undefined, report: Report) {
  const title = disk.title ?? base?.title ?? note.title;
  const localBody = body(note.markdown);
  if (title === note.title && disk.markdown === localBody) return note;
  const fileTitle = title !== base?.title;
  const fileBody = await digest(disk.markdown) !== base?.body;
  const useBody = fileBody && disk.markdown !== localBody;
  const useTitle = fileTitle && title !== note.title;
  if (!useTitle && !useBody) return note;
  const conflict = (useTitle && note.title !== base?.title) || (useBody && await digest(localBody) !== base?.body);
  const saved = await saveFolderEdit(notebook, note, { ...note, title: useTitle ? title : note.title,
    markdown: useBody ? disk.markdown : note.markdown }, conflict);
  report.changed = true;
  if (conflict) report.conflicts++;
  return saved;
}

// A scan reads headers and directory stats. Hydrate only changed rows, and
// occasionally recheck bytes for providers with coarse modification times.
export async function syncFolder(root: Folder, notebook: Notebook, full = false): Promise<Report> {
  const report: Report = { changed: false, errors: 0, conflicts: 0, count: 0 };
  const { dir, files, key } = await directoryFor(root, notebook);
  const state = new Map((await folderState<Baseline[]>(key) ?? []).map(b => [b.id, b]));
  const paths = new Map(Array.from(state.values(), b => [b.path, b]));
  const used = new Set(files.map(e => lower(e.name)));
  const headers = await listNotes(notebook.id, undefined, true);
  const notes = new Map(headers.map(n => [n.id, n]));
  const disk = new Map<string, Disk>();
  const skip = new Set<string>();
  const added: Disk[] = [];
  let dirty = false;
  const remember = async (n: Note, path: string, raw: string, stat?: Entry) => {
    state.set(n.id, {id: n.id, path, title: n.title, updatedAt: n.updatedAt, raw: await digest(raw),
      body: await digest(body(n.markdown)), size: stat?.size, modified: stat?.modified, checked: Date.now()});
    dirty = true;
  };
  for (const file of files) {
    if (file.directory || file.name.startsWith('.') || !/\.md$/i.test(file.name)) continue;
    const base = paths.get(file.name);
    if (!full && base && file.modified && file.modified === base.modified && base.size === file.size &&
        notes.get(base.id)?.updatedAt === base.updatedAt && Date.now() - base.checked < 120000) {
      skip.add(base.id);
      continue;
    }
    try {
      const current = await load(root, dir, file);
      // A truncate-and-rewrite save can temporarily expose a zero-byte file.
      if (base && !current.raw) throw new Error('Empty file without its header');
      const id = current.id ?? base?.id;
      if (!id) { added.push(current); continue; }
      if ((base && base.id !== id) || disk.has(id) || skip.has(id)) {
        skip.add(id);
        throw new Error('Conflicting file identities');
      }
      disk.set(id, current);
    } catch {
      if (base) skip.add(base.id);
      report.errors++;
    }
  }

  // A missing file never deletes a note. Delete in Notes, and only remove the
  // corresponding file when its bytes still match the last successful write.
  for (const [id, file] of disk) {
    if (notes.has(id) || skip.has(id)) continue;
    const base = state.get(id);
    if (!base || base.path !== file.entry.name || base.raw !== await digest(file.raw)) {
      report.errors++;
      continue;
    }
    try {
      await root.replace(dir, base.path, file.raw, null);
      state.delete(id);
      dirty = true;
    } catch { report.errors++; }
  }

  for (const [id, base] of state) {
    if (!notes.has(id) && !disk.has(id) && !used.has(lower(base.path))) {
      state.delete(id);
      dirty = true;
    }
  }

  const pending = headers.filter(n => !skip.has(n.id));
  for (let offset = 0; offset < pending.length; offset += 40) {
    const batch = pending.slice(offset, offset + 40);
    for (let note of await listNotes(notebook.id, batch.map(n => n.id))) {
      const file = disk.get(note.id);
      const base = state.get(note.id);
      try {
        if (file) note = await reconcile(notebook.id, note, file, base, report);
        const renamed = base && base.title !== note.title && safe(base.title) !== safe(note.title);
        const path = file && !renamed ? file.entry.name : available(note.title, '.md', used);
        const data = format(note);
        if (file && path === file.entry.name && file.title === note.title && file.markdown === body(note.markdown)) {
          await remember(note, path, file.raw, file.entry);
        } else {
          const move = file && file.entry.name !== path;
          await root.replace(dir, path, move ? null : file?.raw ?? null, data);
          if (move) await root.replace(dir, file.entry.name, file.raw, null);
          await remember(note, path, data);
        }
      } catch { report.errors++; }
    }
  }
  let position = headers.reduce((min, n) => Math.min(min, n.position), 0);
  for (const file of added) {
    try {
      // Persist the new identity first, so a failed write or a crash cannot
      // insert a second note when the same plain Markdown file is retried.
      const path = file.entry.name;
      const slot = key + '/' + path;
      const id = await folderState<string>(slot) ?? crypto.randomUUID();
      await folderState(slot, id);
      const [existing] = await listNotes(notebook.id, [id]);
      const note = existing ?? await saveFolderEdit(notebook.id, undefined, {
        id, title: path.slice(0, -3), markdown: file.markdown, font: 'sans', icon: null,
        parentId: null, archivedAt: null, position: --position, updatedAt: Date.now(),
      });
      report.changed = true;
      if (note.markdown !== file.markdown) throw new Error('Changed during import');
      const data = format(note);
      await root.replace(dir, path, file.raw, data);
      await remember(note, path, data);
      await folderState(slot, null);
    } catch { report.errors++; }
  }
  if (dirty) await folderState(key, Array.from(state.values()));
  report.count = state.size;
  return report;
}

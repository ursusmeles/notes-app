import { folderState, type Entry, type Folder } from './folderAccess';
import { hydrate, listNotes, saveFolderEdit } from './notes';
import { basename, lower, safe, scanTree, type MarkdownTree } from './markdownTree';
import type { Notebook } from './notebooks';
import { asDraft } from './databaseModel';
import type { Note } from './noteModel';
import { fieldsMatch, fieldsOf, formatMarkdown, mergeFields, parseMarkdown, type Field, type Frontmatter } from './markdownProperties';
import { assetWriter, publishMetadata, removeManifest, type Metadata } from './portableFolder';
import { mergeText, mergeTextLimit } from '../shared/mergeNotes.mjs';

type Baseline = {
  id: string; path: string; title: string; body: string; raw: string; updatedAt: number;
  // Device-only. Blobs let IndexedDB load the index without decoding every
  // note on each scan. Older checkpoints have only the digest.
  text?: Blob | null;
  // Absent on the old flat layout. Its file locations never imply a move.
  parentId?: string | null;
  fields?: Field[];
  record?: Metadata;
  size?: number; modified?: number; checked: number;
};
type Disk = Frontmatter & { entry: Entry; raw: string };
export type Report = { changed: boolean; errors: number; conflicts: number };

async function digest(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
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
    return { dir: dir.name, files, marker, instance, key: owner + '/' + instance };
  }
  const dir = available(name, '', new Set(entries.map(e => lower(e.name))));
  const files = await root.list(dir, true);
  if (files.length) throw new Error('Directory in use');
  const instance = crypto.randomUUID();
  await root.replace(dir, marker, null, JSON.stringify({instance}));
  await folderState(marker, dir);
  return { dir, files, marker, instance, key: owner + '/' + instance };
}

const body = (s: string) => s.replace(/\r\n?/g, '\n');

async function load(tree: MarkdownTree, entry: Entry, newEntry = false): Promise<Disk> {
  const raw = await tree.read(entry.name);
  return { entry, raw, ...parseMarkdown(raw, newEntry) };
}

async function reconcile(notebook: string, note: Note, disk: Disk, base: Baseline | undefined,
  report: Report, tree: MarkdownTree, notes: Map<string, Note>) {
  const fileParent = tree.parent(disk.entry.name, note.id);
  const moved = base?.parentId !== undefined && base.path !== disk.entry.name && fileParent !== base.parentId;
  if (moved && note.parentId !== base.parentId && note.parentId !== fileParent) throw new Error('Conflicting moves');
  const parentId = moved ? fileParent : note.parentId;
  const parent = note.parentId ? notes.get(note.parentId) : undefined;
  const merged = mergeFields(note, parent, disk.properties, base?.fields);
  const title = disk.title ?? base?.title ?? note.title;
  const localBody = body(note.markdown);
  const useBody = disk.markdown !== localBody && await digest(disk.markdown) !== base?.body;
  const useTitle = title !== base?.title && title !== note.title;
  let conflict = merged.conflict || (useTitle && note.title !== base?.title);
  let markdown = useBody ? disk.markdown : note.markdown;
  if (useBody && await digest(localBody) !== base?.body) {
    const combined = base?.text ? mergeText(await base.text.text(), localBody, disk.markdown) : null;
    if (combined === null) conflict = true;
    else markdown = combined;
  }
  if (!useTitle && markdown === note.markdown && parentId === note.parentId && merged.note === note) return note;
  // An external editor may still be saving the file while we scan other notes.
  if (await tree.read(disk.entry.name) !== disk.raw) throw new Error('File changed during import');
  const saved = await saveFolderEdit(notebook, note, { ...merged.note, parentId, title: useTitle ? title : note.title,
    markdown }, conflict);
  report.changed = true;
  if (conflict) report.conflicts++;
  return saved;
}

type Move = { from: string; to: string; original: string; copy: string };

// The file API cannot atomically move a file on every platform. Keep a single
// durable receipt until the copy has been checked and the source removed.
async function moveFile(tree: MarkdownTree, key: string, file: Disk, to: string, data: string) {
  const from = file.entry.name;
  await folderState<Move>(key, {from, to, original: await digest(file.raw), copy: await digest(data)});
  await tree.replace(to, null, data);
  if (await tree.read(to) !== data) throw new Error('Copy verification failed');
  await tree.replace(from, file.raw, null);
  await folderState(key, null);
}

async function resumeMove(tree: MarkdownTree, key: string) {
  const move = await folderState<Move>(key);
  if (!move) return;
  const {from, to, original, copy} = move;
  if (tree.files.some(f => f.name === from) && tree.files.some(f => f.name === to)) {
    const source = await tree.read(from);
    const target = await tree.read(to);
    // createWritable can leave an empty destination if the app stops before close.
    if (!target || await digest(target) === copy) {
      // If the source changed in the meantime, retry from that edited file.
      const unchanged = !!target && await digest(source) === original;
      const path = unchanged ? from : to;
      await tree.replace(path, unchanged ? source : target, null);
      tree.files.splice(tree.files.findIndex(f => f.name === path), 1);
    }
    // A changed target is left alone. Duplicate identities will stop both
    // writes below without blocking other notes on subsequent scans.
  }
  await folderState(key, null);
}

// A scan reads headers and directory stats. Hydrate only changed rows, and
// occasionally recheck bytes for providers with coarse modification times.
export async function syncFolder(root: Folder, notebook: Notebook, full = false): Promise<Report> {
  const report: Report = { changed: false, errors: 0, conflicts: 0 };
  const { dir, files, key, marker, instance } = await directoryFor(root, notebook);
  const tree = await scanTree(root, dir, files, marker, instance);
  const journal = 'moving/' + key;
  await resumeMove(tree, journal);
  const state = new Map((await folderState<Baseline[]>(key) ?? []).map(b => [b.id, b]));
  const paths = new Map(Array.from(state.values(), b => [b.path, b]));
  const headers = await listNotes(notebook.id, undefined, true);
  const notes = new Map(headers.map(n => [n.id, n]));
  const writer = root.assets && assetWriter(root, dir, notebook);
  const properties = (note: Note) => writer ? fieldsOf(note, note.parentId ? notes.get(note.parentId) : undefined) : [];
  function upToDate(note: Note | undefined, base: Baseline) {
    if (!note || base.text === undefined || note.updatedAt !== base.updatedAt) return false;
    if (!writer) return true;
    const saved = base.record;
    return saved && saved.parentId === note.parentId && saved.position === note.position &&
      saved.archivedAt === note.archivedAt && saved.icon === note.icon && saved.font === note.font &&
      JSON.stringify(saved.database) === note.databaseData && JSON.stringify(base.fields) === JSON.stringify(properties(note));
  }
  const current = new Map<string, Entry>();
  const disk = new Map<string, Disk>();
  const skip = new Set<string>();
  const added: Disk[] = [];
  let dirty = false;
  const remember = async (n: Note, path: string, raw: string, stat?: Entry, imported?: Disk) => {
    const previous = state.get(n.id);
    const markdown = imported?.markdown ?? body(n.markdown);
    const hash = await digest(markdown);
    const text = previous?.body === hash && previous.text !== undefined ? previous.text :
      markdown.length > mergeTextLimit ? null : new Blob([markdown]);
    const fields = properties(n);
    if (imported && previous?.fields) {
      // The record may contain local changes that have not yet reached disk.
      // Keep old values for the properties still unchanged in that file.
      for (const [index, field] of fields.entries()) {
        const old = previous.fields.find(f => f.id === field.id);
        if (old && JSON.stringify(imported.properties.get(old.key)) === JSON.stringify(old.shown)) fields[index] = old;
      }
    }
    state.set(n.id, {fields, record: imported ? undefined : await writer?.(n),
      id: n.id, path, parentId: imported ? tree.parent(path, n.id) : n.parentId, title: imported?.title ?? n.title,
      updatedAt: n.updatedAt, raw: await digest(raw), body: hash, text,
      size: stat?.size, modified: stat?.modified, checked: Date.now()});
    dirty = true;
  };

  for (const entry of tree.files) {
    const base = paths.get(entry.name);
    try {
      if (!full && base && entry.modified && entry.modified === base.modified && base.size === entry.size &&
          upToDate(notes.get(base.id), base) && Date.now() - base.checked < 120000) {
        if (current.has(base.id)) throw new Error('Duplicate file');
        current.set(base.id, entry);
        continue;
      }
      const file = await load(tree, entry, !base && !!writer && !!tree.parent(entry.name));
      if (base && (!file.raw || (!file.id && /^\uFEFF?---\r?\n/.test(file.raw)))) throw new Error('Missing Notes header');
      const id = file.id ?? base?.id;
      if (!id) { added.push(file); continue; }
      if ((base && base.id !== id) || current.has(id)) {
        skip.add(id);
        throw new Error('Conflicting file identities');
      }
      current.set(id, entry);
      disk.set(id, file);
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
      await tree.replace(base.path, file.raw, null);
      state.delete(id);
      dirty = true;
    } catch { report.errors++; }
  }
  for (const id of state.keys()) {
    if (!notes.has(id) && !current.has(id) && !skip.has(id)) {
      state.delete(id);
      dirty = true;
    }
  }

  // Import moves before computing output paths. Moving a parent changes
  // descendants' paths even when their own content and timestamps did not change.
  const changed = headers.filter(n => disk.has(n.id) && !skip.has(n.id));
  for (let offset = 0; offset < changed.length; offset += 40) {
    const batch = changed.slice(offset, offset + 40);
    for (const note of await listNotes(notebook.id, batch.map(n => n.id))) {
      try {
        const file = disk.get(note.id)!;
        const saved = await reconcile(notebook.id, note, file, state.get(note.id), report, tree, notes);
        notes.set(note.id, saved);
        // The import succeeded even if writing the combined version fails.
        // Retry against the exact file we consumed, never replay its changes.
        if (saved !== note) await remember(saved, file.entry.name, file.raw, undefined, file);
      } catch {
        skip.add(note.id);
        report.errors++;
      }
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
      const parentId = tree.parent(path);
      const draft: Note = {
        id, title: file.title ?? basename(path).slice(0, -3), markdown: file.markdown, font: 'sans', icon: null,
        parentId, archivedAt: null, position: --position, updatedAt: Date.now(),
      };
      const entry = asDraft(mergeFields(draft, parentId ? notes.get(parentId) : undefined, file.properties).note, false);
      if (await tree.read(path) !== file.raw) throw new Error('File changed during import');
      const note = existing ?? await saveFolderEdit(notebook.id, undefined, entry);
      report.changed = true;
      if (note.markdown !== file.markdown || current.has(id) || note.databaseData !== entry.databaseData) throw new Error('Changed during import');
      const data = formatMarkdown(note, properties(note));
      await tree.replace(path, file.raw, data);
      await remember(note, path, data);
      notes.set(id, note);
      current.set(id, file.entry);
      await folderState(slot, null);
    } catch { report.errors++; }
  }

  const plan = await tree.plan([...notes.values()], current);
  report.errors += notes.size - plan.size;
  const pending = [...notes.values()].filter(n => {
    const target = plan.get(n.id);
    return target && !skip.has(n.id) && (disk.has(n.id) ||
      current.get(n.id)?.name !== target.path || state.get(n.id)?.parentId !== n.parentId);
  });
  for (let offset = 0; offset < pending.length; offset += 40) {
    const batch = pending.slice(offset, offset + 40);
    for (const note of await hydrate(notebook.id, batch)) {
      const {path, parentId} = plan.get(note.id)!;
      const entry = current.get(note.id);
      try {
        if (note.parentId !== parentId || note.title !== notes.get(note.id)?.title) continue;
        let file = disk.get(note.id);
        if (!file && entry) {
          file = await load(tree, entry);
          if (await digest(file.raw) !== state.get(note.id)?.raw) throw new Error('Changed during move');
        }
        const fields = properties(note);
        const unchanged = file && file.id === note.id && file.title === note.title &&
          file.markdown === body(note.markdown) && fieldsMatch(file.properties, fields);
        const data = file && unchanged ? file.raw : formatMarkdown(note, fields);
        if (file && path !== file.entry.name) {
          await moveFile(tree, journal, file, path, data);
          await remember(note, path, data);
        } else if (unchanged) {
          await remember(note, path, data, entry);
        } else {
          await tree.replace(path, file?.raw ?? null, data);
          await remember(note, path, data);
        }
      } catch {
        report.errors++;
        // Leave an interrupted move for the next scan to verify first.
        if (await folderState<Move>(journal)) {
          if (dirty) await folderState(key, Array.from(state.values()));
          return report;
        }
      }
    }
  }
  if (dirty) await folderState(key, Array.from(state.values()));
  const published = 'portable/' + key;
  if (writer && (dirty || report.errors || report.conflicts)) await folderState(published, null);
  if (!report.errors && !report.conflicts) {
    if (writer && (dirty || full || !tree.manifests.has('') || await folderState(published) !== notebook.name)) {
      await publishMetadata(root, dir, notebook.name, instance, state.values(), tree.manifests);
      await folderState(published, notebook.name);
    }
    await tree.prune(writer ? path => removeManifest(root, path, instance) : undefined);
  }
  return report;
}

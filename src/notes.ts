import { appendBlocks } from './appendBlocks';
import { fileReference, withInlineAttachments, markdownWithFiles } from './mediaFiles';
import { asDraft, readDatabaseData, encodeDatabaseData, setCellValue, type Property, type Value } from './databaseModel';
import { cacheText } from './searchCache';
import { dailyId, legacyJournal } from './dailyModel';
import * as browser from './browserStore';
import { mergeDraft, type DraftResult } from './draft';
import { t } from './language';
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';

import { bareWebUrl } from './linkModel';
import { inboxId, planCapture, type SharedCapture } from './captureModel';
import { branchIds, compareNotes, moveNote, type Note } from './noteModel';

export const legacyNotebookId = 'default';
export const notebookStorageKey = (id: string, key: string) => id === legacyNotebookId ? key : key + ':' + id;
export const notesStorageKey = (id: string) => notebookStorageKey(id, 'offline-notes-v0');
const noteColumns = `id, title, markdown, icon, font, parent_id AS parentId, position,
  updated_at AS updatedAt, archived_at AS archivedAt, database_data AS databaseData, cover_data AS coverData`;
const upsertColumns = 'id, title, markdown, icon, font, parent_id, position, updated_at, archived_at, database_data, cover_data';
const insertSql = `INSERT INTO notes (${upsertColumns}) VALUES (?,?,?,?,?,?,?,?,?,?,?)`;
const noteValues = (note: Note) => [note.id, note.title, note.markdown, note.icon, note.font, note.parentId,
  note.position, note.updatedAt, note.archivedAt, note.databaseData ?? null, note.coverData ?? null];
const databases = new Map<string, ReturnType<typeof openDatabase>>();
const sqlite = new SQLiteConnection(CapacitorSQLite);

export type Checkpoint = { workspace: string; revision: number; incremental?: boolean; hashes: Record<string, string> };

// Keep the compare-and-apply step atomic with ordinary edits, including across browser tabs.
export async function withNotesLock<T>(notebookId: string, task: () => Promise<T>): Promise<T> {
  return await navigator.locks.request(notebookStorageKey(notebookId, 'notes-library'), task);
}

async function openDatabase(databaseName: string) {
  const existing = await sqlite.isConnection(databaseName, false);
  const connection = existing.result
    ? await sqlite.retrieveConnection(databaseName, false)
    : await sqlite.createConnection(databaseName, false, 'no-encryption', 1, false);

  await connection.open();
  await connection.execute(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      markdown TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      icon TEXT,
      font TEXT NOT NULL DEFAULT 'sans' CHECK (font IN ('sans', 'mono')),
      parent_id TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      archived_at INTEGER,
      database_data TEXT,
      cover_data TEXT
    );
  `);
  const columns = await connection.query('PRAGMA table_info(notes)');
  if (!columns.values?.some(({ name }) => name === 'icon')) {
    await connection.execute('ALTER TABLE notes ADD COLUMN icon TEXT;');
  }
  if (!columns.values?.some(({ name }) => name === 'font')) {
    await connection.execute("ALTER TABLE notes ADD COLUMN font TEXT NOT NULL DEFAULT 'sans' CHECK (font IN ('sans', 'mono'));");
  }
  if (!columns.values?.some(({ name }) => name === 'parent_id')) {
    await connection.execute('ALTER TABLE notes ADD COLUMN parent_id TEXT;');
  }
  if (!columns.values?.some(({ name }) => name === 'position')) {
    await connection.execute('ALTER TABLE notes ADD COLUMN position INTEGER NOT NULL DEFAULT 0;');
  }
  if (!columns.values?.some(({ name }) => name === 'archived_at')) {
    await connection.execute('ALTER TABLE notes ADD COLUMN archived_at INTEGER;');
  }
  if (!columns.values?.some(({ name }) => name === 'database_data')) {
    await connection.execute('ALTER TABLE notes ADD COLUMN database_data TEXT;');
  }
  if (!columns.values?.some(({ name }) => name === 'cover_data')) {
    await connection.execute('ALTER TABLE notes ADD COLUMN cover_data TEXT;');
  }
  await connection.execute(`
    CREATE INDEX IF NOT EXISTS note_siblings ON notes(parent_id, position);
    CREATE INDEX IF NOT EXISTS note_inbox ON notes(trim(title), position, updated_at DESC)
      WHERE parent_id IS NULL AND archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS pending_notes (id TEXT PRIMARY KEY NOT NULL);
    CREATE TRIGGER IF NOT EXISTS note_insert AFTER INSERT ON notes BEGIN
      INSERT OR REPLACE INTO pending_notes VALUES (NEW.id);
    END;
    CREATE TRIGGER IF NOT EXISTS note_update AFTER UPDATE ON notes BEGIN
      INSERT OR REPLACE INTO pending_notes VALUES (NEW.id);
    END;
    CREATE TRIGGER IF NOT EXISTS note_delete AFTER DELETE ON notes BEGIN
      INSERT OR REPLACE INTO pending_notes VALUES (OLD.id);
    END;
    CREATE TABLE IF NOT EXISTS capture_receipts (id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_state (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS link_previews (
      url TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL
    );
  `);
  return connection;
}

function nativeDatabase(notebookId: string) {
  let database = databases.get(notebookId);
  if (!database) {
    const name = notebookId === legacyNotebookId ? 'notes' : 'notes_' + notebookId;
    database = openDatabase(name).catch((error: unknown) => {
      databases.delete(notebookId);
      throw error;
    });
    databases.set(notebookId, database);
  }
  return database;
}

function readNotes(rows: unknown): Note[] {
  if (!Array.isArray(rows)) throw new Error('Invalid notes collection');
  return rows.map((row: unknown) => {
    if (!row || typeof row !== 'object') throw new Error('Invalid note');
    const data = row as Record<string, unknown>;
    if (typeof data.id !== 'string' || typeof data.title !== 'string' || typeof data.markdown !== 'string' ||
      typeof data.updatedAt !== 'number' || !Number.isSafeInteger(data.updatedAt)) throw new Error('Invalid note fields');
    return {
      id: data.id,
      title: data.title,
      markdown: data.markdown,
      icon: typeof data.icon === 'string' ? data.icon : null,
      font: data.font === 'mono' ? 'mono' : 'sans',
      parentId: typeof data.parentId === 'string' ? data.parentId : null,
      position: typeof data.position === 'number' ? data.position : 0,
      updatedAt: data.updatedAt,
      archivedAt: typeof data.archivedAt === 'number' ? data.archivedAt : null,
      ...(typeof data.databaseData === 'string' ? { databaseData: data.databaseData } : {}),
      ...(typeof data.coverData === 'string' ? { coverData: data.coverData } : {}),
    };
  });
}

function ready(id: string) { return browser.ensureLibrary(id, notesStorageKey(id), readNotes); }
const channel = !Capacitor.isNativePlatform() && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('notes-library') : undefined;

export function subscribeChanges(id: string, receive: (ids: string[]) => void) {
  function changed(event: MessageEvent) {
    if (event.data.notebook === id) receive(event.data.ids);
  }
  channel?.addEventListener('message', changed);
  return () => channel?.removeEventListener('message', changed);
}

async function commit(id: string, updated: Note[], removed: string[] = [], sync?: { state: Checkpoint; clear: string[] }) {
  await ready(id);
  await browser.commit(id, updated, removed, sync);
  if (updated.length || removed.length) channel?.postMessage({ notebook: id, ids: [...updated.map(n => n.id), ...removed] });
}

export async function pendingIds(id: string) {
  if (!Capacitor.isNativePlatform()) { await ready(id); return browser.pendingIds(id); }
  const result = await (await nativeDatabase(id)).query('SELECT id FROM pending_notes');
  return (result.values ?? []).map(row => String(row.id));
}

export async function readCheckpoint(notebookId: string): Promise<Checkpoint | null> {
  if (!Capacitor.isNativePlatform()) { await ready(notebookId); return browser.checkpoint(notebookId); }
  const result = await (await nativeDatabase(notebookId)).query('SELECT body FROM sync_state WHERE id=1');
  return result.values?.[0] ? JSON.parse(result.values[0].body) : null;
}

export async function applySync(notebookId: string, clear: string[], removed: string[], updated: Note[], checkpoint: Checkpoint) {
  if (removed.length || updated.length) void cacheText(notebookId, [], [...removed, ...updated.map(n => n.id)]);
  if (!Capacitor.isNativePlatform()) return commit(notebookId, updated, removed, { state: checkpoint, clear });
  const statements = [
    ...removed.map(id => ({ statement: 'DELETE FROM notes WHERE id=?', values: [id] })),
    ...updated.map(n => ({
      statement: `INSERT OR REPLACE INTO notes (${upsertColumns}) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      values: noteValues(n),
    })),
    ...clear.map(id => ({ statement: 'DELETE FROM pending_notes WHERE id=?', values: [id] })),
    { statement: 'INSERT OR REPLACE INTO sync_state VALUES(1,?)', values: [JSON.stringify(checkpoint)] },
  ];
  await (await nativeDatabase(notebookId)).executeSet(statements, true);
}

export async function listNotes(notebookId: string, ids?: string[], headers = false): Promise<Note[]> {
  if (!Capacitor.isNativePlatform()) {
    await ready(notebookId);
    return (await browser.records(notebookId, ids, headers)).sort(compareNotes);
  }
  const connection = await nativeDatabase(notebookId);
  const columns = headers ? noteColumns.replace('markdown', "'' AS markdown").replace(', cover_data AS coverData', '') : noteColumns;
  const rows: Note[] = [];
  for (let start = 0; start < (ids?.length ?? 1); start += 400) {
    const batch = ids?.slice(start, start + 400);
    const where = batch ? 'WHERE id IN (' + batch.map(() => '?').join(',') + ')' : '';
    const result = await connection.query(`SELECT ${columns} FROM notes ${where}`, batch ?? []);
    rows.push(...readNotes(result.values ?? []));
  }
  if (headers) for (const note of rows) note.partial = true;
  return rows.sort(compareNotes);
}

// Only old journal containers need a full record to distinguish an empty
// generated parent from a note with user-authored Markdown or a cover.
export async function libraryHeaders(notebook: string, ids?: string[]) {
  const notes = await listNotes(notebook,ids,true);
  const candidates = notes.filter(n => legacyJournal(n.id) && !n.parentId && n.icon === 'icon:book');
  if (!candidates.length) return notes;
  const full = new Map((await listNotes(notebook,candidates.map(n=>n.id))).map(n=>[n.id,n]));
  return notes.map(n=>full.get(n.id) ?? n);
}

export async function searchBodies(notebook: string, batch: Note[]) {
  const ids = batch.filter(n => n.partial).map(n => n.id);
  const known = batch.filter(n => !n.partial).map(({ id, updatedAt, markdown }) => ({ id, updatedAt, markdown }));
  if (!ids.length) return known;
  if (!Capacitor.isNativePlatform()) {
    await ready(notebook);
    const records = await browser.records(notebook, ids);
    return known.concat(records.map(({ id, updatedAt, markdown }) => ({id, updatedAt, markdown})));
  }
  const result = await (await nativeDatabase(notebook)).query(
    'SELECT id, updated_at AS updatedAt, markdown FROM notes WHERE id IN (' + ids.map(() => '?').join(',') + ')', ids);
  return known.concat(result.values ?? []);
}

export async function hydrate(notebookId: string, notes: Note[]) {
  const ids = notes.filter(n => n.partial).map(n => n.id);
  if (!ids.length) return notes;
  const loaded = new Map((await listNotes(notebookId, ids)).map(note => [note.id, note]));
  return notes.map(n => {
    if (!n.partial) return n;
    const full = loaded.get(n.id);
    if (!full) throw new Error('Missing note');
    return full;
  });
}

async function insert(notebookId: string, note: Note): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    await commit(notebookId, [note]);
    return;
  }

  const connection = await nativeDatabase(notebookId);
  await connection.run(insertSql, noteValues(note));
}

async function saveRecords(notebookId: string, updates: Note[]) {
  if (!updates.length) return;
  if (updates.some(note => note.partial)) throw new Error('Cannot save a partial note');
  if (!Capacitor.isNativePlatform()) return commit(notebookId, updates);
  await (await nativeDatabase(notebookId)).executeSet(updates.map(entry => ({
    statement: insertSql.replace('INSERT INTO', 'INSERT OR REPLACE INTO'), values: noteValues(entry),
  })), true);
}

export async function writeNote(notebookId: string, base: Note, note: Note): Promise<DraftResult> {
  let result!: DraftResult;
  await mutate(notebookId, async () => {
    const [latest] = await listNotes(notebookId, [note.id]);
    result = mergeDraft(base, note, latest, t(" (kopia odzyskana)"));
    result.saved = withInlineAttachments(result.saved, latest?.markdown);
    const updates = result.copy ? [result.saved, result.copy] : [result.saved];
    await saveRecords(notebookId, updates);
  });
  return result;
}

// Apply file edits and explicit moves under the notebook lock. Preserve the
// latest metadata even when moving a database entry between parents.
export async function saveFolderEdit(notebook: string, before: Note | undefined, edit: Note, conflict = false) {
  let saved!: Note;
  const updates: Note[] = [];
  await mutate(notebook, async () => {
    const [current] = await listNotes(notebook, [edit.id]);
    const propertiesChanged = before && before.databaseData !== edit.databaseData;
    if (!!before !== !!current || before?.title !== current?.title || before?.markdown !== current?.markdown ||
        (propertiesChanged && (before.databaseData !== current?.databaseData || before.parentId !== current?.parentId))) {
      throw new Error('Note changed during folder sync');
    }
    const updatedAt = Math.max(Date.now(), (current?.updatedAt ?? 0) + 1);
    // Older notes may still have files stored only in their metadata. Make
    // these visible on the first edit, just as opening them in the editor does.
    const data = current?.databaseData?.includes('"files"') ? readDatabaseData(current) : undefined;
    const legacy = data?.config?.enabled ? [] : data?.files?.filter(f => !current?.markdown.includes(fileReference(f)));
    const markdown = markdownWithFiles(edit.markdown, legacy ?? []);
    saved = withInlineAttachments({ ...(current ?? edit), updatedAt, title: edit.title, markdown,
      ...(propertiesChanged ? { databaseData: edit.databaseData } : {}) }, current?.markdown);
    if ((before?.parentId ?? null) !== edit.parentId) {
      const headers = await listNotes(notebook, undefined, true);
      const parent = edit.parentId;
      if (before?.parentId !== current?.parentId || (parent !== null &&
          (!headers.some(n => n.id === parent) || branchIds(headers, [edit.id]).has(parent)))) {
        throw new Error('Invalid or stale folder move');
      }
      const last = headers.reduce((max, n) => n.parentId === parent ? Math.max(max, n.position) : max, -1);
      saved = { ...saved, parentId: parent, position: last + 1 };
    }
    updates.push(saved);
    if (conflict && current) updates.push({ ...asDraft(current), id: crypto.randomUUID(), parentId: propertiesChanged ? current.parentId : null,
      archivedAt: null, updatedAt, title: current.title + t(" (kopia odzyskana)") });
    await saveRecords(notebook, updates);
    void cacheText(notebook, [], updates.map(n => n.id));
  });
  window.dispatchEvent(new CustomEvent('notes-folder-edit', { detail: { notebook, before, updates } }));
  return saved;
}

async function layout(notebookId: string, previous: Note[], next: Note[]) {
  const index = new Map(previous.map((note) => [note.id, note]));
  const changed = next.filter((note) => {
    const old = index.get(note.id);
    return note.parentId !== old?.parentId || note.position !== old?.position || note.archivedAt !== old?.archivedAt;
  });
  if (!changed.length) return;
  if (!Capacitor.isNativePlatform()) {
    const updates = new Map(changed.map((note) => [note.id, note]));
    const saved = (await listNotes(notebookId, [...updates.keys()])).map((note) => {
      const update = updates.get(note.id);
      return update ? { ...note, parentId: update.parentId, position: update.position, archivedAt: update.archivedAt } : note;
    });
    await commit(notebookId, saved);
    return;
  }
  const connection = await nativeDatabase(notebookId);
  await connection.executeSet(changed.map((note) => ({
    statement: 'UPDATE notes SET parent_id = ?, position = ?, archived_at = ? WHERE id = ?',
    values: [note.parentId, note.position, note.archivedAt, note.id],
  })));
}

async function remove(notebookId: string, ids: Set<string>) {
  if (!ids.size) return;
  void cacheText(notebookId, [], [...ids]);
  if (!Capacitor.isNativePlatform()) {
    await commit(notebookId, [], [...ids]);
    return;
  }
  const connection = await nativeDatabase(notebookId);
  await connection.executeSet(Array.from(ids, (id) => ({
    statement: 'DELETE FROM notes WHERE id = ?',
    values: [id],
  })));
}

async function mutate(notebookId: string, task: () => Promise<void>) {
  // Insecure LAN browser previews can still edit offline without Web Locks.
  if (navigator.locks) await withNotesLock(notebookId, task);
  else await task();
  window.dispatchEvent(new CustomEvent('notes-saved', { detail: notebookId }));
}

export const insertNote = (notebookId: string, note: Note) => mutate(notebookId, () => insert(notebookId, note));

export async function placeNestedNote(notebookId: string, parentId: string, afterId: string | undefined,
  source: Note[], cut: boolean) {
  let placed: Note | undefined;
  await mutate(notebookId, async () => {
    const entries = await listNotes(notebookId);
    const root = source[0]!;
    if (!entries.some(note => note.id === parentId) ||
        (afterId && !entries.some(note => note.id === afterId && note.parentId === parentId))) throw new Error('Missing destination');
    let copies: Note[] = [];
    if (!cut) {
      const ids = new Map(source.map(note => [note.id, crypto.randomUUID()]));
      const now = Date.now();
      copies = source.map(note => ({
        ...asDraft(note), id: ids.get(note.id)!, parentId: note === root ? parentId : ids.get(note.parentId!)!,
        markdown: note.markdown
          .replace(/notes:\/\/note\/([\w-]+)/g, (link, id: string) => ids.has(id) ? `notes://note/${ids.get(id)}` : link)
          .replace(/(^> ```notes-child-list\r?\n> )([^\r\n]*)/gm,
            (_, prefix: string, order: string) => prefix + order.split(',').map(id => ids.get(id) ?? id).join(',')),
        updatedAt: now,
      }));
    } else if (!entries.some(note => note.id === root.id) || branchIds(entries, [root.id]).has(parentId)) {
      throw new Error('Cannot move note to this destination');
    }

    const id = cut ? root.id : copies[0]!.id;
    const current = [...entries, ...copies];
    const next = afterId === id ? current
      : moveNote(current, id, afterId ? { kind: 'after', id: afterId } : { kind: 'inside', id: parentId });
    placed = next.find(note => note.id === id);
    const original = new Map(entries.map(n => [n.id, n]));
    await saveRecords(notebookId, next.filter(n => original.get(n.id) !== n));
  });
  return placed!;
}

export function initializeNotebook(notebookId: string, notes: Note[]) {
  return mutate(notebookId, async () => {
    if ((await listNotes(notebookId)).length) throw new Error(t("Importowany notes już istnieje na tym urządzeniu."));
    if (!Capacitor.isNativePlatform()) { await commit(notebookId, notes); return; }
    if (notes.length) await (await nativeDatabase(notebookId)).executeSet(notes.map(note => ({
      statement: insertSql, values: noteValues(note),
    })), true);
  });
}


export async function saveQuickCapture(notebookId: string, capture: SharedCapture) {
  const changed = new Set<string>();
  let entries: Note[] = [];
  await mutate(notebookId, async () => {
    const connection = await nativeDatabase(notebookId);
    const receipt = await connection.query('SELECT id FROM capture_receipts WHERE id = ?', [capture.id]);
    if (receipt.values?.length) return;

    const url = bareWebUrl(capture.text.trim());
    const headers = noteColumns.replace('markdown', "'' AS markdown").replace(', cover_data AS coverData', '');
    const reserved = readNotes((await connection.query(`SELECT ${headers} FROM notes WHERE id=?`, [inboxId])).values ?? []);
    const candidates = [...reserved];
    let inbox = reserved.find(n => !n.parentId && n.archivedAt === null);
    if (!inbox) {
      const match = await connection.query(`SELECT ${headers} FROM notes WHERE parent_id IS NULL AND archived_at IS NULL
        AND trim(title) IN ('Zapisane','Saved') AND (trim(title)='Zapisane' OR icon='icon:bookmark')
        ORDER BY position, updated_at DESC, id LIMIT 1`);
      inbox = readNotes(match.values ?? [])[0];
      if (inbox) candidates.push(inbox);
    }
    if (inbox && url) {
      const body = await connection.query('SELECT markdown FROM notes WHERE id=?', [inbox.id]);
      inbox.markdown = body.values?.[0]?.markdown ?? '';
    }
    async function first(parent: string | null) {
      const row = await connection.query('SELECT min(position) AS pos FROM notes WHERE parent_id IS ?', [parent]);
      return Math.min(0, row.values?.[0]?.pos ?? 0) - 1;
    }
    const { created, updated } = planCapture(candidates, capture, Date.now(), {
      root: inbox ? 0 : await first(null), child: inbox && !url ? await first(inbox.id) : -1,
    });
    const statements = created.map(note => ({ statement: insertSql, values: noteValues(note) }));
    if (updated) statements.push({
      statement: 'UPDATE notes SET markdown = ?, updated_at = ? WHERE id = ?',
      values: [updated.markdown, updated.updatedAt, updated.id],
    });
    statements.push({ statement: 'INSERT INTO capture_receipts (id) VALUES (?)', values: [capture.id] });
    await connection.executeSet(statements, true);
    for (const note of created) changed.add(note.id);
    if (updated) changed.add(updated.id);
    entries = updated ? [{ ...updated, partial: true, markdown: '' }] : created;
  });
  return { entries, changed };
}

type DailyNote = { date: string; title: string; parent: string | null; template?: string };

// Stable IDs use the local calendar day independently of locale and later renames.
// Read and create under the notebook lock so two windows cannot create duplicates.
export async function dailyNote(notebook: string, { date, title, parent, template }: DailyNote) {
  const id = dailyId(date);
  let selected!: Note;
  const updates: Note[] = [];
  await mutate(notebook, async () => {
    const notes = await listNotes(notebook, [id, parent, template].filter((key): key is string => !!key));
    const existing = notes.find(n => n.id === id);
    if (existing) { selected = existing; return; }
    const now = Date.now();
    const defaults = { font: 'sans' as const, archivedAt: null, updatedAt: now, markdown: '' };
    if (parent && !notes.some(n => n.id === parent && n.archivedAt === null)) throw new Error('Missing daily parent');
    selected = { ...defaults, id, title, icon: 'icon:calendar', parentId: parent, position: -now };
    const source = notes.find(n => n.id === template);
    if (source && readDatabaseData(source).template) {
      selected = { ...selected, markdown: source.markdown, icon: source.icon ?? selected.icon,
        font: source.font, coverData: source.coverData,
        databaseData: encodeDatabaseData({ ...readDatabaseData(source), template: undefined }) };
    }
    updates.push(selected);
    await saveRecords(notebook, updates);
  });
  return { selected, updates };
}

export async function addQuickTask(notebook: string, id: string, task: string) {
  let saved!: Note;
  await mutate(notebook, async () => {
    const [existing] = await listNotes(notebook, [id]);
    const note: Note = existing ?? { id, title: t("Zadania"), font: 'sans', icon: 'icon:todos', parentId: null,
      position: Date.now(), archivedAt: null, updatedAt: 0, markdown: '' };
    if (note.archivedAt !== null || readDatabaseData(note).config?.enabled) throw new Error('Task inbox unavailable');
    const text = task.replace(/[\r\n]+/g, ' ').replace(/([\\`*_\[\]<>~])/g, '\\$1');
    saved = { ...note, markdown: [note.markdown.trimEnd(), '- [ ] ' + text].filter(Boolean).join('\n'),
      updatedAt: Math.max(Date.now(), note.updatedAt + 1) };
    await saveRecords(notebook, [saved]);
  });
  return saved;
}

export async function replayExtraction(notebook:string, child:Note, create:boolean) {
  let changed = false;
  await mutate(notebook,async () => {
    if (!child.parentId) return;
    const records = await listNotes(notebook,[child.id,child.parentId]);
    const current = records.find(n => n.id === child.id);
    const parent = records.find(n => n.id === child.parentId);
    if (!parent || parent.markdown.includes('notes://note/' + child.id) !== create) return;
    if (create) {
      if (current) return;
      await insert(notebook,child);
    } else {
      // Never undo independent edits, a move, or a child that has since grown a subtree.
      if (!current || current.updatedAt !== child.updatedAt || current.markdown !== child.markdown ||
          current.parentId !== child.parentId || current.archivedAt !== null || current.position !== child.position ||
          current.title !== child.title || current.databaseData !== child.databaseData ||
          (await listNotes(notebook,undefined,true)).some(n=>n.parentId===current.id)) return;
      await remove(notebook,new Set([current.id]));
    }
    changed = true;
  });
  return changed;
}

export async function changeMarkdown(notebook: string, id: string, update: (note: Note) => Note) {
  let saved!: Note;
  await mutate(notebook, async () => {
    const [current] = await listNotes(notebook, [id]);
    if (!current) throw new Error('Missing note');
    const changed = update(current);
    saved = { ...changed, updatedAt:Math.max(current.updatedAt + 1, Date.now()) };
    await saveRecords(notebook, [saved]);
  });
  return saved;
}

export function appendMarkdown(notebook: string, id:string, content: string) {
  return changeMarkdown(notebook, id, note => {
    const data = readDatabaseData(note);
    if (data.config?.enabled) throw new Error('Cannot append to a database');
    const markdown = appendBlocks(markdownWithFiles(note.markdown, data.files ?? []), content);
    return withInlineAttachments({ ...note, markdown },note.markdown);
  });
}

export type EntryChange =
  | { kind: 'value'; property: Property; value: Value }
  | { kind: 'move'; parentId: string | null }
  | { kind: 'duplicate' | 'archive' };

// Resolve the latest bodies inside the same lock as sync and write the entire batch atomically.
export async function changeEntries(notebook: string, database: string, ids: string[], change: EntryChange) {
  let updates: Note[] = [];
  await mutate(notebook, async () => {
    const current = await listNotes(notebook, [...new Set(ids)]);
    if (!current.length || current.length !== ids.length || current.some(n => n.parentId !== database || n.archivedAt !== null))
      throw new Error('Entries changed');
    const [source] = await listNotes(notebook, [database], true);
    const config = source && readDatabaseData(source).config;
    if (!config?.enabled) throw new Error('Missing database');
    if (change.kind === 'value' && !config.properties.some(p => p.id === change.property.id && p.type === change.property.type))
      throw new Error('Property changed');
    const parentId = change.kind === 'move' ? change.parentId : database;
    let position = -1;
    if (change.kind === 'move' || change.kind === 'duplicate') {
      const library = await listNotes(notebook, undefined, true);
      if (parentId && (!library.some(n => n.id === parentId && n.archivedAt === null) || branchIds(library, ids).has(parentId)))
        throw new Error('Invalid destination');
      for (const n of library) if (n.parentId === parentId) position = Math.max(position,n.position);
    }
    const now = Date.now();
    for (const entry of current) {
      let next: Note;
      switch (change.kind) {
        case 'value': next = setCellValue(entry, change.property, change.value); break;
        case 'duplicate': next = { ...asDraft(entry), id: crypto.randomUUID(), position: ++position,
          title: t("{0} (kopia)",entry.title.trim() || t("Bez tytułu")) }; break;
        case 'archive': next = { ...entry, archivedAt: now }; break;
        case 'move': next = { ...entry, parentId, position: ++position }; break;
      }
      if (next !== entry) updates.push({ ...next, updatedAt: Math.max(now,entry.updatedAt + 1) });
    }
    await saveRecords(notebook, updates);
  });
  return updates;
}

export async function reviseDatabaseNote(notebookId: string, id: string, revise: (note: Note) => Note) {
  let saved: Note | undefined;
  await mutate(notebookId, async () => {
    const connection = Capacitor.isNativePlatform() ? await nativeDatabase(notebookId) : null;
    const entries = connection ? readNotes((await connection.query(`SELECT ${noteColumns} FROM notes WHERE id=?`, [id])).values ?? [])
      : await listNotes(notebookId, [id]);
    const current = entries.find(note => note.id === id);
    if (!current) throw new Error('Note no longer exists');
    const next = revise(current);
    saved = current;
    if (next === current) return;
    saved = { ...current, title: next.title, icon: next.icon, databaseData: next.databaseData,
      parentId: next.parentId, position: next.position, archivedAt: next.archivedAt, updatedAt: Date.now() };
    if (connection) await connection.run(
      'UPDATE notes SET title=?, icon=?, database_data=?, parent_id=?, position=?, archived_at=?, updated_at=? WHERE id=?',
      [saved.title, saved.icon, saved.databaseData ?? null, saved.parentId, saved.position, saved.archivedAt, saved.updatedAt, id]);
    else await commit(notebookId, [saved]);
  });
  return saved!;
}

export const writeNoteLayout = (notebookId: string, previous: Note[], next: Note[]) =>
  mutate(notebookId, () => layout(notebookId, previous, next));
export const deleteNotes = (notebookId: string, ids: Set<string>) => mutate(notebookId, () => remove(notebookId, ids));

export async function getCachedPreview(url: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return localStorage.getItem(`link-preview:${url}`);
  const connection = await nativeDatabase(legacyNotebookId);
  const result = await connection.query('SELECT data FROM link_previews WHERE url = ?', [url]);
  const data: unknown = result.values?.[0]?.data;
  return typeof data === 'string' ? data : null;
}

export async function cachePreview(url: string, data: string) {
  if (!Capacitor.isNativePlatform()) {
    localStorage.setItem(`link-preview:${url}`, data);
    return;
  }
  const connection = await nativeDatabase(legacyNotebookId);
  await connection.run('INSERT OR REPLACE INTO link_previews (url, data) VALUES (?, ?)', [url, data]);
}

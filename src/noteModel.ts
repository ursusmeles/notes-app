import { t } from './language';
import { compareNotes } from '../shared/databaseRows.mjs';

export type Note = {
  partial?: boolean;
  id: string;
  title: string;
  markdown: string;
  icon: string | null;
  font: 'sans' | 'mono';
  parentId: string | null;
  position: number;
  updatedAt: number;
  archivedAt: number | null;
  databaseData?: string;
  coverData?: string;
};

export type NoteDrop = { kind: 'before' | 'inside' | 'after'; id: string };

export function noteTitle(note: Note) {
  return note.title.trim() || t("Bez tytułu");
}

export { compareNotes };

export function noteAncestors(notes: Note[], id: string) {
  const index = new Map(notes.map((note) => [note.id, note]));
  const seen = new Set([id]);
  const ancestors: Note[] = [];
  let parentId = index.get(id)?.parentId;
  while (parentId && !seen.has(parentId)) {
    const parent = index.get(parentId);
    if (!parent) break;
    ancestors.push(parent);
    seen.add(parentId);
    parentId = parent.parentId;
  }
  return ancestors.reverse();
}

function groupByParent(notes: Note[]) {
  const ids = new Set(notes.map(({ id }) => id));
  const children = new Map<string | null, Note[]>();
  for (const note of notes) {
    const parent = note.parentId && ids.has(note.parentId) ? note.parentId : null;
    const siblings = children.get(parent) ?? [];
    siblings.push(note);
    children.set(parent, siblings);
  }
  return children;
}

export function orderedRows(notes: Note[], includeChildren: (note: Note) => boolean) {
  const children = groupByParent(notes);
  const rows: { note: Note; depth: number }[] = [];
  function visit(parent: string | null, depth: number) {
    for (const note of (children.get(parent) ?? []).sort(compareNotes)) {
      rows.push({ note, depth });
      if (includeChildren(note)) visit(note.id, depth + 1);
    }
  }
  visit(null, 0);
  return rows;
}

export function branchIds(notes: Note[], roots: string[]) {
  const children = groupByParent(notes);
  const ids = new Set<string>();
  const pending = [...roots];
  for (const id of pending) {
    if (ids.has(id)) continue;
    ids.add(id);
    for (const child of children.get(id) ?? []) pending.push(child.id);
  }
  return ids;
}

export function partitionNotes(notes: Note[]) {
  const archiveIds = branchIds(notes, notes.filter(({ archivedAt }) => archivedAt !== null).map(({ id }) => id));
  return {
    archiveIds,
    archivedNotes: notes.filter(({ id }) => archiveIds.has(id)),
    visibleNotes: notes.filter(({ id }) => !archiveIds.has(id)),
  };
}

export function restoreNote(notes: Note[], id: string): Note[] {
  const { archiveIds, visibleNotes } = partitionNotes(notes);
  const note = notes.find((entry) => entry.id === id);
  if (!note || !archiveIds.has(id)) return notes;

  const parentIsArchived = note.parentId !== null && archiveIds.has(note.parentId);
  const lastRootPosition = visibleNotes.reduce((last, entry) =>
    entry.parentId === null ? Math.max(last, entry.position) : last, -1);
  const restored = {
    ...note,
    archivedAt: null,
    parentId: parentIsArchived ? null : note.parentId,
    position: parentIsArchived ? lastRootPosition + 1 : note.position,
  };
  return notes.map((entry) => entry.id === id ? restored : entry);
}

function placeSiblings(notes: Note[], group: Note[], parentId: string | null) {
  const positions = new Map(group.map((note, position) => [note.id, position]));
  return notes.map((note) => {
    const position = positions.get(note.id);
    return position === undefined ? note : { ...note, parentId, position };
  }).sort(compareNotes);
}

export function moveNote(notes: Note[], id: string, drop: NoteDrop): Note[] {
  const index = new Map(notes.map((note) => [note.id, note]));
  const source = index.get(id);
  const target = index.get(drop.id);
  if (!source || !target || target.id === id) return notes;

  const parentId = drop.kind === 'inside' ? target.id : target.parentId;
  const ancestors = new Set([id]);
  for (let parent = parentId; parent !== null; parent = index.get(parent)?.parentId ?? null) {
    if (ancestors.has(parent)) return notes;
    ancestors.add(parent);
  }

  const group = notes.filter((note) => note.parentId === parentId && note.id !== id).sort(compareNotes);
  const insertion = drop.kind === 'inside' ? 0 : group.indexOf(target) + (drop.kind === 'after' ? 1 : 0);
  group.splice(insertion, 0, source);
  return placeSiblings(notes, group, parentId);
}

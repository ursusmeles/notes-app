import { readDatabaseData } from './databaseModel';
import { orderedRows, type Note } from './noteModel';

export function noteListTree(notes: Note[]) {
  const databases = new Set<string>();
  const parents = new Set<string>();
  for (const note of notes) {
    if (readDatabaseData(note).config?.enabled) databases.add(note.id);
    if (note.parentId) parents.add(note.parentId);
  }
  const ordered = orderedRows(notes, note => !databases.has(note.id));
  return { ordered, databases, parents };
}

export function visibleNoteRows(rows: ReturnType<typeof orderedRows>, isExpanded: (id: string) => boolean) {
  let collapsedDepth = Infinity;
  return rows.filter(({ note, depth }) => {
    if (depth > collapsedDepth) return false;
    collapsedDepth = isExpanded(note.id) ? Infinity : depth;
    return true;
  });
}

import { readDatabaseData } from './databaseModel';
import { branchIds, type Note } from './noteModel';

export function localDateKey(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
}

export const dailyId = (date: string) => 'notes-day-' + date;

export function dailyDate(id: string) {
  if (!/^notes-day-\d{4}-\d{2}-\d{2}$/.test(id)) return;
  const key = id.slice(10);
  const date = new Date(key);
  if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(key)) return key;
}

export function legacyJournal(id: string) {
  return /^notes-journal(?:-\d+)?$/.test(id);
}

// Old releases generated an empty parent, then a one-view database. Suppress
// only the untouched container in navigation. Links and storage keep their IDs.
function emptyJournal(note: Note) {
  if (note.partial || note.parentId || !legacyJournal(note.id) || note.icon !== 'icon:book' || note.coverData || note.markdown ||
      !['Dziennik','Journal'].includes(note.title)) return false;
  if (!note.databaseData) return true;
  const {config, files, fields, values} = readDatabaseData(note);
  const view = config?.views[0];
  return !files?.length && !fields?.length && !Object.keys(values ?? {}).length && config?.enabled &&
    !config.properties.length && config.views.length === 1 && view?.type === 'list' && ['Lista','List'].includes(view.name) &&
    !view.columns?.length && !view.filters?.length && !view.sorts?.length && !view.groupBy;
}

export function dailyNavigation(notes: Note[], enabled: boolean) {
  const journals = new Set<string>();
  if (!enabled) return {tree:notes, journals};
  const roots: string[] = [];
  for (const note of notes) {
    if (emptyJournal(note)) journals.add(note.id);
    if (!note.parentId && dailyDate(note.id)) roots.push(note.id);
  }
  if (journals.size) {
    for (const note of notes) {
      if (note.parentId && journals.has(note.parentId) && !dailyDate(note.id)) journals.delete(note.parentId);
    }
    roots.push(...journals);
  }
  if (!roots.length) return {tree:notes, journals};
  const hidden = branchIds(notes, roots);
  return {tree:notes.filter(note => !hidden.has(note.id)), journals};
}

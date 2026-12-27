import { draftValues, encodeDatabaseData, readDatabaseData, type Property, type Values } from './databaseModel';
import { branchIds, compareNotes, type Note } from './noteModel';

export function isTemplate(note: Note) {
  return Boolean(note.databaseData?.includes('"template"') && readDatabaseData(note).template);
}

export function templateLibrary(notes: Note[]) {
  const templates = notes.filter(isTemplate).sort(compareNotes);
  const templateIds = templates.length ? branchIds(notes, templates.map(note => note.id)) : new Set<string>();
  const regularNotes = templateIds.size ? notes.filter(note => !templateIds.has(note.id)) : notes;
  return { templates, templateIds, regularNotes };
}

export function entryFields(note: Note, parent?: Note) {
  const config = parent && readDatabaseData(parent).config;
  const primary = config?.enabled ? config.properties : [];
  const extra = readDatabaseData(note).fields ?? [];
  return [...primary, ...extra.filter(field => !primary.some(({ id }) => id === field.id))];
}

export function templateData(source: Note | undefined, fields: Property[], values: Values, template: boolean) {
  const { config, values: stored, files } = source ? readDatabaseData(source) : {};
  return encodeDatabaseData({
    config, values: stored || Object.keys(values).length ? draftValues({ ...values, ...stored }) : undefined,
    fields: fields.length ? fields : undefined, files, template: template || undefined,
  });
}

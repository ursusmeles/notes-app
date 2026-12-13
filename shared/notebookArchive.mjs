import { validFormula } from './databaseFormula.mjs';
import { validAttachment } from './attachments.mjs';

export const notebookArchiveLimit = 64 * 1024 * 1024;
const identifier = /^[a-zA-Z0-9-]{1,128}$/;
const isId = value => typeof value === 'string' && identifier.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string';
const validValue = value => value === null || string(value) || typeof value === 'boolean' || Number.isFinite(value) ||
  (Array.isArray(value) && value.every(string));
const propertyTypes = new Set(['text', 'number', 'currency', 'tags', 'date', 'url', 'checkbox', 'status', 'title', 'icon', 'formula', 'relation', 'rollup', 'progress']);
const viewTypes = new Set(['table', 'list', 'board', 'calendar', 'gallery', 'timeline']);
const filterOperators = new Set(['contains', 'excludes', 'eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'empty', 'filled']);
const measures = new Set(['count', 'sum', 'average', 'min', 'max', 'checked', 'percent']);
const validProperty = p => object(p) && string(p.id) && string(p.name) &&
  propertyTypes.has(p.type) && (p.currency === undefined || string(p.currency) && /^[a-zA-Z]{3}$/.test(p.currency)) &&
  (p.type !== 'formula' && p.formula === undefined || validFormula(p.formula)) &&
  (p.type !== 'relation' || isId(p.databaseId)) &&
  (p.type !== 'rollup' || string(p.relationId) && measures.has(p.aggregate) && (p.aggregate === 'count' || string(p.targetId))) &&
  (p.type !== 'progress' || p.display === undefined || p.display === 'ring' || p.display === 'bar') &&
  (p.options === undefined || Array.isArray(p.options) &&
    p.options.every(o => object(o) && string(o.id) && string(o.label) && string(o.color)));

export function validDatabase(value) {
  const data = JSON.parse(value);
  if (!object(data)) return false;
  if (data.values !== undefined && (!object(data.values) || !Object.values(data.values).every(validValue))) return false;
  if (data.fields !== undefined && (!Array.isArray(data.fields) || !data.fields.every(validProperty))) return false;
  if (data.template !== undefined && data.template !== true) return false;
  if (data.files !== undefined && (!Array.isArray(data.files) || !data.files.every(validAttachment))) return false;
  const config = data.config;
  return config === undefined || object(config) && typeof config.enabled === 'boolean' &&
    Array.isArray(config.properties) && config.properties.every(validProperty) &&
    Array.isArray(config.views) && config.views.length > 0 && config.views.every(validView);
}

// Embedded Markdown views must satisfy the same schema as stored database views.
export function validView(v) {
  return object(v) && string(v.id) && string(v.name) && viewTypes.has(v.type) && ['all', 'any'].includes(v.filterJoin) &&
    [v.groupBy, v.subGroupBy, v.checkboxId, v.dateId, v.endDateId].every(id => id === undefined || string(id)) &&
    Array.isArray(v.columns) && v.columns.every(c => object(c) && string(c.id) && Number.isFinite(c.width) && typeof c.hidden === 'boolean' &&
      [c.summary, c.mobileMin, c.auto].every(flag => flag === undefined || typeof flag === 'boolean')) &&
    Array.isArray(v.sorts) && v.sorts.every(s => object(s) && string(s.id) && string(s.property) && ['asc', 'desc'].includes(s.direction)) &&
    Array.isArray(v.filters) && v.filters.every(f => object(f) && string(f.id) && string(f.property) && filterOperators.has(f.op) && validValue(f.value));
}

function archiveNote(note) {
  if (!object(note) || !isId(note.id) || !string(note.title) || !string(note.markdown) ||
    !(note.icon === null || string(note.icon)) || !['sans', 'mono'].includes(note.font) ||
    !(note.parentId === null || isId(note.parentId)) || !Number.isSafeInteger(note.position) ||
    !Number.isSafeInteger(note.updatedAt) || !(note.archivedAt === null || Number.isSafeInteger(note.archivedAt)) ||
    (note.databaseData !== undefined && (!string(note.databaseData) || !validDatabase(note.databaseData))) ||
    (note.coverData !== undefined && (!string(note.coverData) || note.coverData.length > 230 * 1024))) {
    throw new TypeError('Invalid note in archive');
  }
  const { id, title, markdown, icon, font, parentId, position, updatedAt, archivedAt, databaseData, coverData } = note;
  return { id, title, markdown, icon, font, parentId, position, updatedAt, archivedAt,
    ...(databaseData === undefined ? {} : { databaseData }),
    ...(coverData === undefined ? {} : { coverData }) };
}

export function readNotebookArchive(value) {
  if (!object(value) || value.format !== 'notes-notebook' || value.version !== 1 ||
    !string(value.name) || !value.name.trim() || value.name.trim().length > 120 || !Array.isArray(value.notes)) {
    throw new TypeError('Invalid notebook archive');
  }
  const notes = value.notes.map(archiveNote);
  const indexed = new Map(notes.map(note => [note.id, note]));
  if (indexed.size !== notes.length) throw new TypeError('Duplicate note in archive');
  const checked = new Set();
  for (const note of notes) {
    const path = new Set();
    for (let current = note; current && !checked.has(current.id); current = indexed.get(current.parentId)) {
      if (path.has(current.id)) throw new TypeError('Cyclic notebook hierarchy');
      path.add(current.id);
    }
    for (const id of path) checked.add(id);
  }
  const files = new Map(notes.flatMap(note => note.databaseData ? JSON.parse(note.databaseData).files ?? [] : [])
    .map(file => [file.id, file.size]));
  const attachments = value.attachments ?? [];
  if (!Array.isArray(attachments) || attachments.length !== files.size) throw new TypeError('Missing notebook attachments');
  for (const { id, data } of attachments) {
    const size = files.get(id);
    if (!size || !string(data) || data.length !== 4 * Math.ceil(size / 3) ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length / 4 * 3 - (data.match(/=+$/)?.[0].length ?? 0) !== size) {
      throw new TypeError('Invalid notebook attachment');
    }
    files.delete(id);
  }
  return { format: 'notes-notebook', version: 1, name: value.name.trim(), notes,
    ...(attachments.length ? { attachments: attachments.map(({ id, data }) => ({ id, data })) } : {}) };
}

export function makeNotebookArchive(name, notes, attachments) {
  return readNotebookArchive({ format: 'notes-notebook', version: 1, name, notes, attachments });
}

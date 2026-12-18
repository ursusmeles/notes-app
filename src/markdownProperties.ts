import { parseDocument } from 'yaml';
import { readDatabaseData, setCellValue, type Property, type Value } from './databaseModel';
import type { Note } from './noteModel';

export type Field = { id: string; key: string; raw: Value; shown: Value };
export type Frontmatter = { id?: string; title?: string; markdown: string; properties: Map<string, Value> };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const reserved = ['title', 'notes-id', '__proto__', 'prototype', 'constructor'];
const scalar = (value: unknown): value is Value => value === null || typeof value === 'string' ||
  typeof value === 'boolean' || Number.isFinite(value) || (Array.isArray(value) && value.every(item => typeof item === 'string'));

export function parseMarkdown(raw: string, newEntry = false): Frontmatter {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const properties = new Map<string, Value>();
  const plain = { markdown: text, properties };
  if (!text.startsWith('---\n')) return plain;
  const end = /\n---(?:\n|$)/g;
  end.lastIndex = 3;
  const delimiter = end.exec(text);
  if (!delimiter) {
    if (text.startsWith('---\nnotes-id:')) throw new Error('Unclosed Notes header');
    return plain;
  }
  const header = text.slice(4, delimiter.index);
  if (!/^notes-id:/m.test(header) && !(newEntry && /^[^:\n]+:\s/m.test(header))) return plain;
  if (header.length > 1024 * 1024) throw new Error('Oversized Notes header');
  const doc = parseDocument(header, { version: '1.2', logLevel: 'silent', stringKeys: true });
  if (doc.errors.length || doc.warnings.length) throw new Error('Invalid Notes header');
  const map: unknown = doc.toJS({ mapAsMap: true, maxAliasCount: 0 });
  if (!(map instanceof Map)) throw new Error('Invalid Notes fields');
  const id = map.get('notes-id');
  const title = map.get('title');
  if ((map.has('notes-id') && (typeof id !== 'string' || !id)) ||
      (map.has('title') && typeof title !== 'string') || (id && title === undefined)) throw new Error('Invalid Notes identity');
  for (const [key, value] of map) {
    if (key === 'notes-id' || key === 'title') continue;
    if (typeof key !== 'string' || !scalar(value)) throw new Error('Invalid property');
    properties.set(key, value);
  }
  return { id, title, properties, markdown: text.slice(end.lastIndex) };
}

function editable(note: Note, parent?: Note) {
  const config = parent && readDatabaseData(parent).config;
  const properties = config?.enabled ? config.properties : readDatabaseData(note).fields ?? [];
  return properties.filter(p => !['icon', 'title', 'formula', 'rollup'].includes(p.type) && !p.formula);
}

function showOption(property: Property, id: string) {
  const options = property.options ?? [];
  const label = options.find(o => o.id === id)?.label;
  return label && options.filter(o => o.label === label).length === 1 ? label : id;
}

// Keep IDs alongside the last displayed values locally. A renamed column or
// tag must not turn yesterday's display label into a new property edit.
export function fieldsOf(note: Note, parent?: Note): Field[] {
  const values = readDatabaseData(note).values;
  const keys = new Set(reserved);
  return editable(note, parent).map(p => {
    const name = p.name.trim() || p.id;
    let key = name;
    for (let i = 2; keys.has(key); i++) key = name + ' (' + i + ')';
    keys.add(key);
    const raw = values && Object.hasOwn(values, p.id) ? values[p.id] ?? null : null;
    const shown = p.type === 'tags' && Array.isArray(raw) ? raw.map(id => showOption(p, id)) :
      p.type === 'status' && typeof raw === 'string' ? showOption(p, raw) : raw;
    return { id: p.id, key, raw, shown };
  });
}

export function formatMarkdown(note: Note, fields: Field[]) {
  const lines = ['---', 'notes-id: ' + JSON.stringify(note.id), 'title: ' + JSON.stringify(note.title)];
  for (const {key, shown} of fields) {
    const name = /^[\p{L}_][\p{L}\d _-]*$/u.test(key) ? key : JSON.stringify(key);
    const value = typeof shown === 'string' && /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?$/.test(shown) ? shown : JSON.stringify(shown);
    lines.push(name + ': ' + value);
  }
  return [...lines, '---', note.markdown].join('\n');
}

export function fieldsMatch(properties: Map<string, Value>, fields: Field[]) {
  return properties.size === fields.length && fields.every(f => same(properties.get(f.key), f.shown));
}

function decode(property: Property, value: Value): Value {
  if (value === null) return null;
  const option = (label: string) => {
    const matches = property.options?.filter(o => o.label === label || o.id === label) ?? [];
    if (matches.length !== 1) throw new Error('Unknown or ambiguous option');
    return matches[0]!.id;
  };
  switch (property.type) {
    case 'checkbox': if (typeof value === 'boolean') return value; break;
    case 'date': {
      if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(value)) break;
      const day = value.slice(0, 10);
      if (Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day + 'T')) return value;
      break;
    }
    case 'number': case 'currency': case 'progress': if (typeof value === 'number') return value; break;
    case 'text': case 'url': if (typeof value === 'string') return value; break;
    case 'status': if (typeof value === 'string') return option(value); break;
    case 'tags': if (Array.isArray(value)) return [...new Set(value.map(option))]; break;
    case 'relation': if (Array.isArray(value) && value.every(id => /^[A-Za-z0-9-]{1,128}$/.test(id))) return value; break;
  }
  throw new Error('Invalid value for ' + property.name);
}

export function mergeFields(note: Note, parent: Note | undefined, properties: Map<string, Value>, previous?: Field[]) {
  let conflict = false;
  const current = fieldsOf(note, parent);
  const schema = editable(note, parent);
  for (const [key, value] of properties) {
    const base = previous?.find(f => f.key === key);
    if (base && same(base.shown, value)) continue;
    const field = current.find(f => base ? f.id === base.id : f.key === key);
    const property = schema.find(p => p.id === field?.id);
    if (!field || !property || property.id === '__proto__') throw new Error('Unknown Notes property');
    if (same(field.shown, value)) continue;
    const next = decode(property, value);
    if (same(next, field.raw)) continue;
    if (base ? !same(base.raw, field.raw) : !previous && field.raw !== null) conflict = true;
    note = setCellValue(note, property, next);
  }
  return { note, conflict };
}

import { randomUUID } from 'node:crypto';
import { readDatabaseData } from '../shared/databaseRows.mjs';
import { parseWebsiteManifest } from '../shared/websiteManifest.mjs';
import { RequestError } from './store.mjs';

export const prefix = { h1: '# ', h2: '## ', h3: '### ', p: '' };
const propertyId = key => 'web-' + key;
const invalid = () => { throw new RequestError(400, 'Invalid website'); };

// Plain text only. Never publish Markdown URLs, embedded media, raw HTML or editor directives.
function copy(value, max) {
  if (typeof value !== 'string' || value.length > max * 2 || !value.trim() ||
      /[<>\u0000-\u001f\u007f]|notes:\/\/|\]\(|::[a-z]+\{|\*\*|__|~~|\x60/i.test(value)) return null;
  const text = value.trim().replace(/\\([!-/:-@[-\x60{-~])/g, '$1');
  return text.length <= max ? text : null;
}

export function readPage(page, note, schema) {
  const values = readDatabaseData(note).values;
  const fields = {}, blocks = {};
  const error = (reason, extra) => ({ problem: { title: page.title, reason, ...extra } });
  for (const field of page.fields) {
    const id = propertyId(field.key);
    const column = schema.properties.find(p => p?.id === id && p.type === 'text');
    const text = column && copy(values?.[id], field.max);
    if (!text) return error('field', { label: field.label, max: field.max });
    fields[field.key] = text;
  }
  if (note.markdown.length > 1024 * 1024) return error('structure');
  const parts = note.markdown.trim().split(/\r?\n(?:[ \t]*\r?\n)+/);
  if (parts.length !== page.blocks.length) return error('structure');
  for (const [i, block] of page.blocks.entries()) {
    const marker = prefix[block.type];
    const raw = parts[i];
    if (!raw.startsWith(marker) || (!marker && /^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|:::|---$)/.test(raw))) {
      return error('structure', { index: i + 1 });
    }
    const value = raw.slice(marker.length);
    const text = copy(value, block.max);
    if (!text) return error(value.length > block.max ? 'length' : 'structure', { index: i + 1, max: block.max });
    blocks[block.key] = text;
  }
  return { content: { id: page.id, path: page.path, language: page.language, fields, blocks } };
}

export function importWebsite(parent, raw, language) {
  let manifest;
  try { manifest = parseWebsiteManifest(raw); } catch { invalid(); }
  const { name, origin } = manifest;
  const en = language === 'en';
  const properties = [
    { id: 'page-url', name: 'URL', type: 'url' },
    { id: 'page-language', name: en ? 'Language' : 'Język', type: 'text' },
  ];
  const seen = new Set();
  for (const field of manifest.pages.flatMap(page => page.fields)) {
    if (seen.has(field.key)) continue;
    seen.add(field.key);
    properties.push({ id: propertyId(field.key), name: field.label, type: 'text' });
  }
  const columns = properties.map(({ id }, index) => ({ id, hidden: index > 2, width: index === 1 ? 112 : 224 }));
  columns.unshift({ id: 'title', hidden: false, width: 224 }, { id: 'icon', hidden: true, width: 44 });
  const views = [{ id: 'pages', type: 'table', name: en ? 'Pages' : 'Strony', columns,
    sorts: [], filters: [], filterJoin: 'all' }];
  const updatedAt = Date.now();
  const data = parent.databaseData ? JSON.parse(parent.databaseData) : {};
  const root = { ...parent, updatedAt,
    databaseData: JSON.stringify({ ...data, config: { enabled: true, properties, views } }) };
  const rows = [], pages = [];
  for (const page of manifest.pages) {
    const values = { 'page-url': origin + page.path, 'page-language': page.language };
    for (const field of page.fields) values[propertyId(field.key)] = field.value;
    const row = { id: randomUUID(), parentId: parent.id, title: page.title, icon: null, font: 'sans',
      position: rows.length, archivedAt: null, updatedAt, databaseData: JSON.stringify({ values }),
      markdown: page.blocks.map(block => prefix[block.type] + block.text).join('\n\n') };
    if (readPage(page, row, { properties }).problem) invalid();
    rows.push(row);
    pages.push({ id: page.id, path: page.path, language: page.language, title: page.title, noteId: row.id,
      fields: page.fields.map(({ key, label, max }) => ({ key, label, max })),
      blocks: page.blocks.map(({ key, type, max }) => ({ key, type, max })) });
  }
  return { root, rows, mapping: { name, origin, pages } };
}

export function availableParent(store, parent) {
  const visited = new Set();
  for (let note = parent; note; note = store.note(note.parentId)) {
    if (note.archivedAt !== null || readDatabaseData(note).template || visited.has(note.id)) return false;
    visited.add(note.id);
    if (!note.parentId) return true;
  }
  return false;
}

export function projectWebsite(store, parentId, mapping) {
  const pages = [], details = [];
  const parent = store.note(parentId);
  const schema = parent && readDatabaseData(parent).config;
  const unavailable = page => ({ pages: [], details: [{ title: page.title ?? mapping.name, reason: 'unavailable' }], hidden: true });
  if (!schema?.enabled || !availableParent(store, parent)) return unavailable(mapping);
  // Only the IDs created by this import are eligible, even if a private row
  // has the right path, title, position, or a duplicate set of properties.
  for (const page of mapping.pages) {
    const note = store.note(page.noteId);
    if (!note || note.parentId !== parentId || note.archivedAt !== null || readDatabaseData(note).template) return unavailable(page);
    const { content, problem } = readPage(page, note, schema);
    if (content) pages.push(content);
    else details.push(problem);
  }
  return { pages, details, hidden: false };
}

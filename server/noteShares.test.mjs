import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openNotebooks } from './notebooks.mjs';
import { openStore } from './store.mjs';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'notes-shares-'));
  const legacy = openStore(join(directory, 'notes.sqlite'));
  const catalog = openNotebooks(directory, legacy);
  const owner = catalog.replaceCreationKey();
  const book = catalog.create({ name: 'First' }, owner);
  t.after(() => {
    catalog.close();
    legacy.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { catalog, owner, book };
}

function note(id, extra = {}) {
  return { id, title: id, markdown: '', icon: null, font: 'sans', parentId: null,
    position: 0, updatedAt: 1, archivedAt: null, ...extra };
}

function write(catalog, book, notes) {
  catalog.useStore(book, store => store.sync({ workspace: book.id, revision: 0, changes: notes.map(next => {
    const previous = store.note(next.id);
    const base = previous ? createHash('sha256').update(JSON.stringify(previous)).digest('hex') : null;
    return { id: next.id, base, note: next };
  }) }, true, true));
}

test('a live link resolves one current note and rotation invalidates the previous code', t => {
  const { catalog, owner, book } = fixture(t);
  const other = catalog.create({ name: 'Other' }, owner);
  write(catalog, book, [note('plan', { markdown: 'Version 1' }), note('private-row', { parentId: 'plan' })]);
  write(catalog, other, [note('plan', { markdown: 'Other notebook' })]);
  const options = { type: 'create', days: null, viewId: null };
  const first = catalog.shares.manage(book, 'plan', options);
  assert.match(first.code, /^[A-Za-z0-9_-]{16}$/);
  assert.equal(catalog.authorize(first.code), undefined);
  assert.equal(catalog.shares.manage(other, 'plan'), null);
  assert.deepEqual(catalog.shares.manage(book, 'plan', options), first);
  assert.deepEqual(catalog.shares.publicNote(first.code),
    { title: 'plan', markdown: 'Version 1', icon: null, font: 'sans', coverData: undefined });
  write(catalog, book, [note('plan', { markdown: 'Live edit', updatedAt: 2 })]);
  assert.equal(catalog.shares.publicNote(first.code).markdown, 'Live edit');
  const next = catalog.shares.manage(book, 'plan', { ...options, type: 'rotate', code: first.code });
  assert.equal(catalog.shares.publicNote(first.code), undefined);
  assert.equal(catalog.shares.publicNote(next.code).markdown, 'Live edit');
  assert.throws(() => catalog.shares.manage(book, 'plan', { ...options, type: 'rotate', code: first.code }), { status: 409 });
  assert.equal(catalog.shares.publicNote(next.code).markdown, 'Live edit');
});

test('a shared database view publishes only the chosen fields and filtered rows', t => {
  const { catalog, book } = fixture(t);
  const properties = [
    { id: 'date', name: 'Data', type: 'date' },
    { id: 'visible', name: 'Publiczny', type: 'checkbox' },
    { id: 'secret', name: 'Uwagi', type: 'text' },
  ];
  const view = { id: 'calendar', name: 'Kalendarz', type: 'calendar', dateId: 'date',
    columns: [{ id: 'icon', width: 52, hidden: true }], sorts: [], filterJoin: 'all',
    filters: [{ id: 'published', property: 'visible', op: 'eq', value: true }] };
  const database = config => note('calendar', { markdown: 'Private database note body', databaseData: JSON.stringify({ config }) });
  write(catalog, book, [database({ enabled: true, views: [view], properties }),
    note('public-entry', { title: 'Plan', parentId: 'calendar', markdown: 'Private event body',
      databaseData: JSON.stringify({ values: { date: '2026-12-10', visible: true, secret: 'Hidden value' } }) }),
    note('private-entry', { parentId: 'calendar', databaseData: JSON.stringify({ values: { visible: false } }) }),
  ]);
  const { code } = catalog.shares.manage(book, 'calendar', { type: 'create', viewId: view.id, days: 7 });
  const payload = catalog.shares.publicNote(code);
  assert.deepEqual(payload.view.fields.map(({ property }) => property.id), ['title', 'date']);
  assert.deepEqual(payload.view.rows, [['Plan', '2026-12-10']]);
  assert.doesNotMatch(JSON.stringify(payload), /Private|Hidden|private-entry|public-entry|secret|visible/);
  write(catalog, book, [database({ enabled: true, views: [{ ...view, filters: [],
    columns: [...view.columns, { id: 'secret', width: 150, hidden: false }] }], properties })]);
  assert.deepEqual(catalog.shares.publicNote(code).view.rows, payload.view.rows);
  assert.deepEqual(catalog.shares.publicNote(code).view.fields, payload.view.fields);
  write(catalog, book, [database({ enabled: true, views: [{ ...view, filters: [] }], properties: properties.filter(p => p.id !== 'visible') })]);
  assert.equal(catalog.shares.publicNote(code), undefined);
});

test('archiving a parent makes a descendant share unavailable', t => {
  const { catalog, book } = fixture(t);
  write(catalog, book, [note('folder'), note('entry', { parentId: 'folder' })]);
  const { code } = catalog.shares.manage(book, 'entry', { type: 'create', viewId: null, days: null });
  write(catalog, book, [note('folder', { archivedAt: 2 })]);
  assert.equal(catalog.shares.publicNote(code), undefined);
});

test('embedded private views are omitted from public Markdown without altering the source', t => {
  const { catalog, book } = fixture(t);
  const layout = encodeURIComponent(JSON.stringify({ filters: [{ value:'Private terms' }] }));
  const block = '::notesDatabase{source="private-db" layout="' + layout + '"}';
  const markdown = ['Overview', block, 'Details', block, 'End'].join('\n\n');
  write(catalog,book,[note('overview',{markdown})]);
  const {code} = catalog.shares.manage(book,'overview',{type:'create',days:null,viewId:null});
  const shared = catalog.shares.publicNote(code);
  assert.deepEqual(shared.markdown.trim().split(/\n+/),['Overview','Details','End']);
  assert.doesNotMatch(JSON.stringify(shared),/private-db|Private|notesDatabase/);
  assert.equal(catalog.useStore(book,store=>store.note('overview').markdown),markdown);
});

test('filtering by private relations cannot publish a broader view by dropping the filter', t => {
  const { catalog, book } = fixture(t);
  const relation = {id:'contacts',name:'Kontakty',type:'relation',databaseId:'people'};
  const view = { id:'base',type:'table',name:'Tabela',columns:[],filterJoin:'all',sorts:[],
    filters:[{id:'one',property:'contacts',op:'contains',value:'person'}] };
  const config = { enabled:true,views:[view],properties:[relation] };
  write(catalog,book,[note('project',{databaseData:JSON.stringify({config})})]);
  assert.throws(()=>catalog.shares.manage(book,'project',{type:'create',days:null,viewId:'base'}),{status:400});
  assert.equal(catalog.shares.manage(book,'project'),null);
});

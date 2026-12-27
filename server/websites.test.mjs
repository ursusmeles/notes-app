import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { validDatabase } from '../shared/notebookArchive.mjs';
import { openNotebooks } from './notebooks.mjs';
import { openStore } from './store.mjs';

function manifest() {
  return { version: 1, name: 'Example', origin: 'https://example.org', pages: [{
    id: 'pl', path: '/pl/', title: 'Strona', language: 'pl',
    fields: [{ key: 'seoTitle', label: 'SEO title', value: 'Plan na dziś', max: 60 }],
    blocks: [{ key: 'hero', type: 'h1', text: 'Witamy', max: 40 },
      { key: 'intro', type: 'p', text: 'Dzień dobry', max: 100 }],
  }] };
}

function note(id, extra = {}) {
  return { id, title: id, markdown: '', icon: null, font: 'sans', parentId: null,
    position: 0, updatedAt: 1, archivedAt: null, ...extra };
}

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'notes-sites-'));
  const legacy = openStore(join(directory, 'notes.sqlite'));
  const catalog = openNotebooks(directory, legacy);
  t.after(() => {
    catalog.close();
    legacy.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const owner = catalog.replaceCreationKey();
  function notebook(name) {
    const book = catalog.create({ name }, owner);
    const use = fn => catalog.useStore(book, fn);
    const write = (...notes) => use(store => store.sync({ ...store.info(), changes: notes.map(next => {
      const previous = store.note(next.id);
      const base = previous ? createHash('sha256').update(JSON.stringify(previous)).digest('hex') : null;
      return { id: next.id, base, note: next };
    }) }, true, true, true));
    write(note('site', { markdown: 'Private project notes' }));
    return {
      write, use, read: id => use(store => store.note(id)),
      manage: (action, id = 'site') => catalog.websites.manage(book, id, action),
    };
  }
  return { ...notebook('First'), notebook, published: code => catalog.websites.publicSite(code) };
}

const connect = () => ({ action: 'connect', manifest: manifest(), automatic: false });

test('website import syncs ordinary database entries and only publishes configured copy', t => {
  const { write, read, use, manage, notebook, published } = fixture(t);
  const other = notebook('Second');
  const before = use(store => store.info());
  const status = manage(connect());
  assert.equal(status.connected, true);
  assert.match(status.code, /^[a-f0-9]{32}$/);
  assert.equal(status.automatic, false);
  assert.equal(status.updatedAt, null);
  assert.ok(published(status.code) == null);
  assert.equal(status.parentId, 'site');
  assert.equal(status.pages.length, 1);
  const delta = use(store => store.sync({ ...before, changes: [] }, true, true, true));
  assert.equal(delta.notes.length, 2);
  assert.equal(read('site').markdown, 'Private project notes');
  assert.ok(validDatabase(read('site').databaseData));
  const [row] = use(store => store.children('site'));
  assert.ok(validDatabase(row.databaseData));
  assert.equal(row.markdown.trim(), '# Witamy\n\nDzień dobry');
  assert.equal(JSON.parse(row.databaseData).values['web-seoTitle'], 'Plan na dziś');
  assert.equal(manage(undefined, row.id).code, status.code);
  other.write(note(row.id, { parentId: 'site', markdown: 'Private copy in second notebook' }));
  assert.equal(other.manage().connected, false);
  assert.equal(other.manage(undefined, row.id).connected, false);
  assert.ok(published('0'.repeat(32)) == null);

  const data = JSON.parse(row.databaseData);
  data.values['web-seoTitle'] = 'Nowa strona';
  data.values.private = 'Never publish';
  write({ ...row, markdown: '# Cześć\n\nKrótkie powitanie', databaseData: JSON.stringify(data) },
    note('other', { parentId: 'site', markdown: 'Private sibling' }),
    note('child', { parentId: row.id, markdown: 'Private subpage' }));
  const { code } = status;
  for (const action of ['publish', 'disconnect', 'automatic']) {
    assert.throws(() => manage({ action, code: '0'.repeat(32), enabled: true }), { status: 409 });
  }
  assert.equal(manage().code, code);
  assert.equal(manage().automatic, false);
  assert.ok(published(code) == null);
  manage({ action: 'publish', code });
  const live = published(status.code);
  assert.ok(Number.isSafeInteger(live.updatedAt));
  assert.deepEqual(live, { version: 1, updatedAt: live.updatedAt, pages: [{
    id: 'pl', path: '/pl/', language: 'pl', fields: { seoTitle: 'Nowa strona' },
    blocks: { hero: 'Cześć', intro: 'Krótkie powitanie' },
  }] });
  manage({ action: 'disconnect', code });
  assert.equal(manage().connected, false);
  assert.ok(published(status.code) == null);
  assert.equal(read(row.id).markdown, '# Cześć\n\nKrótkie powitanie');
});

test('automatic publishing waits for stable copy and respects manual mode', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { use, write, manage, published } = fixture(t);
  const { code } = manage(connect());
  manage({ action: 'publish', code });
  const [row] = use(store => store.children('site'));
  const edit = text => write({ ...row, updatedAt: Date.now(), markdown: '# ' + text + '\n\nDzień dobry' });
  const hero = () => published(code).pages[0].blocks.hero;
  edit('Draft');
  assert.equal(manage().pending, true);
  t.mock.timers.tick(60_000);
  assert.equal(hero(), 'Witamy');
  manage({ action: 'automatic', code, enabled: true });
  edit('Typing');
  assert.equal(hero(), 'Witamy');
  t.mock.timers.tick(20_000);
  edit('Finished');
  assert.equal(manage().pending, true);
  t.mock.timers.tick(15_000);
  assert.equal(hero(), 'Witamy');
  t.mock.timers.tick(16_000);
  assert.equal(hero(), 'Finished');
  assert.equal(manage().pending, false);
  manage({ action: 'automatic', code, enabled: false });
  edit('Unpublished');
  assert.equal(manage().pending, true);
  t.mock.timers.tick(60_000);
  assert.equal(hero(), 'Finished');
});

test('invalid copy or metadata preserves the last published website', t => {
  const { use, manage, write, published } = fixture(t);
  const { code } = manage(connect());
  manage({ action: 'publish', code });
  const good = published(code);
  const [row] = use(store => store.children('site'));
  const data = JSON.parse(row.databaseData);
  data.values['web-seoTitle'] = 'x'.repeat(61);
  for (const edit of [
    { markdown: '# Missing paragraph' },
    { markdown: '## Wrong heading\n\nDzień dobry' },
    { markdown: '# ' + 'x'.repeat(41) + '\n\nDzień dobry' },
    { databaseData: JSON.stringify(data) },
  ]) {
    write({ ...row, ...edit });
    assert.throws(() => manage({ action: 'publish', code }), { status: 422 });
    assert.deepEqual(published(code), good);
  }
});

test('archiving, moving or deleting a connected page hides the feed', t => {
  const { use, manage, write, read, published } = fixture(t);
  const { code } = manage(connect());
  manage({ action: 'publish', code });
  const site = read('site');
  const [row] = use(store => store.children('site'));
  const good = published(code);
  assert.ok(good);
  for (const change of [
    { ...site, archivedAt: 123 },
    { ...row, archivedAt: 123 },
    { ...row, parentId: null },
  ]) {
    write(change);
    assert.ok(published(code) == null);
    write(site, row);
    assert.deepEqual(published(code), good);
  }
  use(store => {
    const base = createHash('sha256').update(JSON.stringify(store.note(row.id))).digest('hex');
    store.sync({ ...store.info(), changes: [{ id: row.id, base, note: null }] }, true, true, true);
  });
  assert.ok(published(code) == null);
});

test('website setup rejects malformed mappings and unsuitable destinations before adding rows', t => {
  const { use, manage, write, read } = fixture(t);
  assert.throws(() => manage(connect(), 'absent'), { status: 404 });
  for (const invalid of [
    { ...manifest(), version: 2 },
    { ...manifest(), origin: 'http://example.org' },
    { ...manifest(), origin: 'https://owner@example.org' },
    { ...manifest(), pages: [{ ...manifest().pages[0], path: '//other.example/' }] },
    { ...manifest(), pages: [{ ...manifest().pages[0], blocks: [
      { key: 'constructor', text: 'Unsafe', max: 10, type: 'p' },
    ] }] },
    { ...manifest(), pages: [] },
    { ...manifest(), pages: [...manifest().pages, ...manifest().pages] },
  ]) {
    assert.throws(() => manage({ ...connect(), manifest: invalid }), { status: 400 });
  }
  assert.equal(read('site').databaseData, undefined);
  assert.deepEqual(use(store => store.children('site')), []);
  write(note('occupied', { parentId: 'site' }));
  assert.throws(() => manage(connect()), { status: 409 });
  assert.equal(read('site').markdown, 'Private project notes');
  assert.equal(read('occupied').parentId, 'site');
});

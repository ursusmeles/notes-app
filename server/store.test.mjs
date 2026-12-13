import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { openStore } from './store.mjs';

test('independent devices, stale edits, lost replies and deletions', t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const token = db.pair('phone');
  assert.ok(db.authorized(token));
  assert.ok(!db.authorized('invalid'));
  const { workspace } = db.info();
  const sync = (changes, revision = -1) => db.sync({ workspace, revision, changes });
  const base = n => createHash('sha256').update(JSON.stringify(n)).digest('hex');
  const n = { id: 'a', title: 'Title', markdown: 'one', icon: null, font: 'mono', parentId: null, position: 0, updatedAt: 1, archivedAt: null };
  const add = { id: n.id, base: null, note: n };
  const first = sync([add]);
  assert.deepEqual(sync([]).notes, [n]);
  assert.equal(sync([], first.revision), null);
  assert.deepEqual(sync([add]), first);
  const edit = { id: n.id, base: base(n), note: { ...n, markdown: 'phone', updatedAt: 2 } };
  const offline = { ...edit, note: { ...n, markdown: 'desktop', updatedAt: 2 } };
  sync([edit]);
  const conflict = sync([offline]);
  assert.deepEqual(conflict.notes.map(x => x.markdown).sort(), ['desktop', 'phone']);
  assert.deepEqual(sync([offline]), conflict);
  assert.equal(sync([{ id: n.id, base: base(n), note: null }]).notes.length, 2);
  const deleted = sync([{ id: n.id, base: base(edit.note), note: null }]);
  assert.ok(!deleted.notes.some(x => x.id === n.id));
  assert.ok(!sync([add]).notes.some(x => x.id === n.id));
  assert.throws(() => db.sync({ workspace: 'other', revision: 0, changes: [add] }), { status: 409 });
  const before = sync([]);
  assert.throws(() => sync([{ ...add, id: 'b', note: { ...n, id: 'b' } }, { id: 'bad' }]), { status: 400 });
  assert.deepEqual(sync([]), before);
  db.revoke('phone');
  assert.ok(!db.authorized(token));
});

test('database-aware and legacy clients share notes without stripping database settings or values', t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const { workspace } = db.info();
  const sync = (changes, databases = false) => db.sync({ workspace, revision: -1, changes }, databases);
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const plain = { id: 'database', title: 'Plans', markdown: 'Original body', icon: null, font: 'sans',
    parentId: null, position: 0, updatedAt: 1, archivedAt: null };
  sync([{ id: plain.id, base: null, note: plain }]);
  const enabled = { ...plain, databaseData: '{"config":{"enabled":true}}', updatedAt: 2 };
  sync([{ id: plain.id, base: hash(plain), note: enabled }], true);
  const [legacy] = sync([]).notes;
  assert.equal(legacy.databaseData, undefined);
  const edited = { ...legacy, markdown: 'Updated on Android 0.9', updatedAt: 3 };
  sync([{ id: plain.id, base: hash(legacy), note: edited }]);
  const [full] = sync([], true).notes;
  assert.deepEqual(full, { ...edited, databaseData: enabled.databaseData });
  const suppressed = { ...full, databaseData: '{"config":{"enabled":false}}', updatedAt: 4 };
  sync([{ id: plain.id, base: hash(full), note: suppressed }], true);
  assert.deepEqual(sync([], true).notes, [suppressed]);
  assert.equal(sync([]).notes.length, 1);
});

test('older clients edit notes without reading or removing covers', t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const { workspace } = db.info();
  const sync = (changes, version) => db.sync({ workspace, revision: -1, changes }, version >= 2, version >= 3);
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const note = { id: 'one', title: 'Plans', markdown: 'Body', icon: null, font: 'sans', parentId: null,
    position: 0, updatedAt: 1, archivedAt: null, databaseData: '{}', coverData: '{"kind":"upload"}' };
  sync([{ id: note.id, base: null, note }], 3);
  const [v2] = sync([], 2).notes;
  assert.equal(v2.coverData, undefined);
  assert.equal(v2.databaseData, note.databaseData);
  sync([{ id: note.id, base: hash(v2), note: { ...v2, databaseData: '{"values":{}}', title: 'Edited title' } }], 2);
  const [v1] = sync([], 1).notes;
  assert.equal(v1.coverData, undefined);
  assert.equal(v1.databaseData, undefined);
  sync([{ id: note.id, base: hash(v1), note: { ...v1, markdown: 'Edited body' } }], 1);
  const [full] = sync([], 3).notes;
  assert.deepEqual(full, { ...note, title: 'Edited title', markdown: 'Edited body', databaseData: '{"values":{}}' });
  const { coverData, ...withoutCover } = full;
  sync([{ id: note.id, base: hash(full), note: withoutCover }], 3);
  assert.deepEqual(sync([], 3).notes, [withoutCover]);
});

test('incremental peers, tombstones, older clients and lost responses', t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const { workspace } = db.info();
  const exchange = (revision, changes = [], delta = true) => db.sync({ workspace, revision, changes }, true, true, delta);
  const create = id => ({ id, base: null, note: { id, title: id, markdown: '', icon: null, font: 'sans', parentId: null,
    position: 0, updatedAt: 1, archivedAt: null } });
  const a = create('a'), b = create('b');
  const first = exchange(-1, [a, b], false);
  assert.equal(first.notes.length, 2);
  assert.equal(exchange(first.revision), null);
  const edit = { id: 'a', base: createHash('sha256').update(JSON.stringify(a.note)).digest('hex'),
    note: { ...a.note, markdown: 'edited' } };
  const changed = exchange(first.revision, [edit]);
  assert.deepEqual(changed.notes, [edit.note]);
  assert.deepEqual(exchange(first.revision, [edit]), changed);
  assert.equal(exchange(-1).notes.length, 2);
  const conflict = exchange(changed.revision, [{ ...edit, note: { ...a.note, title: 'stale' } }]);
  assert.equal(conflict.notes.length, 2);
  assert.ok(conflict.notes.some(n => n.id.startsWith('conflict-')));
  exchange(conflict.revision, [{ id: 'b', note: null, base: createHash('sha256').update(JSON.stringify(b.note)).digest('hex') }], false);
  assert.deepEqual(exchange(conflict.revision).removed, ['b']);
  assert.equal(exchange(-1, [], false).notes.length, 2);
});

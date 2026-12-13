import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { openStore } from './store.mjs';

const hash = note => createHash('sha256').update(JSON.stringify(note)).digest('hex');
const properties = [
  { id: 'name', type: 'text', name: 'Opis' },
  { id: 'projects', type: 'relation', name: 'Projekty', databaseId: 'projects-db' },
  { id: 'date', type: 'date', name: 'Termin' },
  { id: 'count', type: 'rollup', name: 'Liczba projektów', relationId: 'projects', aggregate: 'count' },
  { id: 'progress', type: 'progress', name: 'Postęp', display: 'ring' },
];
const views = ['gallery', 'timeline', 'table'].map(type => ({
  id: 'view-' + type, name: type, type, columns: [{ id: 'name', width: 160, hidden: false }],
  filters: [], sorts: [], filterJoin: 'all', ...(type === 'timeline' ? { dateId: 'date' } : {}),
}));
const original = {
  id: 'db', title: 'Plans', markdown: 'Original', icon: null, font: 'sans', parentId: null,
  position: 0, updatedAt: 1, archivedAt: null,
  // Whitespace is deliberate. An unrelated edit must preserve the stored bytes.
  databaseData: JSON.stringify({ config: { enabled: true, properties, views } }, null, 2),
  coverData: '{"kind":"upload"}',
};

function fixture(t) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const { workspace } = db.info();
  const sync = (version, changes = [], revision = -1) =>
    db.sync({ workspace, revision, changes }, true, version >= 3, version >= 4);
  assert.deepEqual(sync(4, [{id: original.id, base: null, note: original}]).notes, [original]);
  return sync;
}

for (const version of [2, 3]) {
  test('v' + version + ' sees supported fields and table fallbacks without altering v4', t => {
    const sync = fixture(t);
    const [legacy] = sync(version).notes;
    const { config } = JSON.parse(legacy.databaseData);
    assert.deepEqual(config.properties, [properties[0], properties[2]]);
    assert.deepEqual(config.views.map(v => [v.id, v.type]), views.map(v => [v.id, 'table']));
    assert.equal(legacy.coverData, version === 3 ? original.coverData : undefined);
    assert.deepEqual(sync(4).notes, [original]);
  });
}

test('v3 body edit and lost reply preserve exact v4 schema and cover', t => {
  const sync = fixture(t);
  const { notes: [legacy], revision } = sync(3);
  const edit = { title: 'From phone', markdown: 'Revised', updatedAt: 2 };
  const changes = [{ id: legacy.id, base: hash(legacy), note: { ...legacy, ...edit } }];
  const result = sync(3, changes, revision);
  assert.equal(result.revision, revision + 1);
  assert.deepEqual(result.notes, [changes[0].note]);
  assert.deepEqual(sync(3, changes, revision), result);
  assert.deepEqual(sync(4).notes, [{ ...original, ...edit }]);
  assert.equal(sync(4, [], result.revision), null);
});

test('v3 field rename preserves v4-only fields and restores the original view types', t => {
  const sync = fixture(t);
  const { notes: [legacy], revision } = sync(3);
  const data = JSON.parse(legacy.databaseData);
  data.config.properties.find(p => p.id === 'name').name = 'Uwagi';
  const note = { ...legacy, databaseData: JSON.stringify(data), updatedAt: 2 };
  sync(3, [{ id: note.id, base: hash(legacy), note }], revision);
  const result = sync(4, [], revision);
  assert.equal(result.notes.length, 1);
  const [full] = result.notes;
  assert.equal(full.id, original.id);
  assert.equal(full.coverData, original.coverData);
  const config = JSON.parse(full.databaseData).config;
  const byId = new Map(config.properties.map(p => [p.id, p]));
  assert.equal(config.properties.length, properties.length);
  for (const p of properties) assert.deepEqual(byId.get(p.id), p.id === 'name' ? { ...p, name: 'Uwagi' } : p);
  assert.deepEqual(config.views, views);
});

test('first v4 sync accepts pending edits from a v3 snapshot without losing the full schema', t => {
  const sync = fixture(t);
  const [legacy] = sync(3).notes;
  const edit = { title: 'Edited offline', updatedAt: 4 };
  const change = { id: legacy.id, base: hash(legacy), note: { ...legacy, ...edit } };
  const result = sync(4, [change]);
  assert.deepEqual(result.notes, [{ ...original, ...edit }]);
  assert.deepEqual(sync(4, [change]), result);
  assert.deepEqual(sync(3).notes, [change.note]);
});

test('a concurrent v4 edit survives a stale v3 write', t => {
  const sync = fixture(t);
  const [legacy] = sync(3).notes;
  const edited = { ...original, markdown: 'Server edit', updatedAt: 5 };
  sync(4, [{ id: original.id, base: hash(original), note: edited }]);
  const change = { id: legacy.id, base: hash(legacy), note: { ...legacy, markdown: 'Android edit', updatedAt: 6 } };
  sync(3, [change]);
  const { notes } = sync(4);
  assert.equal(notes.length, 2);
  assert.deepEqual(notes.find(n => n.id === original.id), edited);
  assert.equal(notes.find(n => n.id.startsWith('conflict-')).markdown, 'Android edit');
});

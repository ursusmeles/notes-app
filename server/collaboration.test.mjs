import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openStore } from './store.mjs';

const note = { id: 'list', title: 'List', markdown: 'orange', icon: null, font: 'sans',
  parentId: null, position: 0, updatedAt: 1, archivedAt: null };
const hash = n => n && createHash('sha256').update(JSON.stringify(n)).digest('hex');
const change = (base, next) => ({ id: (base ?? next).id, base: hash(base), note: next });
const send = (db, actor, ...changes) => db.sync({ ...db.info(), changes }, true, true, true, actor);
const edit = (db, actor, base, next) => send(db, actor, change(base, next));
const all = db => db.sync({ ...db.info(), revision: -1, changes: [] }, true, true, true).notes;

function setup(t, initial = note) {
  const db = openStore(':memory:');
  t.after(() => db.close());
  edit(db, 'desktop', null, initial);
  return db;
}

test('merges task edits, separate cells and moves, then acknowledges the original submission after a lost reply', t => {
  const base = { ...note, markdown: '- [ ] red\n- [ ] blue', databaseData: '{"values":{"level":2,"done":false}}' };
  const db = setup(t, base);
  const remote = { ...base, title: 'Supplies', markdown: '- [x] red\n- [ ] blue', updatedAt: 2,
    databaseData: '{"values":{"level":3,"done":false}}' };
  const local = { ...base, markdown: '- [ ] red\n- [x] blue', parentId: 'parent', updatedAt: 3,
    databaseData: '{"values":{"level":2,"done":true}}' };
  send(db, 'desktop', change(null, { ...note, id: 'parent' }), change(base, remote));
  const result = edit(db, 'phone', base, local);
  assert.deepEqual(result.acks, [{ id: note.id, hash: hash(local), status: 'merged' }]);
  assert.equal(result.notes.length, 1);
  const merged = db.note(note.id);
  assert.deepEqual(result.notes, [merged]);
  assert.equal(merged.parentId, 'parent');
  assert.equal(merged.title, 'Supplies');
  assert.equal(merged.markdown, '- [x] red\n- [x] blue');
  assert.deepEqual(JSON.parse(merged.databaseData).values, { level: 3, done: true });
  const latest = { ...merged, markdown: 'finished', updatedAt: 5 };
  edit(db, 'desktop', merged, latest);
  const retry = edit(db, 'phone', base, local);
  assert.deepEqual(retry.acks, result.acks);
  assert.deepEqual(retry.notes, [latest]);
  assert.equal(retry.revision, result.revision + 1);
  assert.equal(edit(db, 'phone', base, null).acks[0].status, 'kept');
  assert.deepEqual(db.note(note.id), latest);
});

test('same-offset insertions converge and do not duplicate on a later retry', t => {
  const db = setup(t);
  const first = { ...note, markdown: 'orange red', updatedAt: 2 };
  const second = { ...note, markdown: 'orange blue', updatedAt: 3 };
  edit(db, 'desktop', note, first);
  const merged = edit(db, 'phone', note, second);
  assert.equal(merged.acks[0].status, 'merged');
  assert.equal(merged.notes[0].markdown, 'orange red blue');
  assert.deepEqual(edit(db, 'phone', note, second), merged);
  assert.equal(edit(db, 'desktop', note, first).revision, merged.revision);
  const continued = edit(db, 'phone', note, { ...second, markdown: 'orange blue!', updatedAt: 4 });
  assert.equal(continued.notes[0].markdown, 'orange red blue!');
  assert.deepEqual(edit(db, 'phone', note, second).notes, continued.notes);
  assert.equal(all(db).length, 1);
});

test('continued typing after a lost creation or edit acknowledgement uses the last submitted text', t => {
  const db = setup(t);
  const created = { ...note, markdown: 'orange juice', updatedAt: 2 };
  edit(db, 'desktop', null, created);
  assert.equal(db.note(note.id).markdown, created.markdown);
  const first = { ...created, markdown: 'orange juice and apple', updatedAt: 3 };
  edit(db, 'desktop', created, first);
  edit(db, 'tablet', first, { ...first, title: 'Order', updatedAt: 4 });
  const continued = { ...first, markdown: 'orange juice and apples', updatedAt: 5 };
  edit(db, 'desktop', created, continued);
  assert.equal(db.note(note.id).markdown, continued.markdown);
  assert.equal(db.note(note.id).title, 'Order');
  assert.equal(all(db).length, 1);
});

test('identical daily notes created offline converge even when the device clocks differ', t => {
  const day = { ...note, id: 'notes-day-2026-12-27' };
  const db = setup(t, day);
  const result = edit(db, 'phone', null, { ...day, updatedAt: 123 });
  assert.equal(result.acks[0].status, 'merged');
  assert.deepEqual(all(db), [day]);
});

const draft = updatedAt => ({ ...note, markdown: 'blue' + updatedAt, updatedAt });
const remote = { ...note, markdown: 'green', updatedAt: 2 };

test('one fork per conflicting editing session survives restarts, autosaves and out-of-order retries', t => {
  const dir = mkdtempSync(join(tmpdir(), 'notes-sync-'));
  const path = join(dir, 'workspace.sqlite');
  let db = openStore(path);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  edit(db, 'desktop', null, note);
  edit(db, 'desktop', note, remote);
  const original = edit(db, 'phone', note, draft(3));
  const { fork } = original.acks[0];
  assert.ok(fork?.startsWith('conflict-'));
  assert.equal(original.acks[0].status, 'conflict');
  db.close();
  db = openStore(path);
  for (const n of [4, 5, 6]) assert.equal(edit(db, 'phone', note, draft(n)).acks[0].fork, fork);
  const retry = edit(db, 'phone', note, draft(3));
  assert.deepEqual(retry.acks, original.acks);
  assert.equal(retry.revision, original.revision + 3);
  assert.deepEqual(retry.notes, [remote, db.note(fork)]);
  assert.equal(db.note(fork).markdown, draft(6).markdown);
  assert.equal(db.note(fork).title, 'List (kopia konfliktowa)');
  assert.equal(all(db).length, 2);
  const other = edit(db, 'tablet', note, draft(6));
  assert.notEqual(other.acks[0].fork, fork);
  assert.equal(all(db).length, 3);
});

test('a session cannot overwrite a fork another editor changed or deleted', t => {
  const db = setup(t);
  edit(db, 'desktop', note, remote);
  const first = edit(db, 'phone', note, draft(3)).acks[0].fork;
  const manual = { ...db.note(first), markdown: 'preserve this edit', updatedAt: 4 };
  edit(db, 'desktop', db.note(first), manual);
  edit(db, 'phone', note, draft(3));
  const second = edit(db, 'phone', note, draft(5)).acks[0].fork;
  assert.notEqual(second, first);
  assert.deepEqual(db.note(first), manual);
  edit(db, 'desktop', db.note(second), null);
  const retry = edit(db, 'phone', note, draft(5));
  assert.deepEqual(retry.removed, [second]);
  const third = edit(db, 'phone', note, draft(6)).acks[0].fork;
  assert.notEqual(third, second);
  assert.equal(db.note(second), undefined);
  const next = { ...db.note(third), title: 'renamed', updatedAt: 7 };
  const batch = send(db, 'phone', change(note, draft(8)), change(db.note(third), next));
  assert.notEqual(batch.acks[0].fork, third);
  assert.deepEqual(db.note(third), next);
});

test('an expired retry does not acquire a copy that was edited independently', t => {
  const db = setup(t);
  edit(db, 'desktop', note, remote);
  const fork = edit(db, 'phone', note, draft(3)).acks[0].fork;
  const manual = { ...db.note(fork), title: 'Resolved', updatedAt: 4 };
  edit(db, 'tablet', db.note(fork), manual);
  for (let i = 0; i < 130; i++) {
    edit(db, 'desktop', db.note(note.id), { ...remote, updatedAt: 5 + i });
  }
  assert.equal(edit(db, 'phone', note, draft(3)).acks[0].fork, fork);
  assert.notEqual(edit(db, 'phone', note, draft(4)).acks[0].fork, fork);
  assert.deepEqual(db.note(fork), manual);
});

test('bounded history retains frequent bases and spaced checkpoints, never discloses deleted notes', t => {
  const db = setup(t);
  let current = note;
  const originalTime = Date.now();
  let elapsed = 0;
  t.mock.method(Date, 'now', () => originalTime + elapsed);
  for (let i = 0; i < 40; i++) {
    elapsed += 600_000;
    const next = draft(i + 2);
    edit(db, 'desktop', current, next);
    current = next;
  }
  assert.equal(db.history(note.id).length, 32);
  for (let i = 42; i < 86; i++) {
    edit(db, 'desktop', current, draft(i));
    current = draft(i);
  }
  const history = db.history(note.id);
  assert.equal(history.length, 32);
  assert.deepEqual(history.slice(0, 16).map(h => h.updatedAt), Array.from({ length: 16 }, (_, i) => 84 - i));
  assert.equal(history[16].updatedAt, 40);
  assert.deepEqual(Object.keys(history[0]).sort(), ['hash', 'savedAt', 'title', 'updatedAt']);
  assert.deepEqual(db.version(note.id, history[0].hash), draft(84));
  assert.equal(db.version('other', history[0].hash), undefined);
  assert.equal(db.version(note.id, hash(note)), undefined);
  const stale = edit(db, 'tablet', note, { ...note, title: 'offline' });
  assert.equal(stale.acks[0].status, 'conflict');
  assert.deepEqual(db.note(note.id), current);
  edit(db, 'desktop', current, null);
  assert.deepEqual(db.history(note.id), []);
  assert.equal(db.version(note.id, history[0].hash), undefined);
  assert.deepEqual(edit(db, 'desktop', draft(84), current).removed, [note.id]);
  assert.equal(db.note(note.id), undefined);
});

test('a device going offline mid-burst can merge from the received revision or from its last confirmed one', t => {
  const db = setup(t);
  const { workspace } = db.info();
  const poll = (actor, revision, changes = []) => db.sync({ workspace, revision, changes }, true, true, true, actor);
  t.mock.method(Date, 'now', () => 1_000_000);
  let latest = note;
  function type(count) {
    for (let i = 0; i < count; i++) {
      const next = { ...latest, markdown: 'red ' + latest.updatedAt + '\nblue\ngreen', updatedAt: latest.updatedAt + 1 };
      edit(db, 'desktop', latest, next);
      latest = next;
    }
  }
  type(21);
  const phone = poll('phone', 1);
  type(3);
  const tablet = poll('tablet', 1);
  type(6);
  poll('tablet', tablet.revision); // reply lost, so the tablet still has its earlier base
  type(45);
  for (const { notes: [base] } of [phone, tablet]) {
    assert.ok(!db.history(note.id).some(item => item.hash === hash(base)));
    assert.equal(db.version(note.id, hash(base)), undefined);
  }
  function update(actor, { revision, notes: [base] }, word) {
    const local = { ...base, markdown: base.markdown.replace(word, word.toUpperCase()), updatedAt: 100 };
    const result = poll(actor, revision, [change(base, local)]);
    assert.equal(result.acks[0].status, 'merged');
  }
  update('phone', phone, 'blue');
  update('tablet', tablet, 'green');
  assert.equal(db.note(note.id).markdown, 'red 75\nBLUE\nGREEN');
  assert.equal(all(db).length, 1);
});

test('invalid batches roll back versions and receipts, and a concurrent move cannot make the hierarchy circular', t => {
  const db = setup(t);
  const parent = { ...note, id: 'parent' };
  const move = { ...note, parentId: parent.id, updatedAt: 3 };
  const committed = new Map();
  const sync = (...changes) => db.sync({ ...db.info(), changes }, true, true, true, 'phone', committed);
  assert.throws(() => sync(change(note, move), { ...change(null, parent), id: 'wrong' }), { status: 400 });
  assert.equal(committed.size, 0);
  assert.deepEqual(db.history(note.id), []);
  assert.deepEqual(db.note(note.id), note);
  assert.throws(() => send(db, 'phone', change(note, move), change(note, move)), { status: 400 });
  edit(db, 'desktop', null, { ...parent, parentId: note.id });
  edit(db, 'desktop', note, remote);
  const result = sync(change(note, move));
  assert.equal(result.acks[0].status, 'merged');
  assert.deepEqual(result.notes, [db.note(note.id)]);
  assert.deepEqual(committed.get(note.id).note, db.note(note.id));
  assert.equal(db.note(note.id).markdown, remote.markdown);
  assert.equal(db.note(note.id).parentId, null);
  assert.equal(db.note(parent.id).parentId, note.id);
  assert.ok(db.history(note.id).every(item => !db.version(note.id, item.hash).parentId));
});

test('clients without the new capability still get the original conflict behavior and response shape', t => {
  const db = setup(t);
  edit(db, 'desktop', note, remote);
  const result = edit(db, undefined, note, { ...note, title: 'rename', updatedAt: 3 });
  assert.equal('acks' in result, false);
  assert.equal(result.notes.length, 2);
  assert.deepEqual(db.note(note.id), remote);
});

import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { makeNotebookArchive, readNotebookArchive } from '../shared/notebookArchive.mjs';
import { openNotebooks } from './notebooks.mjs';
import { openStore } from './store.mjs';

test('active notebooks reuse SQLite handles, evict idle ones and retain writes across reopening', t => {
  const directory = mkdtempSync(join(tmpdir(), 'notes-handles-'));
  const legacy = openStore(join(directory, 'notes.sqlite'));
  t.after(() => { legacy.close(); rmSync(directory, { recursive: true, force: true }); });
  const catalog = openNotebooks(directory, legacy);
  let reopened;
  try {
    const owner = catalog.replaceCreationKey();
    const create = () => catalog.create({ name: 'Temporary' }, owner);
    const handle = book => catalog.useStore(book, store => store);
    const first = create();
    const db = handle(first);
    const initial = { id: 'one', title: 'Title', markdown: 'body', icon: null, font: 'sans', parentId: null,
      position: 0, updatedAt: 1, archivedAt: null };
    db.sync({ ...db.info(), changes: [{ id: initial.id, base: null, note: initial }] }, true, true, true);
    assert.equal(handle(first), db);
    for (let i = 0; i < 8; i++) handle(create());
    assert.throws(() => db.info());
    reopened = handle(first);
    assert.notEqual(reopened, db);
    assert.deepEqual(reopened.note(initial.id), initial);
  } finally { catalog.close(); }
  assert.throws(() => reopened.info());
  assert.equal(legacy.info().revision, 0);
});

test('notebooks preserve the legacy store and isolate IDs, keys, notes, and revisions', () => {
  const directory = mkdtempSync(join(tmpdir(), 'notes-notebooks-'));
  const legacy = openStore(join(directory, 'notes.sqlite'));
  const { workspace } = legacy.info();
  const deviceKey = legacy.pair('existing-device');
  const change = title => ({
    id: 'same-note', base: null, note: { id: 'same-note', title, markdown: '', icon: null, font: 'sans', parentId: null,
      position: 0, updatedAt: 1, archivedAt: null, databaseData: '{"values":{"done":true}}' },
  });
  legacy.sync({ workspace, revision: 0, changes: [change('Existing note')] }, true);
  let catalog = openNotebooks(directory, legacy);
  try {
    const mine = catalog.authorize(deviceKey);
    assert.deepEqual({ ...mine }, { id: workspace, name: 'Mój notes' });
    const privateKey = catalog.describe(mine).key;
    assert.deepEqual(catalog.authorize(privateKey), mine);
    assert.equal(catalog.authorize('x'.repeat(43)), undefined);
    const newNotebook = { name: 'Projects' };
    const unissuedKey = 'create_' + 'x'.repeat(43);
    for (const token of [undefined, deviceKey, privateKey, unissuedKey]) {
      assert.equal(catalog.canCreate(token), false);
      assert.throws(() => catalog.create(newNotebook, token), { status: 403 });
    }
    const creatorKey = catalog.replaceCreationKey();
    assert.equal(catalog.canCreate(creatorKey), true);
    assert.equal(catalog.authorize(creatorKey), undefined);
    const shared = catalog.create(newNotebook, creatorKey);
    assert.equal(catalog.canCreate(shared.key), false);
    assert.throws(() => catalog.create(newNotebook, shared.key), { status: 403 });
    const nextCreatorKey = catalog.replaceCreationKey();
    assert.equal(catalog.canCreate(creatorKey), false);
    assert.throws(() => catalog.create(newNotebook, creatorKey), { status: 403 });
    const second = catalog.create(newNotebook, nextCreatorKey);
    assert.equal(shared.name, second.name);
    assert.equal(new Set([workspace, shared.id, second.id]).size, 3);
    assert.equal(new Set([privateKey, shared.key, second.key]).size, 3);

    const auth = catalog.authorize(shared.key);
    const read = notebook => catalog.useStore(notebook, store =>
      store.sync({ workspace: notebook.id, revision: -1, changes: [] }, true));
    assert.throws(() => catalog.useStore(auth, store => store.sync({ workspace, revision: 0, changes: [] }, true)),
      { status: 409 });
    assert.deepEqual(read(auth), { workspace: shared.id, revision: 0, notes: [] });
    catalog.useStore(auth, store => store.sync({ workspace: shared.id, revision: 0, changes: [change('Shared note')] }, true));
    assert.deepEqual(read(mine), { workspace, revision: 1, notes: [change('Existing note').note] });
    assert.deepEqual(read(auth), { workspace: shared.id, revision: 1, notes: [change('Shared note').note] });
    assert.deepEqual(read(catalog.authorize(second.key)), { workspace: second.id, revision: 0, notes: [] });
    assert.equal(catalog.rename(auth, { name: '  Shared Projects  ' }).key, shared.key);
    assert.throws(() => catalog.rename(auth, { name: ' ' }), { status: 400 });
    catalog.close();
    catalog = openNotebooks(directory, legacy);
    assert.equal(catalog.canCreate(nextCreatorKey), true);
    assert.equal(catalog.canCreate(creatorKey), false);
    assert.equal(catalog.describe(catalog.authorize(shared.key)).name, 'Shared Projects');
    assert.deepEqual(read(catalog.authorize(shared.key)).notes, [change('Shared note').note]);
    assert.equal(catalog.describe(catalog.authorize(deviceKey)).key, privateKey);
  } finally {
    catalog.close();
    legacy.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('owner rotation and revocation keep other enrolled devices connected', t => {
  const directory = mkdtempSync(join(tmpdir(), 'notes-access-'));
  const legacy = openStore(join(directory, 'notes.sqlite'));
  const { workspace } = legacy.info();
  const oldDevice = legacy.pair('Old phone');
  let catalog = openNotebooks(directory, legacy);
  t.after(() => { catalog.close(); legacy.close(); rmSync(directory, { recursive: true, force: true }); });
  const owner = catalog.replaceCreationKey();
  const initial = catalog.info(oldDevice).key;
  const desktop = randomBytes(32).toString('base64url');
  const phone = randomBytes(32).toString('base64url');
  const first = catalog.enroll(initial, { key: desktop, name: 'Desktop', workspace });
  assert.deepEqual(catalog.enroll(initial, { key: desktop, name: 'Desktop', workspace }), first);
  const second = catalog.enroll(oldDevice, { key: phone, name: 'Phone', workspace });
  assert.notEqual(first.deviceId, second.deviceId);
  assert.equal(catalog.info(desktop).key, desktop);
  assert.equal(catalog.rename(catalog.authorize(desktop), { name: 'Home' }, desktop).key, desktop);
  assert.throws(() => catalog.manage(workspace, initial), { status: 403 });
  assert.throws(() => catalog.manage(workspace, desktop, { action: 'rotate' }), { status: 403 });
  assert.throws(() => catalog.enroll(initial, { key: desktop, name: 'Desktop', workspace: randomUUID() }), { status: 409 });
  const another = catalog.create({name:'Other'}, owner);
  assert.throws(() => catalog.enroll(another.key, { key: desktop, name: 'Desktop', workspace: another.id }), { status: 409 });
  assert.equal(catalog.manage(another.id, owner, { action: 'revoke', deviceId: second.deviceId }).key, another.key);

  const rotated = catalog.manage(workspace, owner, { action: 'rotate' });
  assert.deepEqual(new Set(rotated.devices.map(d => d.id)), new Set([first.deviceId, second.deviceId]));
  assert.ok(rotated.devices.every(d => !('key' in d) && !('key_hash' in d)));
  assert.equal(catalog.authorize(initial), undefined);
  assert.equal(catalog.authorize(oldDevice), undefined);
  assert.equal(catalog.info(phone).deviceId, second.deviceId);
  const revoked = catalog.manage(workspace, owner, { action: 'revoke', deviceId: second.deviceId });
  assert.equal(catalog.authorize(phone), undefined);
  assert.equal(catalog.authorize(rotated.key), undefined);
  assert.throws(() => catalog.enroll(rotated.key, { key: phone, name: 'Phone', workspace }), { status: 401 });
  assert.equal(catalog.manage(workspace, owner, { action: 'revoke', deviceId: second.deviceId }).key, revoked.key);
  catalog.close();
  catalog = openNotebooks(directory, legacy);
  assert.equal(catalog.info(desktop).deviceId, first.deviceId);
  assert.equal(catalog.authorize(phone), undefined);
  assert.equal(catalog.authorize(another.key).id, another.id);
  assert.equal(catalog.manage(workspace, owner).key, revoked.key);
});

test('archive import validates before publishing and retries into the same notebook', t => {
  const directory = mkdtempSync(join(tmpdir(), 'notes-import-'));
  const legacy = openStore(join(directory, 'notes.sqlite'));
  const catalog = openNotebooks(directory, legacy);
  t.after(() => { catalog.close(); legacy.close(); rmSync(directory, { recursive: true, force: true }); });
  const owner = catalog.replaceCreationKey();
  const root = { id: 'parent', title: 'Folder', markdown: '[Child](notes://note/child)', icon: 'emoji:🌿',
    font: 'sans', parentId: null, position: 0, updatedAt: 123, archivedAt: null };
  const child = { ...root, id: 'child', title: 'Child', parentId: root.id, position: 1, archivedAt: 128,
    markdown: '![Example](data:image/webp;base64,AAAA)', databaseData: '{"values":{"done":true}}',
    coverData: '{"kind":"upload","x":50,"y":50,"image":"data:image/webp;base64,AAAA"}' };
  const archive = makeNotebookArchive('Imported', [root, child]);
  assert.deepEqual(readNotebookArchive({ ...archive, key: 'secret', notes: [{ ...root, connection: 'private' }, child] }), archive);
  assert.throws(() => catalog.importArchive({ archive, requestId: randomUUID() }, catalog.info(catalog.pairLegacy('Not owner')).key),
    { status: 403 });
  const requestId = randomUUID();
  assert.throws(() => catalog.importArchive({ archive: { ...archive, notes: [root, root] }, requestId }, owner), { status: 400 });
  assert.throws(() => catalog.importArchive({ archive: { ...archive, notes: [{ ...root, parentId: child.id }, child] }, requestId }, owner),
    { status: 400 });
  assert.throws(() => catalog.importArchive({ archive: { ...archive, notes: [{ ...root, databaseData: '{"config":{"views":[null]}}' }] },
    requestId }, owner), { status: 400 });
  const restored = catalog.importArchive({ archive, requestId }, owner);
  assert.deepEqual(catalog.importArchive({ archive, requestId }, owner), restored);
  assert.throws(() => catalog.importArchive({ archive: { ...archive, name: 'Another' }, requestId }, owner), { status: 409 });
  const copy = catalog.importArchive({ archive, requestId: randomUUID() }, owner);
  assert.notEqual(copy.id, restored.id);
  for (const notebook of [restored, copy]) {
    const snapshot = catalog.useStore(notebook, store => store.sync({ workspace: notebook.id, revision: -1, changes: [] }, true, true));
    assert.deepEqual(snapshot.notes, [root, child]);
  }
  assert.equal(legacy.info().revision, 0);
});

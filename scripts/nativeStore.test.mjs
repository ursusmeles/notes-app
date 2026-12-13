import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'vite';
import { Capacitor } from '@capacitor/core';
import { SQLiteConnection } from '@capacitor-community/sqlite';

// Run the app's native storage path against real SQLite, replacing just the device bridge.
test('SQLite adapter merges independent edits and saves each share exactly once', async context => {
  const db = new DatabaseSync(':memory:');
  const vite = await createServer({ server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, logLevel: 'error' });
  const reads = [];
  const connection = {
    open() {},
    execute(sql) { db.exec(sql); },
    query(sql, params = []) { reads.push(sql); return { values: db.prepare(sql).all(...params) }; },
    run(sql, params) { db.prepare(sql).run(...params); },
    executeSet(writes) {
      db.exec('BEGIN');
      try {
        for (const {statement,values} of writes) this.run(statement, values);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  context.mock.method(Capacitor,'isNativePlatform',()=>true);
  context.mock.method(SQLiteConnection.prototype,'isConnection',async()=>({result:false}));
  context.mock.method(SQLiteConnection.prototype,'createConnection',async()=>connection);
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'pl' } });
  globalThis.window = new EventTarget();
  try {
    const api = await vite.ssrLoadModule('/src/notes.ts');
    const capture = { id:'item', text:'Treść' };
    await api.saveQuickCapture('default', capture);
    const link = {id:'link',text:'https://example.org/'};
    await api.saveQuickCapture('default', link);
    // Drop JS state before replaying the receipts, as after process death.
    const notesModule = await vite.moduleGraph.getModuleByUrl('/src/notes.ts', true);
    vite.moduleGraph.invalidateModule(notesModule);
    const restarted = await vite.ssrLoadModule('/src/notes.ts');
    await restarted.saveQuickCapture('default', capture);
    reads.length = 0;
    await restarted.saveQuickCapture('default', link);
    assert.deepEqual(reads, ['SELECT id FROM capture_receipts WHERE id = ?']);
    const entries = await restarted.listNotes('default');
    assert.equal(entries.length,2);
    const original = entries.find(note=>note.id==='item');
    const parent = entries.find(note=>note.id===original.parentId);
    assert.equal(parent.markdown.split('notes:rich-link').length,2);
    const [header] = await api.listNotes('default',['item'],true);
    assert.equal(header.markdown,'');
    assert.equal((await api.hydrate('default',[header]))[0].markdown,original.markdown);
    await api.writeNote('default',original,{...original,title:'A'});
    const {saved} = await api.writeNote('default',original,{...original,markdown:'B'});
    assert.equal(saved.title,'A');
    assert.equal(saved.markdown,'B');
    const conflict = await api.writeNote('default',original,{...original,title:'C'});
    assert.equal(conflict.saved.title,'C');
    assert.equal(conflict.copy.markdown,'B');
    assert.equal((await api.pendingIds('default')).length,3);
    const copy = await api.placeNestedNote('default', parent.id, undefined, [conflict.copy], false);
    const [persisted] = await api.listNotes('default',[copy.id]);
    assert.equal(persisted.parentId, parent.id);
    assert.equal(persisted.markdown,'B');
    db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<10000)
      INSERT INTO notes (id,title,markdown,position,updated_at)
      SELECT 'other-' || i, 'Notatka ' || i, 'Tekst', i, 1 FROM n`);
    reads.length = 0;
    const first = db.prepare('SELECT min(position) AS pos FROM notes WHERE parent_id=?').get(parent.id);
    const result = await api.saveQuickCapture('default', { id:'item-2', text:'Druga' });
    assert.deepEqual(result.entries.map(n=>n.id),['item-2']);
    assert.equal(result.entries[0].parentId,parent.id);
    assert.equal(result.entries[0].position, Math.min(0, first.pos)-1);
    assert.ok(!reads.some(sql=>/SELECT markdown|cover_data|FROM notes$/i.test(sql)));
    assert.ok(reads.length<=4);
    reads.length = 0;
    const shared = await api.saveQuickCapture('default',{id:'link-2',text:'www.example.net'});
    assert.deepEqual(shared.entries.map(n=>n.id),[parent.id]);
    assert.equal(reads.filter(sql=>/SELECT markdown/.test(sql)).length,1);
  } finally {
    delete globalThis.window;
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
    await vite.close();
    db.close();
  }
});

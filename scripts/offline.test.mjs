import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';

const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

function shell() {
  const handlers = {};
  const old = new Map([['/', 'working'], ['/assets/main-hash.js', 'script']]);
  const next = new Map();
  const state = { fail: false, network: 0 };
  const caches = {
    keys: async () => ['notes-app-old','notes-app-new'],
    open: async key => {
      const storage = key === 'notes-app-old' ? old : next;
      return {
        match: async path => storage.get(path),
        put: async (path, value) => storage.set(path,value),
        addAll: async requests => {
          assert.deepEqual(Array.from(requests, r => r.path), ['/']);
          if (state.fail) throw new Error('incomplete');
          next.set('/','ready');
        },
      };
    },
    delete: async () => old.clear(),
  };
  const self = { location: { origin: 'https://local.test' }, addEventListener(name, fn) { handlers[name] = fn; },
    clients: { claim() {} } };
  runInNewContext(source('service-worker.js'), {
    self, caches, URL, Request: class { constructor(path) { this.path = path; } },
    cacheName:'notes-app-new', appFiles:['/', '/assets/main-hash.js'],
    fetch: () => { state.network++; return new Promise(() => {}); },
  });
  const run = name => new Promise(resolve => handlers[name]({ waitUntil: resolve }));
  const read = path => {
    let result;
    handlers.fetch({request:{method:'GET',mode:'navigate',url:self.location.origin+path},respondWith:promise=>{result=promise;}});
    return result;
  };
  return { state, old, next, run, read };
}

test('cache hit returns immediately with stalled network, bypassing APIs and shares', {timeout: 1000}, async () => {
  const app = shell();
  await app.run('install');
  assert.equal(await app.read('/'), 'ready');
  assert.equal(app.read('/api/sync'),undefined);
  assert.equal(app.read('/s/key'),undefined);
  assert.equal(app.state.network,0);
  assert.equal(app.next.get('/assets/main-hash.js'),'script');
  await app.run('activate');
  assert.equal(app.old.size,0);
});

test('a failed install keeps the previous version intact', async () => {
  const app = shell();
  app.state.fail=true;
  await assert.rejects(app.run('install'),/incomplete/);
  assert.equal(app.old.get('/'),'working');
  assert.equal(app.next.has('/'),false);
});

test('native schema tracks inserts, repeated updates and tombstones atomically', () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const [,sql] of source('notes.ts').matchAll(/await connection\.execute\(`([^`]+)`\);/g)) db.exec(sql);
    db.exec("INSERT INTO notes(id,title,markdown,updated_at) VALUES ('n','Test','body',1)");
    const pending = () => db.prepare('SELECT id FROM pending_notes').all().map(row=>row.id);
    assert.deepEqual(pending(),['n']);
    db.exec("DELETE FROM pending_notes; UPDATE notes SET title='A'; UPDATE notes SET title='B'");
    assert.deepEqual(pending(),['n']);
    db.exec("DELETE FROM pending_notes; BEGIN; DELETE FROM notes; ROLLBACK;");
    assert.deepEqual(pending(),[]);
    db.exec("DELETE FROM notes");
    assert.deepEqual(pending(),['n']);
  } finally { db.close(); }
});

test('all CSS tokens resolve or provide a fallback', () => {
  const files = readdirSync(new URL('../src/',import.meta.url)).filter(s => /\.(css|tsx?)$/.test(s));
  const css = files.filter(s=>s.endsWith('.css')).map(source).join('\n');
  const code = files.map(source).join('\n');
  const missing = new Set();
  for (const [,name] of css.matchAll(/var\((--[\w-]+)\)/g)) {
    if (name.startsWith('--ease-') || code.includes(name+':') || code.includes("'"+name+"'") || code.includes('"'+name+'"')) continue;
    missing.add(name);
  }
  assert.deepEqual([...missing],[]);
});

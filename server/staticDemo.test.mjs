import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

test('a demo hostname on the same listener only serves its own static files', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'notes-demo-'));
  for (const dir of ['dist', 'dist-demo']) {
    await mkdir(join(cwd, dir));
    await writeFile(join(cwd, dir, 'index.html'), dir);
  }
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const child = spawn(process.execPath, [resolve('server/notes.mjs')], {
    cwd, env: { ...process.env, NOTES_DATA: join(cwd, 'data'), PORT: String(port), NOTES_BIND: '127.0.0.1', NOTES_DEMO_HOST: 'demo.example.org' },
  });
  t.after(async () => {
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    await rm(cwd, { force: true, recursive: true });
  });
  const read = (path, host = 'demo.example.org') => new Promise((resolve, reject) => {
    get({ hostname: '127.0.0.1', port, path, headers: { Host: host } }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => resolve([res.statusCode, body]));
    }).on('error', reject);
  });
  for (let i = 0; i < 50; i++) {
    if (await read('/health', 'notes.example.org').then(([code]) => code === 200, () => false)) break;
    await delay(50);
  }
  assert.deepEqual(await read('/', 'notes.example.org'), [200, 'dist']);
  assert.deepEqual(await read('/', 'DEMO.example.org:443'), [200, 'dist-demo']);
  for (const path of ['/health', '/api/sync', '/api/notebooks', '/api/android-update', '/api/notes/site/website',
    '/api/websites/0123456789abcdef0123456789abcdef', '/s/1234567890123456', '/assets/../index.html']) {
    assert.deepEqual(await read(path), [404, '']);
  }
});

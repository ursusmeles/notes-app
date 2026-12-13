import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { makeNotebookArchive } from '../shared/notebookArchive.mjs';

test('attachments stay in their notebook and are restored by notebook import', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'notes-files-'));
  const portProbe = createServer().listen(0, '127.0.0.1');
  await once(portProbe, 'listening');
  const { port } = portProbe.address();
  await new Promise(resolve => portProbe.close(resolve));
  const env = { ...process.env, NOTES_DATA: directory, NOTES_BIND: '127.0.0.1', PORT: String(port) };
  const owner = execFileSync(process.execPath, ['server/notes.mjs', 'notebook-creation-key'],
    { env, encoding: 'utf8' }).trim();
  const server = spawn(process.execPath, ['server/notes.mjs'], { env, stdio: 'ignore' });
  t.after(async () => {
    if (server.exitCode === null) { server.kill(); await once(server, 'exit'); }
    await rm(directory, { recursive: true, force: true });
  });
  const request = (path, method, token, body) => fetch('http://127.0.0.1:' + port + path, {
    method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} :
      { 'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' }) },
    body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(6000),
  });
  for (let attempt = 0; ; attempt++) {
    if (await request('/health', 'GET').then(response => response.ok, () => false)) break;
    if (attempt === 40) throw new Error('Test server did not start');
    await delay(50);
  }
  const first = await (await request('/api/notebooks', 'POST', owner, { name: 'Files test' })).json();
  const other = await (await request('/api/notebooks', 'POST', owner, { name: 'Other notebook' })).json();
  const bytes = Buffer.from('name,number\nDesign,5\n');
  const id = createHash('sha256').update(bytes).digest('hex');
  const path = '/api/attachments/' + id;
  assert.equal((await request(path, 'GET')).status, 401);
  assert.equal((await request(path, 'PUT', first.key, Buffer.from('different contents'))).status, 400);
  assert.equal((await request(path, 'PUT', first.key, bytes)).status, 204);
  assert.equal((await request(path, 'PUT', first.key, bytes)).status, 204);
  assert.equal((await request(path, 'GET', other.key)).status, 404);
  const download = await request(path, 'GET', first.key);
  assert.equal(download.headers.get('content-disposition'), 'attachment');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);

  const file = { id, name: 'fixture.csv', size: bytes.length, type: 'text/csv' };
  const template = { id: 'template', title: 'Template', markdown: '', icon: null, font: 'sans', parentId: null,
    position: 0, updatedAt: 1, archivedAt: null, databaseData: JSON.stringify({ files: [file], template: true }) };
  const archive = makeNotebookArchive('Imported files', [template], [{ id, data: bytes.toString('base64') }]);
  const imported = await request('/api/notebooks/import', 'POST', owner, { archive, requestId: randomUUID() });
  assert.equal(imported.status, 201);
  const restored = await imported.json();
  const restoredDownload = await request(path, 'GET', restored.key);
  assert.deepEqual(Buffer.from(await restoredDownload.arrayBuffer()), bytes);
});

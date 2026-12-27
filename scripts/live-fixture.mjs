import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import cluster from 'node:cluster';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(new URL('../server/notes.mjs', import.meta.url));

export async function withLiveServer(run) {
  const directory = await mkdtemp(join(tmpdir(), 'notes-live-'));
  const env = { NOTES_DATA: directory, NOTES_BIND: '127.0.0.1', PORT: '0', NOTES_DEMO_HOST: 'demo.example' };
  let server;
  try {
    const owner = execFileSync(process.execPath, [script, 'notebook-creation-key'], { env, encoding: 'utf8' }).trim();
    // The host chooses an unused port. Wait for the worker's actual listening
    // event so there is no race with startup or another test process.
    cluster.setupPrimary({ exec: script, args: [] });
    server = cluster.fork(env);
    const [{ port }] = await once(server, 'listening', { signal: AbortSignal.timeout(10000) });
    const origin = 'http://127.0.0.1:' + port;
    async function request(token, path, body, status = 200, method = body ? 'POST' : 'GET') {
      const result = await fetch(origin + path, { method, signal: AbortSignal.timeout(10000), body: JSON.stringify(body),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
      assert.equal(result.status, status, method + ' ' + path + ' returned ' + result.status);
      if (result.ok && result.status !== 204) return result.json();
    }
    async function enroll(book, name) {
      const device = await request(book.key, '/api/notebooks/device', {
        name, workspace: book.id, key: randomBytes(32).toString('base64url'),
      });
      return { ...device, name, clientId: randomUUID() };
    }
    await run({ origin, owner, request, enroll });
  } finally {
    if (server && !server.isDead()) {
      const done = once(server, 'exit');
      server.kill();
      await done;
    }
    await rm(directory, { recursive: true, force: true });
  }
}

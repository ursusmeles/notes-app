import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { on, once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import { attachLive } from './live.mjs';

test('cursor movements reach other editors without sending the writer stale cursor positions', async t => {
  const server = createServer();
  const workspace = 'test';
  const notify = attachLive(server, { authorize: () => ({ id: workspace }) });
  const signal = AbortSignal.timeout(5000);
  const sockets = [];
  t.after(() => {
    for (const ws of sockets) ws.terminate();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening', { signal });
  const host = '127.0.0.1:' + server.address().port;
  async function connect(name) {
    const ws = new WebSocket('ws://' + host + '/api/live', { origin: 'http://' + host });
    sockets.push(ws);
    await once(ws, 'open', { signal });
    const events = on(ws, 'message', { signal, close: ['close'] });
    const next = async () => JSON.parse((await events.next()).value[0]);
    ws.send(JSON.stringify({ type: 'join', workspace, name, token: randomBytes(32).toString('base64url') }));
    assert.deepEqual(await next(), { type: 'ready' });
    return { next, select: (note, head) => ws.send(JSON.stringify({ type: 'presence', note, head, anchor: head })) };
  }
  const a = await connect('A'), b = await connect('B');
  a.select('page', 1);
  assert.deepEqual((await a.next()).peers, []);
  b.select('page', 2);
  assert.equal((await a.next()).peers[0].head, 2);
  assert.equal((await b.next()).peers[0].head, 1);
  a.select('page', 3);
  assert.equal((await b.next()).peers[0].head, 3);
  // A subsequent notification acts as an ordered barrier on each socket.
  notify(workspace, 1);
  for (const peer of [a, b]) assert.deepEqual(await peer.next(), { type: 'changed', revision: 1 });
  a.select('other', 3);
  for (const peer of [a, b]) assert.deepEqual((await peer.next()).peers, []);
});

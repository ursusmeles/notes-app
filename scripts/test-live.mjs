// Exercise the real HTTP and WebSocket entry point without using an existing
// notebook, port or key. Run with node scripts/test-live.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once, on } from 'node:events';
import { WebSocket } from 'ws';
import { withLiveServer } from './live-fixture.mjs';

const signal = AbortSignal.timeout(20000);
const fingerprint = note => createHash('sha256').update(JSON.stringify(note)).digest('hex');
const sockets = [];
try {
  await withLiveServer(async ({ origin, owner, request, enroll }) => {
    const live = origin.replace('http:', 'ws:') + '/api/live';
    async function connect(device, from = origin, valid = true) {
      const ws = new WebSocket(live, { origin: from });
      sockets.push(ws);
      await once(ws, 'open', { signal });
      const messages = on(ws, 'message', { signal, close: ['close'] });
      const closed = once(ws, 'close', { signal });
      const next = async () => {
        const { value } = await messages.next();
        assert.ok(value, 'Connection closed before the next event');
        return JSON.parse(value[0]);
      };
      ws.send(JSON.stringify({ type: 'join', workspace: device.id, token: device.key, name: device.name }));
      if (!valid) return assert.equal((await closed)[0], 4003);
      assert.deepEqual(await next(), { type: 'ready' });
      return { next, closed, close: () => ws.close(), presence(note, anchor = 2, head = 5) {
        ws.send(JSON.stringify({ type: 'presence', note, anchor, head }));
      } };
    }
    const book = await request(owner, '/api/notebooks', { name: 'Shared' }, 201);
    const isolated = await request(owner, '/api/notebooks', { name: 'Other' }, 201);
    const desktop = await enroll(book, 'Desktop');
    const phone = await enroll(book, 'Phone');
    const other = await enroll(isolated, 'Tablet');
    const path = '/api/sync-v4';
    assert.equal((await request(desktop.key, path)).collaborationProtocol, 1);
    for (const options of [{ origin: 'https://other.example' },
      { origin: 'https://demo.example', headers: { Host: 'demo.example' } }]) {
      const ws = new WebSocket(live, options);
      sockets.push(ws);
      await assert.rejects(once(ws, 'open', { signal }), error => error.name !== 'AbortError');
    }
    await connect({ ...other, id: book.id }, origin, false);
    const a = await connect(desktop);
    let b = await connect(phone, 'https://localhost');
    const c = await connect(other);
    const id = 'list';
    const alone = { type: 'peers', note: id, peers: [] };
    a.presence(id);
    c.presence(id);
    assert.deepEqual(await a.next(), alone);
    assert.deepEqual(await c.next(), alone);
    b.presence('different');
    assert.deepEqual(await b.next(), { ...alone, note: 'different' });
    b.presence(id);
    for (const [peer, name] of [[a, phone.name], [b, desktop.name]]) {
      const roster = await peer.next();
      const peerId = roster.peers[0].id;
      assert.match(peerId, /^[a-f0-9-]{36}$/);
      assert.deepEqual(roster, { ...alone, peers: [{ id: peerId, name, anchor: 2, head: 5 }] });
    }
    console.log('PASS origins, workspace authentication and note-scoped cursor presence');

    const changed = async (socket, revision) => assert.deepEqual(await socket.next(), { type: 'changed', revision });
    const write = (device, revision, base, note) => request(device.key, path, {
      workspace: device.id, revision, clientId: device.clientId, changes: [{ id, base, note }],
    });
    const initial = { id, title: 'Shopping', markdown: 'Draft\n\n- [ ] Tea\n- [ ] Milk',
      icon: null, font: 'sans', parentId: null, position: 0, updatedAt: 1, archivedAt: null };
    const start = await write(desktop, 0, null, initial);
    const base = start.acks[0].hash;
    assert.equal(base, fingerprint(initial));
    await changed(a, 1);
    await changed(b, 1);
    const results = await Promise.all([desktop, phone].map((device, i) => write(device, 1, base, {
      ...initial, updatedAt: 2 + i, markdown: initial.markdown.replace('Draft', i ? 'Draft B' : 'Draft A'),
    })));
    const [first, second] = results.sort((x, y) => x.revision - y.revision);
    assert.deepEqual([first.acks[0].status, second.acks[0].status], ['saved', 'merged']);
    assert.equal(second.notes.length, 1);
    const merged = second.notes[0];
    assert.match(merged.markdown, /^Draft (A B|B A)\n\n- \[ \] Tea\n- \[ \] Milk$/);
    for (const peer of [a, b]) {
      await changed(peer, 2);
      await changed(peer, 3);
    }
    const history = '/api/notes/' + id + '/history';
    const snapshot = history + '/' + base;
    const { versions } = await request(desktop.key, history);
    assert.equal(versions.length, 2);
    assert.equal(versions[1].hash, base);
    assert.deepEqual((await request(phone.key, snapshot)).note, initial);
    assert.deepEqual((await request(other.key, history)).versions, []);
    await request(other.key, snapshot, undefined, 404);
    console.log('PASS simultaneous insertions, ordered revision notifications and isolated history');

    b.close();
    await b.closed;
    assert.deepEqual(await a.next(), alone);
    const hash = fingerprint(merged);
    const check = (device, item) => write(device, 3, hash, { ...merged, updatedAt: merged.updatedAt + 1,
      markdown: merged.markdown.replace('[ ] ' + item, '[x] ' + item) });
    await check(desktop, 'Tea');
    await changed(a, 4);
    b = await connect(phone, 'https://localhost');
    const recovered = await check(phone, 'Milk');
    assert.equal(recovered.acks[0].status, 'merged');
    assert.equal(recovered.notes.length, 1);
    assert.ok(recovered.notes[0].markdown.endsWith('- [x] Tea\n- [x] Milk'));
    await changed(a, 5);
    await changed(b, 5);
    assert.deepEqual(await check(phone, 'Milk'), recovered);
    console.log('PASS disconnect, offline checklist changes, reconnect and idempotent retry');

    await request(owner, '/api/notebooks/' + book.id + '/access',
      { action: 'revoke', deviceId: phone.deviceId }, 200, 'PATCH');
    await request(phone.key, history, undefined, 401);
    await request(phone.key, path, undefined, 401);
    await connect(phone, origin, false);
    await connect(book, origin, false);
    await write(desktop, 5, fingerprint(recovered.notes[0]), null);
    await changed(a, 6);
    assert.equal((await b.closed)[0], 4003);
    assert.deepEqual((await request(desktop.key, history)).versions, []);
    await request(desktop.key, snapshot, undefined, 404);
    // A roster response acts as a barrier. Any events sent to the wrong
    // notebook would have been queued before this one.
    c.presence(id);
    assert.deepEqual(await c.next(), alone);
    console.log('PASS revocation, history deletion and isolation between notebooks');
  });
} finally {
  for (const ws of sockets) ws.terminate();
}

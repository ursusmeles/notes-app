import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

// Content and its acknowledgement always travel through the transactional
// delta API. A missed notification costs one poll, never a lost edit.
export function attachLive(server, notebooks, demoHost) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
  const peers = new Map();
  function authorized(ws, peer) {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (notebooks.authorize(peer.token)?.id === peer.workspace) return true;
    ws.close(4003);
    return false;
  }
  function send(ws, data) {
    if (ws.bufferedAmount > 65536) return ws.terminate();
    ws.send(JSON.stringify(data));
  }
  function roster(workspace, note, sender, moving = false) {
    if (!note) return;
    const room = [];
    for (const [ws, peer] of peers) {
      if (peer.workspace !== workspace || peer.note !== note) continue;
      if (ws !== sender && !authorized(ws, peer)) continue; // sender already checked
      const { id, name, anchor, head } = peer;
      room.push([ws, { id, name, anchor, head }]);
    }
    for (const [ws] of room) {
      // The writer's own cursor is absent from their roster. Echoing the
      // same remote positions can reset decorations mapped by local typing.
      if (moving && ws === sender) continue;
      const others = [];
      for (const [socket, peer] of room) {
        if (socket !== ws) others.push(peer);
        if (others.length === 20) break;
      }
      send(ws, { type: 'peers', note, peers: others });
    }
  }
  server.on('upgrade', (req, socket, head) => {
    const host = req.headers.host?.toLowerCase();
    const origin = req.headers.origin;
    if (req.url !== '/api/live' || !host || host.split(':')[0] === demoHost ||
      (origin !== 'https://localhost' && origin !== 'https://' + host &&
        !(origin === 'http://' + host && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)))) {
      return socket.destroy();
    }
    sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws));
  });
  sockets.on('connection', ws => {
    const timeout = setTimeout(() => ws.terminate(), 5000);
    let since = 0, count = 0;
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => { ws.alive = true; });
    ws.on('close', () => {
      clearTimeout(timeout);
      const old = peers.get(ws);
      peers.delete(ws);
      if (old) roster(old.workspace, old.note);
    });
    ws.on('message', (raw, binary) => {
      if (Date.now() - since > 1000) { count = 0; since = Date.now(); }
      if (binary || ++count > 40) return ws.close(1008);
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return ws.close(1007); }
      const peer = peers.get(ws);
      if (!peer) {
        if (message?.type !== 'join' || typeof message.token !== 'string' || !/^[\w-]{43}$/.test(message.token) ||
            typeof message.workspace !== 'string' || notebooks.authorize(message.token)?.id !== message.workspace) return ws.close(4003);
        clearTimeout(timeout);
        peers.set(ws, { workspace: message.workspace,
          clientId: typeof message.clientId === 'string' ? message.clientId : undefined, token: message.token, id: randomUUID(),
          name: typeof message.name === 'string' ? message.name.trim().slice(0, 32) : '' });
        return send(ws, { type: 'ready' });
      }
      if (!authorized(ws, peer) || message?.type !== 'presence') return;
      const { note: previous, anchor, head } = peer;
      peer.note = typeof message.note === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(message.note) ? message.note : null;
      const pos = n => Number.isSafeInteger(n) && n >= 0 && n < 16000000 ? n : null;
      peer.anchor = pos(message.anchor);
      peer.head = pos(message.head);
      if (previous !== peer.note) roster(peer.workspace, previous);
      const moving = previous === peer.note && (anchor !== peer.anchor || head !== peer.head);
      roster(peer.workspace, peer.note, ws, moving);
    });
  });
  const interval = setInterval(() => {
    for (const [ws, peer] of peers) {
      if (ws.alive === false) { ws.terminate(); continue; }
      if (!authorized(ws, peer)) continue;
      ws.alive = false;
      ws.ping();
    }
  }, 20000);
  interval.unref();
  server.on('close', () => clearInterval(interval));
  return (workspace, revision, token, clientId) => {
    for (const [ws, peer] of peers) {
      if (clientId && peer.clientId === clientId && peer.token === token) continue;
      if (peer.workspace === workspace && authorized(ws, peer)) send(ws, { type: 'changed', revision });
    }
  };
}

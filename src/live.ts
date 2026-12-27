import { useSyncExternalStore } from 'react';
import type { Connection } from './notebooks';

export type Peer = { id: string; name: string; anchor: number | null; head: number | null };
type Presence = { note: string | null; anchor?: number; head?: number };
const event = 'notes-live-settings';
const settings = (id: string) => 'notes-live:' + id;
function subscribeSettings(change: () => void) {
  window.addEventListener(event, change);
  window.addEventListener('storage', change);
  return () => { window.removeEventListener(event, change); window.removeEventListener('storage', change); };
}
export function useLiveName(id: string) {
  // null means disabled. An empty string deliberately leaves out the display name.
  return useSyncExternalStore(subscribeSettings, () => localStorage.getItem(settings(id)));
}
export function setLiveName(id: string, value: string | null) {
  if (value === null) localStorage.removeItem(settings(id));
  else localStorage.setItem(settings(id), value.slice(0, 32));
  window.dispatchEvent(new Event(event));
}
export function deviceId(id: string) {
  const key = 'notes-writer:' + id;
  let value = localStorage.getItem(key);
  if (!value) localStorage.setItem(key, value = crypto.randomUUID());
  return value;
}

function validPeer(peer: Peer) {
  const pos = (value: number | null) => value === null || (Number.isSafeInteger(value) && value >= 0);
  return peer && typeof peer.id === 'string' && /^[a-f0-9-]{36}$/.test(peer.id) &&
    typeof peer.name === 'string' && peer.name.length <= 32 && pos(peer.anchor) && pos(peer.head);
}

const empty: Peer[] = [];
const listeners = new Set<() => void>();
let others = empty;
function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}
export const usePeers = () => useSyncExternalStore(subscribe, () => others);
function publish(peers: Peer[]) {
  if (!others.length && !peers.length) return;
  others = peers;
  listeners.forEach(callback => callback());
}
let active: Presence = { note: null };
let transmit: (() => void) | undefined;
export function showNote(note: string | null) {
  active = { note };
  publish(empty);
  transmit?.();
}
export function showSelection(note: string, anchor?: number, head?: number) {
  if (active.note !== note || (active.anchor === anchor && active.head === head)) return;
  active = { note, anchor, head };
  transmit?.();
}

export function connectLive(id: string, config: Connection, name: string, changed: () => void) {
  let socket: WebSocket | undefined;
  let timer = 0, sendTimer = 0, backoff = 600;
  let ready = false;
  function presence() {
    if (!ready || sendTimer) return;
    sendTimer = window.setTimeout(() => {
      sendTimer = 0;
      if (ready && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'presence', ...active }));
    }, 65);
  }
  transmit = presence;
  function stop() {
    clearTimeout(timer);
    clearTimeout(sendTimer);
    sendTimer = 0;
    ready = false;
    const previous = socket;
    socket = undefined;
    previous?.close();
    publish(empty);
  }
  function connect() {
    stop();
    if (document.hidden || !navigator.onLine) return;
    const url = new URL(config.server + '/api/live');
    if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) return;
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const current = new WebSocket(url);
    socket = current;
    current.onopen = () => {
      if (socket === current) current.send(JSON.stringify({ type: 'join', clientId: deviceId(id), token: config.token, workspace: config.workspace, name }));
    };
    current.onmessage = event => {
      if (socket !== current) return;
      if (typeof event.data !== 'string' || event.data.length > 16384) return current.close();
      let data;
      try { data = JSON.parse(event.data); } catch { return current.close(); }
      if (!data) return;
      if (data.type === 'ready') { ready = true; backoff = 600; presence(); changed(); }
      if (data.type === 'changed') changed();
      if (data.type === 'peers' && data.note === active.note && Array.isArray(data.peers))
        publish(data.peers.slice(0, 20).filter(validPeer));
    };
    current.onclose = event => {
      if (current !== socket) return;
      stop();
      if (event.code !== 4003) {
        timer = window.setTimeout(connect, backoff + Math.random() * 200);
        backoff = Math.min(30000, 2 * backoff);
      }
    };
  }
  document.addEventListener('visibilitychange', connect);
  window.addEventListener('online', connect);
  window.addEventListener('offline', stop);
  connect();
  return () => {
    transmit = undefined;
    document.removeEventListener('visibilitychange', connect);
    window.removeEventListener('online', connect);
    window.removeEventListener('offline', stop);
    stop();
  };
}

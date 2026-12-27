import { mergeNotes } from '../shared/mergeNotes.mjs';
import { deviceId } from './live';
import { t } from './language';
import { uploadAttachments } from './attachments';
import { type Note } from './noteModel';
import { applySync, pendingIds, listNotes, libraryHeaders, notebookStorageKey, readCheckpoint, withNotesLock } from './notes';
import { readRegistry, type Connection } from './notebooks';

type SyncPayload = { clientId?: string; workspace: string; revision: number; changes: { id: string; base: string | null; note: Note | null }[] };
const protocols = new Map<string, { databases: boolean; covers: boolean; delta: boolean; collaboration: boolean; checkedAt: number }>();

async function requestEndpoint(server: string, path: string, token: string, body?: SyncPayload) {
  const response = await fetch(server + path, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    signal: AbortSignal.timeout(25000), body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) throw new Error(t("Klucz notesu jest nieprawidłowy lub został cofnięty."));
  if (response.status === 409) throw new Error(t("Serwer wskazuje inny zbiór notatek."));
  if (response.status === 413) throw new Error(t("Zmiany przekraczają limit rozmiaru synchronizacji."));
  if (!response.ok) throw new Error(t("Serwer synchronizacji jest niedostępny."));
  return response;
}

async function request(server: string, token: string, body: SyncPayload) {
  let protocol = protocols.get(server);
  if (!protocol || Date.now() - protocol.checkedAt > 300000) {
    const response = await requestEndpoint(server, '/api/sync', token);
    const { databaseProtocol, coverProtocol, deltaProtocol, collaborationProtocol } = await response.json();
    protocol = { databases: databaseProtocol === 2, covers: coverProtocol === 1, delta: deltaProtocol === 1, collaboration: collaborationProtocol === 1, checkedAt: Date.now() };
    protocols.set(server, protocol);
  }
  if (!protocol.covers && body.changes.some(change => change.note?.coverData)) {
    throw new Error(t("Zaktualizuj serwer Notes, aby synchronizować okładki."));
  }
  if (!protocol.databases && body.changes.some(change => change.note?.databaseData)) {
    throw new Error(t("Zaktualizuj serwer Notes, aby synchronizować bazy danych."));
  }
  if (!protocol.collaboration) delete body.clientId;
  return requestEndpoint(server, protocol.delta ? '/api/sync-v4' : protocol.covers ? '/api/sync-v3' : protocol.databases ? '/api/sync-v2' : '/api/sync', token, body);
}

function fingerprintData(n: Note) {
  return JSON.stringify({ id: n.id, title: n.title, markdown: n.markdown, icon: n.icon, font: n.font,
    parentId: n.parentId, position: n.position, updatedAt: n.updatedAt, archivedAt: n.archivedAt,
    databaseData: n.databaseData, coverData: n.coverData });
}
async function fingerprint(n: Note) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprintData(n)));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
}
async function fingerprints(notes: Note[]) {
  return new Map(await Promise.all(notes.map(async n => [n.id, await fingerprint(n)] as const)));
}

export function validNote(n: Note) {
  return n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.markdown === 'string'
    && (n.font === 'sans' || n.font === 'mono')
    && (n.icon === null || typeof n.icon === 'string') && (n.parentId === null || typeof n.parentId === 'string')
    && Number.isSafeInteger(n.position) && Number.isSafeInteger(n.updatedAt)
    && (n.archivedAt === null || Number.isSafeInteger(n.archivedAt))
    && (n.databaseData === undefined || typeof n.databaseData === 'string')
    && (n.coverData === undefined || typeof n.coverData === 'string');
}

export async function sync(notebookId: string, config: Connection, onApplied: (notes: Note[] | undefined, changed: Set<string>, updated: Note[], fork?: Note) => void,
  editingId: () => string | null, canReceive?: (current: Note) => boolean, retry?: () => void) {
  return navigator.locks.request(notebookStorageKey(notebookId, 'notes-sync'), { ifAvailable: true }, async lock => {
    if (!lock) return false;
    const { before, checkpoint, dirty } = await withNotesLock(notebookId, async () => {
      const checkpoint = await readCheckpoint(notebookId);
      const dirty = checkpoint?.incremental ? await pendingIds(notebookId) : undefined;
      return { before: await listNotes(notebookId, dirty), checkpoint, dirty };
    });
    if (checkpoint && config.workspace !== checkpoint.workspace) throw new Error(t("Inny zbiór notatek."));
    // File references are durable in the same pending rows. Failed uploads leave them pending.
    await uploadAttachments(notebookId, config, before);
    const base = checkpoint?.hashes ?? {};
    const priorHash = (id: string) => Object.hasOwn(base, id) ? base[id] : undefined;
    const sent = await fingerprints(before);
    const candidateIds = dirty ?? [...new Set([...Object.keys(base), ...sent.keys()])];
    const local = new Map(before.map(n => [n.id, n]));
    const changes = candidateIds.filter(id => priorHash(id) !== sent.get(id))
      .map(id => ({ id, base: priorHash(id) ?? null, note: local.get(id) ?? null }));
    // The first v4 exchange must replace the older database projection even
    // when the server revision has not changed since the app was upgraded.
    const revision = checkpoint?.incremental ? checkpoint.revision : -1;
    const response = await request(config.server, config.token, {
      workspace: config.workspace, revision, changes, clientId: deviceId(notebookId),
    });
    if (response.status === 204 && dirty?.length === 0) return true;
    const result = response.status === 204
      ? { workspace: config.workspace, revision: checkpoint?.revision, notes: [], removed: [] }
      : await response.json();
    if (result.workspace !== config.workspace || !Number.isSafeInteger(result.revision) ||
        !Array.isArray(result.notes) || !result.notes.every(validNote) ||
        (result.removed !== undefined && (!Array.isArray(result.removed) ||
          result.removed.some((id: unknown) => typeof id !== 'string')))) throw new Error(t("Nieprawidłowa odpowiedź serwera."));
    const remote: Note[] = result.notes;
    const remoteHashes = await fingerprints(remote);
    if (remoteHashes.size !== remote.length) throw new Error(t("Powtórzony identyfikator notatki."));
    return withNotesLock(notebookId, async () => {
      const saved = readRegistry().notebooks.find(n => n.id === notebookId)?.connection;
      if (saved?.token !== config.token || saved.server !== config.server || saved.workspace !== config.workspace) return false;
      const incoming = new Map(remote.map(n => [n.id, n]));
      const ids = new Set<string>([...candidateIds, ...incoming.keys(), ...(result.removed ?? Object.keys(base))]);
      const current = new Map((await listNotes(notebookId, [...ids])).map(n => [n.id, n]));
      const pending = new Set(await pendingIds(notebookId));
      const selected = new Set(candidateIds);
      const hashes: Record<string, string> = Object.assign(Object.create(null), base);
      const changed = new Set<string>();
      const clear: string[] = [];
      const removed: string[] = [];
      const updated: Note[] = [];
      const held = (await navigator.locks.query()).held ?? [];
      type Receipt = { id: string; hash: string | null; status: string; fork?: string };
      const receipts = new Map<string, Receipt>();
      if (Array.isArray(result.acks)) for (const ack of result.acks as Receipt[]) {
        if (ack && selected.has(ack.id) && ack.hash === (sent.get(ack.id) ?? null)) receipts.set(ack.id, ack);
      }
      let fork: Note | undefined;
      let deferred = false, retrySoon = false;
      for (const id of ids) {
        const n = current.get(id);
        const atSend = local.get(id);
        let next = incoming.get(id);
        const localMoved = selected.has(id)
          ? (n && fingerprintData(n)) !== (atSend && fingerprintData(atSend))
          : pending.has(id);
        const prior = selected.has(id) ? sent.get(id) : priorHash(id);
        const hash = response.status === 204 ? prior : remoteHashes.get(id);
        if (hash !== prior) {
          const receipt = receipts.get(id);
          const editing = editingId() === id;
          const locks = held.filter(lock => lock.name === notebookStorageKey(notebookId, 'notes-edit-' + id));
          const blocked = locks.length > (editing ? 1 : 0);
          // If the user typed while the response was on the wire, carry only
          // those new edits forward. The pending row must survive this commit.
          if (localMoved && atSend && next && n && receipt?.status === 'merged') {
            next = mergeNotes(atSend, n, next) ?? undefined;
          } else if (localMoved) {
            deferred = true;
            retrySoon = true;
            continue;
          }
          if (blocked || (localMoved && !next) || (editing && (!n || !next || !canReceive?.(n)))) {
            deferred = true;
            retrySoon ||= !blocked && !!next && !!canReceive;
            continue;
          }
          if (receipt?.fork) fork = incoming.get(receipt.fork);
          changed.add(id);
          if (next) updated.push(next);
          else removed.push(id);
        }
        if (hash) hashes[id] = hash;
        else delete hashes[id];
        if (!localMoved) clear.push(id);
      }
      await applySync(notebookId, clear, removed, updated, {
        workspace: config.workspace, revision: deferred ? revision : result.revision, incremental: true, hashes,
      });
      // A keystroke on a second device should not read the entire library.
      if (changed.size) {
        const refresh = revision < 0 || removed.length > 0 || updated.length > 20;
        onApplied(refresh ? await libraryHeaders(notebookId) : undefined, changed, updated, fork);
      }
      if (retrySoon) retry?.();
      return true;
    });
  });
}

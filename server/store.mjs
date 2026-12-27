import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { legacyDatabase, restoreDatabase } from './legacyDatabase.mjs';
import { noteHistory } from './noteHistory.mjs';
import { mergeConcurrent } from '../shared/mergeConcurrent.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
function encode(note) {
  const body = note === null ? null : JSON.stringify(note);
  return { body, hash: body === null ? null : digest(body) };
}
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(id);
const validBase = hash => hash === null || (typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash));

export class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function protocolNote({ databaseData, coverData, ...note }, databases, covers) {
  return { ...note, ...(databases && databaseData !== undefined ? { databaseData } : {}),
    ...(covers && coverData !== undefined ? { coverData } : {}) };
}

function legacyNote(note, databases, covers) {
  const result = protocolNote(note, databases, covers);
  if (result.databaseData) result.databaseData = legacyDatabase(result.databaseData);
  return result;
}

function validate(change, databases, covers) {
  if (!change || !validId(change.id) || !validBase(change.base)) throw new RequestError(400, 'Invalid change');
  const n = change.note;
  if (n === null) return null;
  if (!n || n.id !== change.id || typeof n.title !== 'string' || typeof n.markdown !== 'string' ||
      !['mono', 'sans'].includes(n.font) ||
      !(n.icon === null || typeof n.icon === 'string') || !(n.parentId === null || validId(n.parentId)) ||
      !Number.isSafeInteger(n.position) || !Number.isSafeInteger(n.updatedAt) ||
      !(n.archivedAt === null || Number.isSafeInteger(n.archivedAt)) ||
      (databases && n.databaseData !== undefined && typeof n.databaseData !== 'string') ||
      (covers && n.coverData !== undefined && (typeof n.coverData !== 'string' || n.coverData.length > 230 * 1024))) {
    throw new RequestError(400, 'Invalid note');
  }
  // This order is also used to fingerprint local notes on the device.
  return { id: n.id, title: n.title, markdown: n.markdown, icon: n.icon, font: n.font, parentId: n.parentId,
    position: n.position, updatedAt: n.updatedAt, archivedAt: n.archivedAt,
    ...(databases && n.databaseData !== undefined ? { databaseData: n.databaseData } : {}),
    ...(covers && n.coverData !== undefined ? { coverData: n.coverData } : {}) };
}

export function openStore(path, workspaceId = randomUUID()) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), uuid TEXT NOT NULL, revision INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, hash TEXT, body TEXT);
    CREATE INDEX IF NOT EXISTS entries_parent ON entries (json_extract(body, '$.parentId')) WHERE body IS NOT NULL;
    CREATE TABLE IF NOT EXISTS devices (name TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL);`);
  db.prepare('INSERT OR IGNORE INTO workspace VALUES(1, ?, 0)').run(workspaceId);
  // Track only the latest revision of each ID, including deleted entries.
  // Existing v1-v3 writers use the same INSERT OR REPLACE statement.
  db.exec(`CREATE TABLE IF NOT EXISTS entry_revisions (id TEXT PRIMARY KEY, rev INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS by_revision ON entry_revisions(rev);
    CREATE TRIGGER IF NOT EXISTS track_entry AFTER INSERT ON entries BEGIN
      INSERT OR REPLACE INTO entry_revisions VALUES (NEW.id, (SELECT revision+1 FROM workspace WHERE id=1));
    END;`);
  if (!db.prepare('SELECT 1 FROM entry_revisions LIMIT 1').get()) {
    db.exec('INSERT OR IGNORE INTO entry_revisions SELECT id, (SELECT revision FROM workspace WHERE id=1) FROM entries');
  }
  const state = db.prepare('SELECT uuid AS workspace, revision FROM workspace');
  const find = db.prepare('SELECT hash, body FROM entries WHERE id=?');
  const write = db.prepare('INSERT OR REPLACE INTO entries VALUES(?, ?, ?)');
  const newer = db.prepare('SELECT id FROM entry_revisions WHERE rev > ?');
  const parent = db.prepare("SELECT json_extract(body, '$.parentId') AS id FROM entries WHERE id=?");
  const children = db.prepare("SELECT body FROM entries WHERE body IS NOT NULL AND json_extract(body, '$.parentId') = ?");
  const device = db.prepare('SELECT 1 FROM devices WHERE hash=?');
  const journal = noteHistory(db);
  // The HTTP handler can collect the committed rows for live notifications
  // and website invalidation. The response on the wire stays unchanged.
  function sync(request, databases = false, covers = false, delta = false, clientId, committed = new Map()) {
    if (!request || !Array.isArray(request.changes) || !Number.isSafeInteger(request.revision)) {
      throw new RequestError(400, 'Invalid request');
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const { workspace, revision } = state.get();
      if (request.workspace !== workspace) throw new RequestError(409, 'Different workspace');
      committed.clear();
      const moved = new Set();
      const seen = new Set();
      const collaborative = delta && databases && covers && typeof clientId === 'string' && clientId.length > 0;
      const submissions = collaborative && new Set(request.changes.map(change => change?.id));
      const acks = [];
      let cursors;

      function save(id, note, previous = find.get(id), { body, hash } = encode(note)) {
        if (previous?.hash === hash) return hash;
        const previousParentId = previous?.body ? JSON.parse(previous.body).parentId : null;
        if (note?.parentId && previousParentId !== note.parentId) moved.add(id);
        if (!note) journal.forget(id);
        else if (previous?.body) journal.remember(id, previous, revision, cursors ??= journal.revisions());
        write.run(id, hash, body);
        committed.set(id, { note, previousParentId });
        return hash;
      }

      for (const change of request.changes) {
        const note = validate(change, databases, covers);
        const { id, base } = change;
        if (seen.has(id)) throw new RequestError(400, 'Duplicate change');
        seen.add(id);
        const current = find.get(id);
        const incoming = encode(note);
        const { hash } = incoming;
        // A series belongs to a single installation and a single editing
        // base. Replaying a previous submission must never rewind a newer edit.
        const series = collaborative && digest(JSON.stringify([clientId, id, base]));
        const submission = collaborative && digest(series + ':' + hash);
        const previous = collaborative && journal.receipt(submission);
        if (previous) {
          acks.push({ id, hash, status: previous.status, ...(previous.fork && { fork: previous.fork }) });
          continue;
        }
        function ack(status, fork, forkHash) {
          if (!collaborative) return;
          journal.acknowledge({ id, series, submission, status, fork, forkHash, updatedAt: note?.updatedAt, incoming });
          acks.push({ id, hash, status, ...(fork && { fork }) });
        }

        // A newly upgraded device may still have edits based on its v3 snapshot.
        const upgrading = delta && request.revision === -1 && base !== current?.hash;
        const prior = (!delta || upgrading) && current?.body ? JSON.parse(current.body) : null;
        const projected = prior && legacyNote(prior, databases, covers);
        const currentHash = projected ? digest(JSON.stringify(projected)) : current?.hash ?? null;
        if (hash === currentHash || (delta && hash === current?.hash)) {
          ack('saved');
        } else if (base === currentHash && !(current && current.hash === null)) {
          const next = note && prior ? protocolNote({
            ...note,
            databaseData: databases ? restoreDatabase(prior.databaseData, projected.databaseData, note.databaseData) : prior.databaseData,
            coverData: covers ? note.coverData : prior.coverData,
          }, true, true) : note;
          save(id, next, current, next === note ? incoming : undefined);
          ack('saved');
        } else if (!note) {
          // A concurrent edit survives an older device's delete.
          ack('kept');
        } else {
          // A retry can outlive its receipt. Check the deterministic ID
          // before attempting a merge and never claim an existing copy's
          // hash as ours. A different editor may own its latest contents.
          const seed = collaborative ? submission : id + ':' + base + ':' + hash;
          let fork = 'conflict-' + digest(seed);
          if (find.get(fork)) {
            ack('conflict', fork);
            continue;
          }
          const last = collaborative && journal.latest(series);
          if (collaborative && !last?.fork && current?.body) {
            const remote = JSON.parse(current.body);
            // A lost response can be followed by more typing. The previous
            // submission already reached the remote note, so merge only the
            // newer edits. Falling back to the original base can insert text
            // twice. If the finer-grained base expired, prefer a safe copy.
            let ancestor;
            if (!last) ancestor = base && journal.version(id, base);
            else if (note.updatedAt >= last.updatedAt) {
              if (last.sourceHash === current.hash) ancestor = remote;
              else if (last.sourceBody) ancestor = JSON.parse(last.sourceBody);
              else ancestor = journal.version(id, last.sourceHash);
            }
            // Two offline devices can independently create an identical
            // daily note with the same stable ID and a different timestamp.
            const merged = ancestor ? mergeConcurrent(ancestor, note, remote)
              : JSON.stringify({ ...note, updatedAt: remote.updatedAt }) === current.body ? remote : null;
            if (merged) {
              // Normalize field order for client fingerprints, including when
              // two clients make identical changes with different timestamps.
              const canonical = validate({ id, base, note: merged }, true, true);
              if (canonical.updatedAt <= remote.updatedAt && remote.updatedAt < Number.MAX_SAFE_INTEGER &&
                  JSON.stringify(canonical) !== current.body) canonical.updatedAt = remote.updatedAt + 1;
              save(id, canonical, current);
              ack('merged');
              continue;
            }
          }
          // New clients get one fork per divergent edit stream until another
          // edit or deletion invalidates the last acknowledged fork hash.
          const target = last?.fork && find.get(last.fork);
          if (target?.body && target.hash === last.hash && !submissions.has(last.fork) &&
              note.updatedAt >= last.updatedAt) fork = last.fork;
          const savedHash = save(fork, { ...note, id: fork,
            title: (note.title || 'Bez tytułu') + ' (kopia konfliktowa)', parentId: null, archivedAt: null });
          ack('conflict', fork, savedHash);
        }
      }
      if (moved.size) {
        // Check the final tree, since one batch can also move a parent. Cut
        // only a new edge, never detach another editor's untouched branch.
        const checked = new Set();
        for (const start of moved) {
          const path = new Set();
          let cursor = start;
          while (cursor && !checked.has(cursor)) {
            if (path.has(cursor)) {
              const ids = [...path];
              const cut = ids.slice(ids.indexOf(cursor)).find(id => moved.has(id)) ?? start;
              // The intermediate cyclic state was never committed. Keep
              // it out of the list of restorable versions.
              const entry = committed.get(cut);
              entry.note = { ...entry.note, parentId: null };
              const { hash, body } = encode(entry.note);
              write.run(cut, hash, body);
              break;
            }
            path.add(cursor);
            cursor = parent.get(cursor)?.id;
          }
          for (const id of path) checked.add(id);
        }
      }
      if (committed.size) db.exec('UPDATE workspace SET revision=revision+1');
      let result = null;
      if (committed.size || request.revision !== revision || request.changes.length) {
        if (delta && request.revision >= 0 && request.revision <= revision) {
          const ids = new Set(seen); // acknowledge retries and conflicts even for an unchanged original
          for (const ack of acks) if (ack.fork) ids.add(ack.fork);
          for (const row of newer.iterate(request.revision)) ids.add(row.id);
          result = { ...state.get(), notes: [], removed: [] };
          for (const id of ids) {
            const note = committed.has(id) ? committed.get(id).note : readNote(id);
            if (note) result.notes.push(note);
            else result.removed.push(id);
          }
        } else {
          result = { ...state.get(), notes: db.prepare('SELECT body FROM entries WHERE body IS NOT NULL').all().map(row => {
            const note = JSON.parse(row.body);
            return delta ? note : legacyNote(note, databases, covers);
          }) };
        }
      }
      if (collaborative) {
        const confirmed = request.revision >= 0 && request.revision <= revision ? request.revision : -1;
        journal.observe(digest(clientId), confirmed, result?.revision ?? revision);
        if (result) result.acks = acks;
      }
      db.exec('COMMIT');
      return result;
    } catch (error) { committed.clear(); db.exec('ROLLBACK'); throw error; }
  }
  function readNote(id) {
    const body = find.get(id)?.body;
    return body ? JSON.parse(body) : undefined;
  }
  return { sync, info: () => state.get(), close: () => db.close(),
    history: id => validId(id) ? journal.history(id) : [],
    version: (id, hash) => validId(id) && hash && validBase(hash) ? journal.version(id, hash, true) : undefined,
    note: readNote,
    parentId: id => parent.get(id)?.id,
    children(id) {
      return children.all(id).map(row => JSON.parse(row.body));
    },
    authorized(token) { return typeof token === 'string' && token.length === 43 &&
      !!device.get(digest(token)); },
    pair(name) {
      const token = randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO devices VALUES(?, ?)').run(name, digest(token));
      return token;
    },
    revoke(name) { return db.prepare('DELETE FROM devices WHERE name=?').run(name).changes; },
  };
}

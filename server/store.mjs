import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { legacyDatabase, restoreDatabase } from './legacyDatabase.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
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
    INSERT OR IGNORE INTO entry_revisions
      SELECT id, (SELECT revision FROM workspace WHERE id=1) FROM entries
      WHERE NOT EXISTS (SELECT 1 FROM entry_revisions);
    CREATE INDEX IF NOT EXISTS by_revision ON entry_revisions(rev);
    CREATE TRIGGER IF NOT EXISTS track_entry AFTER INSERT ON entries BEGIN
      INSERT OR REPLACE INTO entry_revisions VALUES (NEW.id, (SELECT revision+1 FROM workspace WHERE id=1));
    END;`);
  const state = db.prepare('SELECT uuid AS workspace, revision FROM workspace');
  const find = db.prepare('SELECT hash, body FROM entries WHERE id=?');
  const write = db.prepare('INSERT OR REPLACE INTO entries VALUES(?, ?, ?)');
  function save(id, note) {
    const body = note === null ? null : JSON.stringify(note);
    write.run(id, body === null ? null : digest(body), body);
  }
  function sync(request, databases = false, covers = false, delta = false) {
    if (!request || !Array.isArray(request.changes) || !Number.isSafeInteger(request.revision)) {
      throw new RequestError(400, 'Invalid request');
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const { workspace, revision } = state.get();
      if (request.workspace !== workspace) throw new RequestError(409, 'Different workspace');
      let changed = false;
      const seen = new Set();
      for (const change of request.changes) {
        const note = validate(change, databases, covers);
        if (seen.has(change.id)) throw new RequestError(400, 'Duplicate change');
        seen.add(change.id);
        const current = find.get(change.id);
        // A newly upgraded device may still have edits based on its v3 snapshot.
        const upgrading = delta && request.revision === -1 && change.base !== current?.hash;
        const prior = (!delta || upgrading) && current?.body ? JSON.parse(current.body) : null;
        const projected = prior && legacyNote(prior, databases, covers);
        const currentHash = projected ? digest(JSON.stringify(projected)) : current?.hash ?? null;
        const hash = note && digest(JSON.stringify(note));
        if (hash === currentHash || (delta && hash === current?.hash)) continue;
        if (change.base === currentHash && !(current && current.hash === null)) {
          save(change.id, note && prior ? protocolNote({
            ...note,
            databaseData: databases ? restoreDatabase(prior.databaseData, projected.databaseData, note.databaseData) : prior.databaseData,
            coverData: covers ? note.coverData : prior.coverData,
          }, true, true) : note);
        } else if (note) {
          // A deterministic ID makes resubmitting a lost response safe, even after the copy was edited.
          const id = 'conflict-' + digest(change.id + ':' + change.base + ':' + hash);
          if (find.get(id)) continue;
          save(id, { ...note, id, title: (note.title || 'Bez tytułu') + ' (kopia konfliktowa)', parentId: null, archivedAt: null });
        } else continue; // An edit already on the server survives a concurrent deletion.
        changed = true;
      }
      if (changed) {
        // Concurrent moves can otherwise produce cycles that hide an entire branch.
        const entries = db.prepare("SELECT id, json_extract(body, '$.parentId') AS parentId FROM entries WHERE body IS NOT NULL").all();
        const notes = new Map(entries.map(n => [n.id, n]));
        const checked = new Set();
        for (let n of entries) {
          const path = new Set();
          while (n && !checked.has(n.id)) {
            if (path.has(n.id)) { n.parentId = null; save(n.id, { ...JSON.parse(find.get(n.id).body), parentId: null }); break; }
            path.add(n.id);
            n = notes.get(n.parentId);
          }
          for (const id of path) checked.add(id);
        }
        db.exec('UPDATE workspace SET revision=revision+1');
      }
      let result = null;
      if (changed || request.revision !== revision || request.changes.length) {
        if (delta && request.revision >= 0 && request.revision <= revision) {
          const ids = new Set(seen); // acknowledge retries and conflicts even for an unchanged original
          for (const row of db.prepare('SELECT id FROM entry_revisions WHERE rev > ?').iterate(request.revision)) ids.add(row.id);
          result = { ...state.get(), notes: [], removed: [] };
          for (const id of ids) {
            const body = find.get(id)?.body;
            if (body) result.notes.push(JSON.parse(body));
            else result.removed.push(id);
          }
        } else {
          result = { ...state.get(), notes: db.prepare('SELECT body FROM entries WHERE body IS NOT NULL').all().map(row => {
            const note = JSON.parse(row.body);
            return delta ? note : legacyNote(note, databases, covers);
          }) };
        }
      }
      db.exec('COMMIT');
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return { sync, info: () => state.get(), close: () => db.close(),
    note(id) {
      const body = find.get(id)?.body;
      return body ? JSON.parse(body) : undefined;
    },
    children(id) {
      return db.prepare("SELECT body FROM entries WHERE body IS NOT NULL AND json_extract(body, '$.parentId') = ?").all(id)
        .map(row => JSON.parse(row.body));
    },
    authorized(token) { return typeof token === 'string' && token.length === 43 &&
      !!db.prepare('SELECT 1 FROM devices WHERE hash=?').get(digest(token)); },
    pair(name) {
      const token = randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO devices VALUES(?, ?)').run(name, digest(token));
      return token;
    },
    revoke(name) { return db.prepare('DELETE FROM devices WHERE name=?').run(name).changes; },
  };
}

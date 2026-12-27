import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readNotebookArchive } from '../shared/notebookArchive.mjs';
import { storeArchivedAttachments } from './attachments.mjs';
import { noteShares } from './noteShares.mjs';
import { websites } from './websites.mjs';
import { openStore, RequestError } from './store.mjs';

const digest = key => createHash('sha256').update(key).digest('hex');
const validCreationKey = key => typeof key === 'string' && /^create_[A-Za-z0-9_-]{43}$/.test(key);
const validKey = key => typeof key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function validateName(value) {
  const name = typeof value?.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > 120) throw new RequestError(400, 'Invalid notebook name');
  return name;
}

export function openNotebooks(directory, legacy) {
  const legacyId = legacy.info().workspace;
  const storage = join(directory, 'notebooks');
  mkdirSync(storage, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, 'notebooks.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS notebook_secret (id INTEGER PRIMARY KEY CHECK(id=1), seed BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS notebook_creator (id INTEGER PRIMARY KEY CHECK(id=1), key_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS notebooks (id TEXT PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS notebook_key_versions (id TEXT PRIMARY KEY REFERENCES notebooks(id), version INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS notebook_devices (id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL REFERENCES notebooks(id),
      name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL, enrolled INTEGER NOT NULL, seen INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS notebook_device_list ON notebook_devices(notebook_id);
    CREATE TABLE IF NOT EXISTS notebook_imports (id TEXT PRIMARY KEY, archive_hash TEXT NOT NULL, notebook_id TEXT NOT NULL REFERENCES notebooks(id));`);
  function transaction(task) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = task();
      db.exec('COMMIT');
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  db.prepare('INSERT OR IGNORE INTO notebook_secret VALUES(1, ?)').run(randomBytes(32));
  const { seed } = db.prepare('SELECT seed FROM notebook_secret WHERE id=1').get();
  const keyFor = (id, version = 0) => createHmac('sha256', seed)
    .update('notes:notebook:' + id + (version ? ':' + version : '')).digest('base64url');
  const byKey = db.prepare('SELECT id, name FROM notebooks WHERE key_hash=?');
  const byId = db.prepare('SELECT id, name FROM notebooks WHERE id=?');
  const keyVersion = db.prepare('SELECT version FROM notebook_key_versions WHERE id=?');
  const versionOf = id => keyVersion.get(id)?.version ?? 0;
  const creatorMatches = db.prepare('SELECT 1 FROM notebook_creator WHERE id=1 AND key_hash=?');
  const insertNotebook = db.prepare(`INSERT INTO notebooks (id, name, key_hash) SELECT ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM notebook_creator WHERE id=1 AND key_hash=?)`);
  db.prepare('INSERT OR IGNORE INTO notebooks (id, name, key_hash) VALUES(?, ?, ?)').run(legacyId, 'Mój notes', digest(keyFor(legacyId)));
  const byDeviceKey = db.prepare('SELECT id, notebook_id AS notebookId, seen FROM notebook_devices WHERE key_hash=?');
  const listDevices = db.prepare('SELECT id, name, enrolled, seen FROM notebook_devices WHERE notebook_id=? ORDER BY seen DESC, id');
  const insertDevice = db.prepare('INSERT INTO notebook_devices VALUES(?, ?, ?, ?, ?, ?)');
  const touchDevice = db.prepare('UPDATE notebook_devices SET seen=? WHERE id=? AND seen<?');
  const removeDevice = db.prepare('DELETE FROM notebook_devices WHERE notebook_id=? AND id=?');
  const updateInvitation = db.prepare('UPDATE notebooks SET key_hash=? WHERE id=?');
  const saveKeyVersion = db.prepare('INSERT OR REPLACE INTO notebook_key_versions VALUES(?, ?)');
  const findImport = db.prepare('SELECT archive_hash AS hash, notebook_id AS notebookId FROM notebook_imports WHERE id=?');
  const saveImport = db.prepare('INSERT INTO notebook_imports VALUES(?, ?, ?)');

  const canCreate = token => validCreationKey(token) && Boolean(creatorMatches.get(digest(token)));
  const invitation = id => keyFor(id, versionOf(id));
  const describe = ({ id, name }, token, deviceId) => ({
    id, name, key: deviceId ? token : invitation(id), legacy: id === legacyId,
    deviceProtocol: 1, ...(deviceId ? { deviceId } : {}),
  });
  function access(token) {
    if (!validKey(token)) return;
    const hash = digest(token);
    const shared = byKey.get(hash);
    if (shared) return { notebook: shared };
    const device = byDeviceKey.get(hash);
    if (device) {
      const now = Date.now();
      if (device.seen < now - 60_000) touchDevice.run(now, device.id, now - 60_000);
      return { notebook: byId.get(device.notebookId), deviceId: device.id };
    }
    if (versionOf(legacyId) === 0 && legacy.authorized(token)) return { notebook: byId.get(legacyId) };
  }
  function requireAccess(token) {
    const result = access(token);
    if (!result) throw new RequestError(401, 'Revoked notebook access');
    return result;
  }
  function requireOwner(token) {
    if (!canCreate(token)) throw new RequestError(403, 'Notebook management requires the owner key');
  }
  function rotate(id) {
    const version = versionOf(id) + 1;
    saveKeyVersion.run(id, version);
    updateInvitation.run(digest(keyFor(id, version)), id);
  }
  function deviceRecord(notebook, name, key, now = Date.now()) {
    const id = randomUUID();
    insertDevice.run(id, notebook, name, digest(key), now, now);
    return id;
  }
  // Keep the SQLite connection and prepared statements warm between
  // keystrokes. Credentials are still checked separately for each request.
  const stores = new Map();
  function useStore({ id }, task) {
    if (id === legacyId) return task(legacy);
    const store = stores.get(id) ?? openStore(join(storage, id + '.sqlite'), id);
    stores.delete(id);
    stores.set(id, store);
    if (stores.size > 8) {
      const oldest = stores.keys().next().value;
      stores.get(oldest).close();
      stores.delete(oldest);
    }
    return task(store);
  }
  return {
    shares: noteShares(db, seed, useStore, transaction),
    websites: websites(db, useStore, transaction),
    authorize: token => access(token)?.notebook,
    describe,
    canCreate,
    info(token) {
      const { notebook, deviceId } = requireAccess(token);
      return describe(notebook, token, deviceId);
    },
    enroll(token, value) {
      if (!validKey(value?.key)) throw new RequestError(400, 'Invalid device key');
      const name = validateName(value);
      return transaction(() => {
        const { notebook, deviceId } = requireAccess(token);
        if (value.workspace !== notebook.id) throw new RequestError(409, 'Different notebook');
        if (deviceId) return describe(notebook, token, deviceId);
        const hash = digest(value.key);
        const existing = byDeviceKey.get(hash);
        if (existing?.notebookId === notebook.id) return describe(notebook, value.key, existing.id);
        if (existing || byKey.get(hash) || legacy.authorized(value.key)) throw new RequestError(409, 'Device key already in use');
        return describe(notebook, value.key, deviceRecord(notebook.id, name, value.key));
      });
    },
    manage(id, token, change) {
      return transaction(() => {
        requireOwner(token);
        if (!byId.get(id)) throw new RequestError(404, 'Unknown notebook');
        if (change !== undefined) {
          if (change?.action === 'rotate') rotate(id);
          else if (change?.action === 'revoke' && typeof change.deviceId === 'string' && uuid.test(change.deviceId)) {
            // An enrolled device may still know its original invitation.
            if (removeDevice.run(id, change.deviceId).changes) rotate(id);
          } else throw new RequestError(400, 'Invalid access change');
        }
        return { key: invitation(id), devices: listDevices.all(id) };
      });
    },
    replaceCreationKey() {
      const key = 'create_' + randomBytes(32).toString('base64url');
      db.prepare('INSERT OR REPLACE INTO notebook_creator VALUES(1, ?)').run(digest(key));
      return key;
    },
    create(value, token) {
      if (!validCreationKey(token)) throw new RequestError(403, 'Notebook creation requires the owner key');
      const name = validateName(value);
      const id = randomUUID();
      // Check the credential in the same statement as the insert so rotation takes effect immediately.
      if (!insertNotebook.run(id, name, digest(keyFor(id)), digest(token)).changes) {
        throw new RequestError(403, 'Notebook creation requires the owner key');
      }
      return describe({ id, name });
    },
    importArchive(value, token) {
      requireOwner(token);
      if (typeof value?.requestId !== 'string' || !uuid.test(value.requestId)) throw new RequestError(400, 'Invalid import ID');
      let archive;
      try { archive = readNotebookArchive(value.archive); }
      catch { throw new RequestError(400, 'Invalid notebook archive'); }
      const hash = digest(JSON.stringify(archive));
      return transaction(() => {
        requireOwner(token);
        const prior = findImport.get(value.requestId);
        if (prior) {
          if (prior.hash !== hash) throw new RequestError(409, 'Import ID already in use');
          return describe(byId.get(prior.notebookId));
        }
        const id = randomUUID();
        const notebook = { id, name: archive.name };
        storeArchivedAttachments(join(directory, 'attachments', id), archive.attachments);
        useStore(notebook, store => store.sync({ workspace: id, revision: 0,
          changes: archive.notes.map(note => ({ id: note.id, base: null, note })) }, true, true));
        insertNotebook.run(id, archive.name, digest(keyFor(id)), digest(token));
        saveImport.run(value.requestId, hash, id);
        return describe(notebook);
      });
    },
    rename(notebook, value, token) {
      const name = validateName(value);
      const deviceId = token === undefined ? undefined : requireAccess(token).deviceId;
      db.prepare('UPDATE notebooks SET name=? WHERE id=?').run(name, notebook.id);
      return describe({ id: notebook.id, name }, token, deviceId);
    },
    pairLegacy(name) {
      const key = randomBytes(32).toString('base64url');
      return transaction(() => {
        if (listDevices.all(legacyId).some(device => device.name === name)) throw new RequestError(409, 'Device name already in use');
        deviceRecord(legacyId, name, key);
        return key;
      });
    },
    revokeLegacy(name) {
      return transaction(() => {
        const devices = listDevices.all(legacyId).filter(device => device.name === name);
        if (devices.length > 1) throw new RequestError(409, 'Choose the exact device in Notes');
        if (!devices.length) return legacy.revoke(name);
        const result = removeDevice.run(legacyId, devices[0].id).changes;
        if (result) rotate(legacyId);
        return result;
      });
    },
    useStore,
    close() {
      for (const store of stores.values()) store.close();
      stores.clear();
      db.close();
    },
  };
}

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readDatabaseData } from '../shared/databaseRows.mjs';
import { validDatabase } from '../shared/notebookArchive.mjs';
import { makeSharedView, projectSharedView, usesPrivateFilter } from '../shared/shareView.mjs';
import { RequestError } from './store.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const day = 86_400_000;

function availableNote(store, id) {
  const note = store.note(id);
  if (!note) return;
  const seen = new Set();
  for (let current = note; current;) {
    if (current.archivedAt !== null || seen.has(current.id)) return;
    seen.add(current.id);
    if (!current.parentId) return note;
    current = store.note(current.parentId);
  }
}

function databaseConfig(note) {
  try {
    return note.databaseData && validDatabase(note.databaseData) ? readDatabaseData(note).config : undefined;
  } catch {
    return undefined;
  }
}

export function noteShares(db, seed, useStore, transaction) {
  db.exec(`CREATE TABLE IF NOT EXISTS note_shares (
    notebook_id TEXT NOT NULL REFERENCES notebooks(id), note_id TEXT NOT NULL, salt TEXT NOT NULL,
    code_hash TEXT NOT NULL UNIQUE, expires_at INTEGER, policy TEXT, PRIMARY KEY (notebook_id, note_id)
  )`);
  const find = db.prepare('SELECT * FROM note_shares WHERE notebook_id=? AND note_id=?');
  const byCode = db.prepare('SELECT * FROM note_shares WHERE code_hash=?');
  const save = db.prepare(`INSERT INTO note_shares VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(notebook_id, note_id)
    DO UPDATE SET salt=excluded.salt, code_hash=excluded.code_hash, expires_at=excluded.expires_at, policy=excluded.policy`);
  const codeFor = salt => createHmac('sha256', seed).update('notes:share:' + salt).digest().subarray(0, 12).toString('base64url');
  const active = row => row && (row.expires_at === null || row.expires_at > Date.now()) ? row : null;
  const describe = row => row ? { code: codeFor(row.salt), expiresAt: row.expires_at,
    viewId: row.policy ? JSON.parse(row.policy).viewId : null } : null;

  return {
    manage(notebook, id, action) {
      if (action === undefined) {
        return useStore(notebook, store => {
          if (!availableNote(store, id)) throw new RequestError(404, 'Note is unavailable');
          return describe(active(find.get(notebook.id, id)));
        });
      }
      return transaction(() => useStore(notebook, store => {
        const note = availableNote(store, id);
        if (!note) throw new RequestError(404, 'Note is unavailable');
        const previous = active(find.get(notebook.id, id));
        if (action?.type === 'create' && previous) return describe(previous);
        if (!['create', 'rotate'].includes(action?.type)) throw new RequestError(400, 'Invalid share action');
        if (action.type !== 'create' && (!previous || action.code !== codeFor(previous.salt))) {
          throw new RequestError(409, 'Share has changed');
        }
        if (![null, 7, 30].includes(action.days) || action.viewId !== null && typeof action.viewId !== 'string') {
          throw new RequestError(400, 'Invalid share settings');
        }
        const config = action.viewId !== null ? databaseConfig(note) : undefined;
        const view = config?.enabled && config.views.find(entry => entry.id === action.viewId);
        if (action.viewId !== null && !view) throw new RequestError(400, 'Invalid database view');
        if (view && usesPrivateFilter(view, config.properties)) throw new RequestError(400, 'Private filter in shared view');
        const policy = view ? JSON.stringify(makeSharedView(config, view)) : null;
        const salt = randomBytes(32).toString('base64url');
        const expiresAt = action.days === null ? null : Date.now() + action.days * day;
        const code = codeFor(salt);
        save.run(notebook.id, id, salt, digest(code), expiresAt, policy);
        return { code, expiresAt, viewId: action.viewId };
      }));
    },
    publicNote(code) {
      const share = active(byCode.get(digest(code)));
      if (!share) return;
      return useStore({ id: share.notebook_id }, store => {
        const note = availableNote(store, share.note_id);
        if (!note) return;
        const { title, markdown, icon, font, coverData } = note;
        // A private embedded view may contain filter terms and internal IDs.
        if (!share.policy) return { title, markdown: markdown.replace(/::notesDatabase\{[^}\r\n]*\}/g, ''), icon, font, coverData };
        const view = projectSharedView(databaseConfig(note), JSON.parse(share.policy), store.children(note.id));
        return view ? { title, icon, font, coverData, view } : undefined;
      });
    },
  };
}

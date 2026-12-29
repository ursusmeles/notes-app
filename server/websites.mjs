import { createHash, randomBytes } from 'node:crypto';
import { readDatabaseData } from '../shared/databaseRows.mjs';
import { validDatabase } from '../shared/notebookArchive.mjs';
import { RequestError } from './store.mjs';
import { availableParent, importWebsite, projectWebsite } from './websiteContent.mjs';
import { blogPages, importBlog, projectBlog } from './websiteBlog.mjs';
import { reviewCopy } from './websiteReview.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const quietTime = 30_000;

export function websites(db, useStore, transaction) {
  // Keep the fixed page IDs and opt-in blog collections outside editable files.
  db.exec(`CREATE TABLE IF NOT EXISTS websites (
    notebook_id TEXT NOT NULL REFERENCES notebooks(id), parent_id TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE, mapping TEXT NOT NULL, automatic INTEGER NOT NULL,
    published TEXT, published_at INTEGER, candidate TEXT, ready_at INTEGER,
    PRIMARY KEY (notebook_id, parent_id)
  )`);
  const find = db.prepare(`SELECT * FROM websites WHERE notebook_id=? AND (parent_id=? OR
    EXISTS (SELECT 1 FROM json_each(mapping, '$.pages') WHERE json_extract(value, '$.noteId')=?))`);
  const byCode = db.prepare('SELECT * FROM websites WHERE code=?');
  const forBook = db.prepare(`SELECT parent_id, code FROM websites WHERE notebook_id=? AND
    (automatic=1 OR json_extract(mapping, '$.kind')='blog')`);
  const blogRoot = db.prepare(`SELECT * FROM websites WHERE notebook_id=? AND parent_id=? AND json_extract(mapping, '$.kind')='blog'`);
  const due = db.prepare('SELECT * FROM websites WHERE ready_at<=?');
  const insert = db.prepare('INSERT INTO websites(notebook_id,parent_id,code,mapping,automatic) VALUES(?,?,?,?,?)');
  const remove = db.prepare('DELETE FROM websites WHERE code=?');
  const update = db.prepare(`UPDATE websites SET automatic=?,published=?,published_at=?,candidate=?,ready_at=? WHERE code=?`);

  function refresh(store, row, action, background = false) {
    const mapping = JSON.parse(row.mapping);
    const blog = mapping.kind === 'blog';
    const now = Date.now();
    const previous = blog && row.published ? JSON.parse(row.published) : [];
    const projection = blog ? projectBlog(store, row.parent_id, mapping, previous, now)
      : projectWebsite(store, row.parent_id, mapping);
    const { pages, details, hidden } = projection;
    let comparison;
    if (action?.action === 'compare' || action?.action === 'pull') {
      comparison = reviewCopy(store, row, mapping, projection, action);
      if (action.action === 'pull') return refresh(store, row);
    }
    const issues = details.map(detail => detail.title);
    const automatic = action?.action === 'automatic' ? action.enabled : !!row.automatic;
    const publish = action?.action === 'publish';
    if (publish && issues.length) throw new RequestError(422, 'Invalid website copy');
    const content = issues.length ? null : JSON.stringify(pages);
    let { published, published_at: updatedAt } = row;
    // Withdraw a post on uncheck, move or archive even if updates are paused
    // or another article is invalid. Never publish its unsaved draft instead.
    if (!hidden && previous.length) {
      const kept = previous.filter(record => projection.checked.has(record.noteId));
      if (kept.length !== previous.length) {
        published = JSON.stringify(kept);
        updatedAt = now;
      }
    }
    let candidate = null, readyAt = null;
    if (content !== null && content !== published) {
      if (automatic) {
        candidate = digest(content);
        readyAt = row.candidate === candidate ? row.ready_at : now + quietTime;
      }
      if (publish || (readyAt !== null && readyAt <= now)) {
        published = content;
        updatedAt = now;
        candidate = readyAt = null;
      }
    }
    if (!comparison && (candidate !== row.candidate || readyAt !== row.ready_at || automatic !== !!row.automatic || published !== row.published)) {
      update.run(Number(automatic), published, updatedAt, candidate, readyAt, row.code);
    }
    if (background) return;
    const records = !hidden && published ? JSON.parse(published) : undefined;
    const payload = blog ? { posts: records?.map(record => record.post) } : { pages: records };
    return {
      feed: records ? { version: 1, updatedAt, ...payload } : undefined,
      status: { connected: true, code: row.code, parentId: row.parent_id, name: mapping.name, origin: mapping.origin,
        ...(comparison && { comparison }), copyRevision: content && digest(content), automatic, updatedAt, pending: !!issues.length || content !== published, issues, details,
        ...(blog && { kind: 'blog', checked: projection.checked.size, drafts: projection.drafts }),
        pages: blog ? blogPages(mapping, records ?? []) : mapping.pages.map(({ id, path, title, language }) => ({ id, path, title, language })) },
    };
  }

  function connect(book, store, id, action) {
    if (typeof action.automatic !== 'boolean') throw new RequestError(400, 'Invalid mode');
    const parent = store.note(id);
    if (!parent || parent.archivedAt !== null) throw new RequestError(404, 'Note is unavailable');
    let valid = false;
    try { valid = !parent.databaseData || validDatabase(parent.databaseData); } catch { /* reject invalid metadata */ }
    if (!valid || readDatabaseData(parent).config || !availableParent(store, parent) || store.children(id).length) {
      throw new RequestError(409, 'Choose a note without a database or children');
    }
    const importer = action.action === 'connectBlog' ? importBlog : importWebsite;
    const { root, rows, mapping } = importer(parent, action.manifest, action.language);
    const code = randomBytes(16).toString('hex');
    insert.run(book.id, id, code, JSON.stringify(mapping), Number(action.automatic));
    const changes = [{ id, base: digest(JSON.stringify(parent)), note: root },
      ...rows.map(note => ({ id: note.id, base: null, note }))];
    store.sync({ ...store.info(), changes }, true, true, true);
    return refresh(store, byCode.get(code), action.automatic ? { action: 'publish' } : undefined).status;
  }

  function observe(row) {
    return useStore({ id: row.notebook_id }, store => refresh(store, row));
  }

  return {
    manage(book, id, action) {
      return transaction(() => {
        let row = find.get(book.id, id, id);
        if (!row) {
          const parent = useStore(book, store => store.note(id)?.parentId);
          if (parent) row = blogRoot.get(book.id, parent);
        }
        if (!row && action === undefined) return { connected: false };
        if (!row && ['connect', 'connectBlog'].includes(action?.action)) return useStore(book, store => connect(book, store, id, action));
        if (!row || (action !== undefined && action?.code !== row.code)) throw new RequestError(409, 'Connection changed');
        if (action?.action === 'disconnect') {
          remove.run(row.code);
          return { connected: false };
        }
        if (action !== undefined && !['publish', 'compare', 'pull'].includes(action.action) &&
            !(action.action === 'automatic' && typeof action.enabled === 'boolean')) {
          throw new RequestError(400, 'Invalid website action');
        }
        return useStore(book, store => refresh(store, row, action).status);
      });
    },
    // Re-read committed rows, never publish an incoming delta or a conflict copy.
    synced(book, store, committed) {
      const sites = forBook.all(book.id);
      if (!sites.length) return;
      // Only direct children feed the website, but moving a page out or
      // archiving any ancestor can withdraw content immediately.
      const parents = new Set();
      if (committed) for (const { note, previousParentId } of committed.values()) {
        if (previousParentId) parents.add(previousParentId);
        if (note?.parentId) parents.add(note.parentId);
      }
      function affected(root) {
        if (!committed || parents.has(root)) return true;
        const visited = new Set();
        for (let id = root; id && !visited.has(id); id = store.parentId(id)) {
          if (committed.has(id)) return true;
          visited.add(id);
        }
        return false;
      }
      for (const site of sites) {
        if (affected(site.parent_id)) refresh(store, byCode.get(site.code), undefined, true);
      }
    },
    publishDue() {
      for (const row of due.all(Date.now())) observe(row);
    },
    publicSite(code) {
      const row = byCode.get(code);
      return row && observe(row).feed;
    },
  };
}

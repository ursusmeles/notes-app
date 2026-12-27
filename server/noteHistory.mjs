// SQLite owns both current notes and these rows. All journal writes are part
// of the same transaction as the corresponding note and workspace revision.
const recent = 16;
const checkpoints = 16;
const checkpointMs = 10 * 60_000;
const byteBudget = 8 * 1024 * 1024;
const devices = 8;

export function noteHistory(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS note_versions (
      seq INTEGER PRIMARY KEY, entry TEXT NOT NULL, hash TEXT NOT NULL,
      saved_at INTEGER NOT NULL, bytes INTEGER NOT NULL, body TEXT NOT NULL,
      first_rev INTEGER NOT NULL, last_rev INTEGER NOT NULL, visible INTEGER NOT NULL DEFAULT 1,
      UNIQUE(entry,hash)
    );
    -- Retention runs on every autosave. Read only the small index records,
    -- never the overflow pages of every retained Markdown body.
    CREATE INDEX IF NOT EXISTS versions_for_retention
      ON note_versions(entry,seq,saved_at,bytes,first_rev,last_rev,visible);
    DROP INDEX IF EXISTS versions_by_entry;
    CREATE TABLE IF NOT EXISTS sync_cursors (
      seq INTEGER PRIMARY KEY, device TEXT NOT NULL UNIQUE, confirmed INTEGER NOT NULL, offered INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_receipts (
      seq INTEGER PRIMARY KEY, entry TEXT NOT NULL, series TEXT NOT NULL, submission TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL, fork TEXT, fork_hash TEXT, updated_at INTEGER,
      source_hash TEXT, source_body TEXT
    );
    CREATE INDEX IF NOT EXISTS receipts_by_entry ON sync_receipts(entry,seq);
    CREATE INDEX IF NOT EXISTS receipts_by_series ON sync_receipts(series,updated_at,seq);
  `);

  // A note was current from its last change through the revision immediately
  // before replacement. Match that interval to small per-workspace cursors
  // instead of writing a copy of every note for every polling device.
  const cursors = db.prepare('SELECT confirmed,offered FROM sync_cursors');
  const cursor = db.prepare('SELECT confirmed,offered FROM sync_cursors WHERE device=?');
  const observe = db.prepare('INSERT OR REPLACE INTO sync_cursors(device,confirmed,offered) VALUES(?,?,?)');
  const evict = db.prepare('DELETE FROM sync_cursors WHERE seq IN (SELECT seq FROM sync_cursors ORDER BY seq DESC LIMIT -1 OFFSET ?)');
  const add = db.prepare(`INSERT OR REPLACE INTO note_versions(entry,hash,saved_at,bytes,body,first_rev,last_rev)
    VALUES(?,?,?,?,?,COALESCE((SELECT rev FROM entry_revisions WHERE id=?),0),?)`);
  const sizes = db.prepare('SELECT seq,saved_at,bytes,first_rev,last_rev,visible FROM note_versions WHERE entry=? ORDER BY seq DESC');
  const hide = db.prepare('UPDATE note_versions SET visible=0 WHERE seq=?');
  const prune = db.prepare('DELETE FROM note_versions WHERE entry=? AND seq IN (SELECT value FROM json_each(?))');
  const purge = db.prepare('DELETE FROM note_versions WHERE entry=?');
  const list = db.prepare(`SELECT hash, saved_at AS savedAt, json_extract(body,'$.updatedAt') AS updatedAt,
    json_extract(body,'$.title') AS title FROM note_versions WHERE entry=? AND visible=1 ORDER BY seq DESC`);
  const version = db.prepare('SELECT body FROM note_versions WHERE entry=? AND hash=? AND visible>=?');

  // A retry can arrive after another edit, or after the copy was deleted.
  // A merged edit has one extra base: the exact text the writer had sent
  // before the reply was lost. Keep at most eight such bases per note.
  const lookup = db.prepare('SELECT status, fork FROM sync_receipts WHERE submission=?');
  const latest = db.prepare(`SELECT fork, fork_hash AS hash, updated_at AS updatedAt,
    source_hash AS sourceHash, source_body AS sourceBody FROM sync_receipts
    WHERE series=? AND (fork_hash IS NOT NULL OR source_hash IS NOT NULL)
    ORDER BY updated_at DESC, seq DESC LIMIT 1`);
  const record = db.prepare(`INSERT INTO sync_receipts(entry,series,submission,status,fork,fork_hash,updated_at,source_hash,source_body)
    VALUES(?,?,?,?,?,?,?,?,?)`);
  const clearSources = db.prepare('UPDATE sync_receipts SET source_body=NULL WHERE entry=? AND source_body IS NOT NULL');
  const trimSources = db.prepare(`UPDATE sync_receipts SET source_body=NULL WHERE seq IN (
    SELECT seq FROM sync_receipts WHERE entry=? AND source_body IS NOT NULL ORDER BY seq DESC LIMIT -1 OFFSET 8)`);
  const expire = db.prepare(`DELETE FROM sync_receipts WHERE entry=? AND seq <=
    (SELECT seq FROM sync_receipts WHERE entry=? ORDER BY seq DESC LIMIT 1 OFFSET 128)`);

  return {
    history: id => list.all(id),
    version(id, hash, visibleOnly = false) {
      const row = version.get(id, hash, Number(visibleOnly));
      return row && JSON.parse(row.body);
    },
    observe(device, confirmed, offered) {
      const previous = cursor.get(device);
      if (previous?.confirmed === confirmed && previous.offered === offered) return;
      observe.run(device, confirmed, offered);
      evict.run(devices);
    },
    revisions() {
      // The response may be lost, or the device may go offline immediately
      // after receiving it. Both revisions are plausible editing bases.
      const revisions = new Set();
      for (const { confirmed, offered } of cursors.all()) {
        revisions.add(confirmed);
        revisions.add(offered);
      }
      return [...revisions];
    },
    forget(id) {
      purge.run(id);
      clearSources.run(id);
    },
    remember(id, previous, revision, revisions) {
      add.run(id, previous.hash, Date.now(), Buffer.byteLength(previous.body), previous.body, id, revision);
      const rows = sizes.all(id);
      // Keep every recent base for live editing. Further back retain the
      // *first* snapshot of each interval so a burst doesn't evict its base.
      const older = new Map();
      for (const row of rows.slice(recent)) if (row.visible) older.set(Math.floor(row.saved_at / checkpointMs), row.seq);
      const retain = new Set([...older.values()].slice(0, checkpoints));
      const remove = [];
      let bytes = 0, pinnedBytes = 0;
      for (const [i, row] of rows.entries()) {
        // Always allow one undo, even for an image-heavy note.
        if (row.visible && (i === 0 || ((i < recent || retain.has(row.seq)) && bytes + row.bytes <= byteBudget))) {
          bytes += row.bytes;
        } else if (pinnedBytes + row.bytes <= byteBudget &&
            revisions.some(rev => row.first_rev <= rev && rev <= row.last_rev)) {
          pinnedBytes += row.bytes;
          if (row.visible) hide.run(row.seq);
        } else remove.push(row.seq);
      }
      if (remove.length) prune.run(id, JSON.stringify(remove));
    },
    receipt: submission => lookup.get(submission),
    latest: series => latest.get(series),
    acknowledge({ id, series, submission, status, fork, forkHash, updatedAt, incoming }) {
      const source = status === 'merged' ? incoming.body : null;
      const body = source && Buffer.byteLength(source) <= 1024 * 1024 ? source : null;
      record.run(id, series, submission, status, fork ?? null, forkHash ?? null, updatedAt ?? null,
        fork ? null : incoming.hash, body);
      if (body) trimSources.run(id);
      expire.run(id, id);
    },
  };
}

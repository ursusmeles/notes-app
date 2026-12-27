import { validDatabase } from './notebookArchive.mjs';

export const mergeTextLimit = 8 * 1024 * 1024;

// A refusal is preferable to silently dropping an edit. null and undefined are
// both legitimate field values, so keep conflicts distinct until the public API.
const conflict = Symbol('conflict');
const pick = (base, local, remote) => local === remote || local === base ? remote : remote === base ? local : conflict;
const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

// Find edits in base coordinates. Strip shared ends before computing a longest
// common subsequence. Limit the *total* work across both sides and all lines.
function edits(base, next, budget, splitLines) {
  let left = 0, right = base.length, end = next.length;
  while (left < right && left < end && base[left] === next[left]) left++;
  while (right > left && end > left && base[right - 1] === next[end - 1]) { right--; end--; }
  const changes = [];
  function replace(from, to, start, stop) {
    // Adjacent checklist edits on one device can overlap only some of the rows
    // edited on the other. Compare the individual rows in an aligned run.
    if (splitLines && to - from === stop - start) {
      for (let i = from; i < to; i++) changes.push({ from: i, to: i + 1, items: [next[start + i - from]] });
    } else changes.push({ from, to, items: next.slice(start, stop) });
  }
  if (left === right || left === end) {
    if (right !== end) replace(left, right, left, end);
    return changes;
  }
  const width = end - left + 1;
  const cells = (right - left + 1) * width;
  if ((budget.cells -= cells) < 0) return null;
  const lengths = new Uint16Array(cells);
  for (let i = right - 1; i >= left; i--) {
    for (let j = end - 1; j >= left; j--) {
      const k = (i - left) * width + j - left;
      lengths[k] = base[i] === next[j] ? lengths[k + width + 1] + 1 : Math.max(lengths[k + 1], lengths[k + width]);
    }
  }
  let i = left, j = left;
  while (i < right || j < end) {
    if (i < right && j < end && base[i] === next[j]) { i++; j++; continue; }
    const from = i, start = j;
    while (i < right && j < end && base[i] !== next[j]) {
      const k = (i - left) * width + j - left;
      if (lengths[k + width] >= lengths[k + 1]) i++;
      else j++;
    }
    if (i === right) j = end;
    if (j === end) i = right;
    replace(from, i, start, j);
  }
  return changes;
}

function combine(base, local, remote, budget, mode) {
  if (equal(base, local) || equal(local, remote)) return remote;
  if (equal(base, remote)) return local;
  const a = edits(base, local, budget, mode === 'lines');
  const b = edits(base, remote, budget, mode === 'lines');
  if (!a || !b) return null;
  const changes = [...b, ...a].sort((x, y) => x.from - y.from || x.to - y.to);
  const out = [];
  let previous, cursor = 0;
  for (const change of changes) {
    const { from, to, items } = change;
    // Removing a word and extending it at either edge can otherwise leave
    // only the extension behind (e.g. "one" -> "" vs "one two" -> " two").
    if (mode === 'words' && previous && from === cursor &&
        ((!previous.items.length && from === to) || (previous.from === previous.to && !items.length))) return null;
    if (previous && from === previous.from && to === previous.to) {
      if (equal(items, previous.items)) continue;
      if (mode === 'lines' && to === from + 1 && items.length === 1 && previous.items.length === 1) {
        const words = [base[from], previous.items[0], items[0]];
        if (words.some(line => line.length > 65536)) return null;
        const tokens = words.map(line => line.match(/\s+|\S+/gu) ?? []);
        const merged = combine(...tokens, budget, 'words');
        if (!merged) return null;
        out[out.length - 1] = merged.join('');
        continue;
      }
      // A pair of new fields can share a slot. Text insertions at the same
      // offset have no stable identity and need the collaborative editor.
      if (mode !== 'ids' || from !== to) return null;
    }
    if (from < cursor) return null;
    for (; cursor < from; cursor++) out.push(base[cursor]);
    for (const item of items) out.push(item);
    cursor = to;
    previous = change;
  }
  for (; cursor < base.length; cursor++) out.push(base[cursor]);
  return out;
}

function mergeString(base, local, remote, budget) {
  const versions = [base, local, remote];
  if (!versions.every(v => typeof v === 'string')) return null;
  const winner = pick(base, local, remote);
  if (winner !== conflict) return winner;
  if (versions.some(v => v.length > mergeTextLimit)) return null;
  const lines = versions.map(v => v.split('\n', 32769));
  if (lines.some(v => v.length > 32768)) return null;
  return combine(...lines, budget, 'lines')?.join('\n') ?? null;
}

export function mergeText(base, local, remote) {
  return mergeString(base, local, remote, { cells: 2_000_000 });
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (obj, key) => Object.hasOwn(obj, key) ? obj[key] : undefined;

// Merge database cells by property key, and views, options and columns by ID.
// Never match array entries by index: a concurrent reorder would edit the
// wrong column. A deletion racing an edit is a conflict, not a deletion.
function mergeJson(base, local, remote, budget, depth = 0) {
  if (depth > 16) return conflict;
  const before = JSON.stringify(base), incoming = JSON.stringify(local), accepted = JSON.stringify(remote);
  if (incoming === accepted || incoming === before) return remote;
  if (accepted === before) return local;
  if (record(local) && record(remote) && (base === undefined || record(base))) {
    const result = Object.create(null);
    const keys = new Set([...Object.keys(remote), ...Object.keys(local)]);
    for (const key of keys) {
      const value = mergeJson(own(base ?? {}, key), own(local, key), own(remote, key), budget, depth + 1);
      if (value === conflict) return conflict;
      if (value !== undefined) result[key] = value;
    }
    return result;
  }
  const arrays = [base ?? [], local, remote];
  if (!arrays.every(list => Array.isArray(list) && list.every(v => record(v) && typeof v.id === 'string'))) return conflict;
  const ids = arrays.map(list => list.map(v => v.id));
  const maps = arrays.map(list => new Map(list.map(v => [v.id, v])));
  if (maps.some((map, i) => map.size !== arrays[i].length)) return conflict;
  const order = combine(...ids, budget, 'ids');
  if (!order || new Set(order).size !== order.length) return conflict;
  const merged = new Map();
  for (const id of new Set(ids.flat())) {
    const [old, a, b] = maps.map(map => map.get(id));
    if (!old && a && b && JSON.stringify(a) !== JSON.stringify(b)) return conflict;
    const value = mergeJson(old, a, b, budget, depth + 1);
    if (value === conflict) return conflict;
    if (value !== undefined) merged.set(id, value);
  }
  if (merged.size !== order.length || order.some(id => !merged.has(id))) return conflict;
  return order.map(id => merged.get(id));
}

function mergeDatabase(base, local, remote, budget) {
  const winner = pick(base, local, remote);
  if (winner !== conflict) return winner;
  if (local === undefined || remote === undefined) return conflict;
  try {
    const data = [base ?? '{}', local, remote];
    if (data.some(s => s.length > 1024 * 1024)) return conflict;
    const values = data.map(s => JSON.parse(s));
    if (!values.every(record)) return conflict;
    const merged = mergeJson(...values, budget);
    if (merged === conflict) return conflict;
    const encoded = JSON.stringify(merged);
    return validDatabase(encoded) ? encoded : conflict;
  } catch { return conflict; }
}

export function mergeNotes(base, local, remote) {
  if (!base || !local || !remote || base.partial || local.partial || remote.partial ||
      base.id !== local.id || base.id !== remote.id) return null;
  const budget = { cells: 2_000_000 };
  const field = key => pick(base[key], local[key], remote[key]);
  const text = key => mergeString(base[key], local[key], remote[key], budget);
  const note = { id: base.id, title: text('title'), markdown: text('markdown'), icon: field('icon'), font: field('font'),
    parentId: field('parentId'), position: field('position'), updatedAt: remote.updatedAt, archivedAt: field('archivedAt') };
  if (note.title === null || note.markdown === null || Object.values(note).includes(conflict)) return null;
  const database = mergeDatabase(base.databaseData, local.databaseData, remote.databaseData, budget);
  const cover = field('coverData');
  if (database === conflict || cover === conflict) return null;
  if (database !== undefined) note.databaseData = database;
  if (cover !== undefined) note.coverData = cover;
  // A replay of already accepted content must not advance the revision.
  const same = other => Object.keys(note).every(k => k === 'updatedAt' || note[k] === other[k]) &&
    database === other.databaseData && cover === other.coverData;
  if (!same(remote)) {
    note.updatedAt = same(local) ? local.updatedAt : Math.min(Number.MAX_SAFE_INTEGER,
      Math.max(base.updatedAt, local.updatedAt, remote.updatedAt) + 1);
  }
  return note;
}

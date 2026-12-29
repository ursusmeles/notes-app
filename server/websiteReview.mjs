import { createHash } from 'node:crypto';
import { readDatabaseData } from '../shared/databaseRows.mjs';
import { parseWebsiteManifest } from '../shared/websiteManifest.mjs';
import { blogRow } from './websiteBlog.mjs';
import { prefix, readPage } from './websiteContent.mjs';
import { RequestError } from './store.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function requireMatch(ok) {
  if (!ok) throw new RequestError(422, 'Incompatible website copy');
}

function comparePages(store, root, mapping, pages, manifest, add) {
  const schema = readDatabaseData(root).config;
  requireMatch(manifest.pages.length === mapping.pages.length);
  for (const [i, page] of mapping.pages.entries()) {
    const incoming = manifest.pages.find(p => p.id === page.id);
    requireMatch(incoming && incoming.path === page.path && incoming.language === page.language &&
      incoming.blocks.length === page.blocks.length && incoming.fields.length === page.fields.length);
    const note = store.note(page.noteId);
    const data = JSON.parse(note.databaseData || '{}');
    const remote = { ...note };
    const label = { title: page.title, language: page.language };
    for (const field of page.fields) {
      const match = incoming.fields.find(f => f.key === field.key);
      requireMatch(match && match.value.length <= field.max);
      const id = 'web-' + field.key;
      data.values[id] = match.value;
      add({ ...label, kind: 'field', label: field.label, before: pages[i].fields[field.key], after: match.value },
        () => setValue(note, id, match.value));
    }
    remote.databaseData = JSON.stringify(data);
    remote.markdown = page.blocks.map(({ key, type, max }, index) => {
      const block = incoming.blocks[index];
      requireMatch(block.key === key && block.type === type && block.text.length <= max);
      const line = prefix[type] + block.text;
      add({ ...label, kind: 'block', label: key, before: pages[i].blocks[key], after: block.text }, () => {
        // Keep all untouched Markdown and its original blank lines.
        const offset = note.markdown.length - note.markdown.trimStart().length;
        const parts = note.markdown.trim().split(/(\r?\n(?:[ \t]*\r?\n)+)/);
        parts[2 * index] = line;
        note.markdown = note.markdown.slice(0, offset) + parts.join('') + note.markdown.slice(note.markdown.trimEnd().length);
        return note;
      });
      return line;
    }).join('\n\n');
    const { content } = readPage(page, remote, schema);
    requireMatch(content && incoming.fields.every(f => content.fields[f.key] === f.value) &&
      incoming.blocks.every(b => content.blocks[b.key] === b.text));
  }
}

function setValue(note, key, value) {
  const data = JSON.parse(note.databaseData);
  data.values[key] = value;
  note.databaseData = JSON.stringify(data);
  return note;
}

const postKey = post => post.language + '/' + post.slug;
function compareBlog(store, root, mapping, pages, manifest, add) {
  const blog = manifest.blog;
  requireMatch(blog && blog.languages.length === mapping.languages.length &&
    blog.languages.every(lang => mapping.languages.includes(lang)) &&
    blog.covers.length === mapping.covers.length && blog.covers.every(c => mapping.covers.includes(c.id)));
  const live = new Map(blog.posts.map(p => [postKey(p), p]));
  const children = store.children(root.id);
  const known = new Set(children.map(note => {
    const v = readDatabaseData(note).values;
    return (v?.['blog-language'] || mapping.languages[0]) + '/' + v?.['blog-slug'];
  }));
  for (const { noteId, post } of pages) {
    const other = live.get(postKey(post));
    const label = { title: post.title, language: post.language };
    if (!other) {
      add({ ...label, kind: 'local', before: post.slug, after: '' });
      continue;
    }
    live.delete(postKey(post));
    const note = store.note(noteId);
    for (const key of ['title', 'intro', 'markdown', 'date', 'cover']) {
      add({ ...label, kind: key, before: post[key], after: other[key] }, () => {
        if (key === 'title' || key === 'markdown') note[key] = other[key];
        else setValue(note, 'blog-' + key, other[key] || null);
        // Keep generated values stable when pulling only a title or a body.
        const v = readDatabaseData(note).values;
        if (key === 'title' && !v['blog-slug']) setValue(note, 'blog-slug', post.slug);
        if (key === 'markdown' && !v['blog-intro']) setValue(note, 'blog-intro', post.intro);
        return note;
      });
    }
  }
  let position = children.reduce((max, n) => Math.max(max, n.position), -1);
  for (const [key, post] of live) {
    const existing = known.has(key);
    add({ title: post.title, language: post.language, kind: existing ? 'draft' : 'new',
      before: '', after: [post.slug, post.date, post.cover, post.intro, post.markdown].filter(Boolean).join('\n\n') },
    existing ? undefined : () => blogRow(root.id, post, ++position, Date.now(), false));
  }
}

// Rebuild the plan from trusted note IDs on every request. Only the displayed
// differences and their indexes cross the wire, never arbitrary write targets.
export function reviewCopy(store, row, mapping, projection, action) {
  let manifest;
  try { manifest = parseWebsiteManifest(action.manifest); } catch { throw new RequestError(400, 'Invalid manifest'); }
  requireMatch(manifest.origin === mapping.origin && !projection.hidden && !projection.details.length);
  const root = store.note(row.parent_id);
  const differences = [], edits = [];
  function add(diff, edit) {
    if (diff.before === diff.after) return;
    differences.push(diff);
    edits.push(edit);
  }
  const compare = mapping.kind === 'blog' ? compareBlog : comparePages;
  compare(store, root, mapping, projection.pages, manifest, add);
  const revision = hash([row.code, projection.pages, differences]);
  if (action.action === 'compare') return { differences, revision };

  if (action.revision !== revision) throw new RequestError(409, 'Review expired');
  const selected = action.selected;
  if (!Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length ||
      !selected.every(i => Number.isInteger(i) && edits[i])) throw new RequestError(400, 'Invalid selection');
  const updates = new Map();
  for (const index of selected) {
    const note = edits[index]();
    updates.set(note.id, note);
  }
  const changes = Array.from(updates.values(), note => {
    const old = store.note(note.id);
    return { id: note.id, base: old ? hash(old) : null, note: { ...note, updatedAt: Date.now() } };
  });
  store.sync({ ...store.info(), changes }, true, true, true);
}

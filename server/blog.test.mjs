import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { validDatabase } from '../shared/notebookArchive.mjs';
import { openNotebooks } from './notebooks.mjs';
import { openStore } from './store.mjs';

const seed = { slug: 'oferta', language: 'pl', title: 'Oferta', intro: 'Co robimy',
  date: '2026-01-02', cover: 'offer', markdown: 'Pierwszy akapit.\n\nDrugi akapit.' };

function connect(automatic = true) {
  return { action: 'connectBlog', automatic, language: 'en', manifest: {
    version: 1, name: 'Example', origin: 'https://example.org',
    pages: [{ id: 'home', title: 'Homepage', path: '/pl/', language: 'pl', fields: [],
      blocks: [{ key: 'hero', type: 'h1', text: 'Fixed homepage copy', max: 60 }] }],
    blog: { languages: ['pl', 'en'], covers: [{ id: 'offer', label: 'Offer' }], posts: [{ ...seed }] },
  } };
}

function note(id, extra = {}) {
  return { id, title: id, markdown: '', icon: null, font: 'sans', parentId: null,
    position: 0, updatedAt: Date.now(), archivedAt: null, ...extra };
}

function post(id, values, extra = {}) {
  return note(id, { parentId: 'blog', title: 'Summer plan', markdown: 'First paragraph.\n\nSecond paragraph.',
    databaseData: JSON.stringify({ values }), ...extra });
}

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-05T12:00:00Z') });
  const directory = mkdtempSync(join(tmpdir(), 'notes-blog-'));
  const legacy = openStore(join(directory, 'notes.sqlite'));
  const catalog = openNotebooks(directory, legacy);
  t.after(() => {
    catalog.close();
    legacy.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const owner = catalog.replaceCreationKey();
  function notebook(name) {
    const book = catalog.create({ name }, owner);
    const use = fn => catalog.useStore(book, fn);
    const write = (...notes) => use(store => {
      const committed = new Map();
      store.sync({ ...store.info(), changes: notes.map(next => {
        const previous = store.note(next.id);
        const base = previous ? createHash('sha256').update(JSON.stringify(previous)).digest('hex') : null;
        return { id: next.id, base, note: next };
      }) }, true, true, true, 'editor', committed);
      if (committed.size) catalog.websites.synced(book, store, committed);
    });
    write(note('blog', { markdown: 'Private planning notes' }));
    return { write, use, manage: (action, id = 'blog') => catalog.websites.manage(book, id, action) };
  }
  return { ...notebook('First'), notebook, feed: code => catalog.websites.publicSite(code),
    tick(ms) { t.mock.timers.tick(ms); catalog.websites.publishDue(); } };
}

test('blog review matches language and slug, imports new articles as drafts and protects existing drafts', t => {
  const { use, write, manage, feed } = fixture(t);
  const { code } = manage(connect());
  const live = feed(code);
  const check = { action: 'compare', code, manifest: connect().manifest };
  assert.deepEqual(manage(check).comparison.differences, []);
  const draft = post('draft', { 'blog-language': 'en', 'blog-slug': 'private', 'blog-published': false });
  write(draft);
  const posts = check.manifest.blog.posts;
  posts[0].title = 'New title';
  posts[0].markdown = 'Updated article';
  posts.push({ ...seed, language: 'en', title: 'Offer' }, { ...seed, language: 'en', slug: 'private' });
  const { revision, differences } = manage(check).comparison;
  assert.deepEqual(differences.map(d => d.kind), ['title', 'markdown', 'new', 'draft']);
  assert.ok(!JSON.stringify(differences).includes(draft.markdown));
  const pull = { ...check, action: 'pull', revision, selected: [1, 2] };
  assert.throws(() => manage({ ...pull, selected: [1, 3] }), { status: 400 });
  manage(pull);
  const rows = use(s => s.children('blog'));
  assert.equal(rows.length, 3);
  assert.deepEqual(use(s => s.note('draft')), draft);
  const imported = rows.find(row => row.title === 'Offer');
  assert.equal(JSON.parse(imported.databaseData).values['blog-published'], false);
  assert.equal(rows.find(row => row.title === seed.title).markdown, 'Updated article');
  assert.deepEqual(feed(code), live);
  assert.deepEqual(manage(check).comparison.differences.map(d => d.kind), ['title', 'draft', 'draft']);
  check.manifest.blog.posts = [];
  const left = manage(check).comparison;
  assert.equal(left.differences[0].kind, 'local');
  assert.throws(() => manage({ ...pull, revision: left.revision, selected: [0] }), { status: 400 });
  assert.equal(use(s => s.children('blog')).length, 3);
});

test('autosaves skip unrelated blogs but refresh on ancestor changes and moves in both directions', t => {
  const { write, use, manage } = fixture(t);
  manage(connect());
  const [article] = use(store => store.children('blog'));
  const folder = note('folder');
  write(folder, { ...use(store => store.note('blog')), parentId: folder.id });
  const read = use(store => t.mock.method(store, 'note'));
  function refreshed(next) {
    read.mock.resetCalls();
    write(next);
    return read.mock.calls.some(call => call.arguments[0] === 'blog');
  }
  assert.equal(refreshed(note('private', { parentId: folder.id })), false);
  assert.equal(refreshed({ ...article, parentId: null }), true);
  assert.equal(refreshed(article), true);
  assert.equal(refreshed(article), false);
  assert.equal(refreshed({ ...folder, archivedAt: 123 }), true);
  assert.equal(refreshed(folder), true);
});

test('blog connection imports posts independently of fixed pages and other notebooks', t => {
  const { write, use, manage, notebook, feed } = fixture(t);
  const status = manage(connect());
  assert.equal(status.kind, 'blog');
  assert.equal(status.checked, 1);
  assert.equal(status.drafts, 0);
  assert.equal(status.pages.length, 1);
  const root = use(store => store.note('blog'));
  assert.ok(validDatabase(root.databaseData));
  assert.equal(root.markdown, 'Private planning notes');
  const properties = JSON.parse(root.databaseData).config.properties;
  assert.equal(properties.find(p => p.id === 'blog-published').type, 'checkbox');
  assert.equal(properties.find(p => p.id === 'blog-language').type, 'status');
  const rows = use(store => store.children('blog'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].markdown, seed.markdown);
  assert.equal(JSON.parse(rows[0].databaseData).values['blog-published'], true);
  const other = notebook('Second');
  other.write(post(rows[0].id, { 'blog-published': true }, { markdown: 'Other notebook' }));
  assert.equal(other.manage().connected, false);
  assert.throws(() => other.manage({ action: 'publish', code: status.code }), { status: 409 });

  write(note('pages'));
  const fixed = manage({ action: 'connect', automatic: true, manifest: connect().manifest }, 'pages');
  assert.notEqual(fixed.code, status.code);
  assert.equal(feed(fixed.code).pages[0].blocks.hero, 'Fixed homepage copy');
  assert.equal(feed(fixed.code).posts, undefined);
  const live = feed(status.code);
  assert.ok(Number.isSafeInteger(live.updatedAt));
  assert.deepEqual(live, { version: 1, updatedAt: live.updatedAt, posts: [seed] });
});

test('manual publication requires a checked direct child and derives missing post metadata', t => {
  const { manage, write, feed } = fixture(t);
  const { code } = manage(connect(false));
  const publish = () => manage({ action: 'publish', code });
  const row = post('story', { 'blog-published': true, private: 'Internal feedback' });
  write(row, post('draft', { 'blog-published': false }, { markdown: 'Private draft' }),
    post('unchecked', {}, { markdown: 'No checkbox' }),
    post('child', { 'blog-published': true }, { parentId: row.id }),
    post('archived', { 'blog-published': true }, { archivedAt: Date.now() }));
  assert.ok(feed(code) == null);
  const status = publish();
  assert.equal(status.checked, 2);
  assert.equal(status.drafts, 2);
  assert.equal(status.pages.length, 2);
  const live = feed(code);
  assert.equal(live.posts.length, 2);
  const story = live.posts.find(item => item.slug === 'summer-plan');
  assert.equal(story.language, 'pl');
  assert.equal(story.date, '2026-03-05');
  assert.equal(story.title, row.title);
  assert.equal(story.markdown, row.markdown);
  assert.match(story.intro, /^First paragraph/);
  assert.doesNotMatch(JSON.stringify(live), /Internal feedback|Private draft|No checkbox|blog-published/);
  for (const edit of [post('story', { 'blog-published': false }), { ...row, parentId: null }, { ...row, archivedAt: Date.now() }]) {
    write(edit);
    publish();
    assert.deepEqual(feed(code).posts, [seed]);
    write(row);
    publish();
    assert.equal(feed(code).posts.length, 2);
  }
});

test('blog validates language-scoped slugs and prevents private links and HTML from replacing good copy', t => {
  const { manage, write, feed } = fixture(t);
  const { code } = manage(connect(false));
  const publish = () => manage({ action: 'publish', code });
  const values = { 'blog-published': true, 'blog-language': 'en', 'blog-slug': seed.slug };
  write(post('translation', values));
  publish();
  const live = feed(code);
  assert.deepEqual(live.posts.map(p => p.language).sort(), ['en', 'pl']);
  for (const invalid of [
    post('translation', { ...values, 'blog-language': 'pl' }),
    post('translation', values, { markdown: '[Private](notes://note/secret)' }),
    post('translation', values, { markdown: '<strong>HTML</strong>' }),
  ]) {
    write(invalid);
    assert.throws(publish, { status: 422 });
    assert.deepEqual(feed(code), live);
  }
});

test('blog scheduler debounces edits for 30 seconds and cancels pending publication when paused', t => {
  const { use, write, manage, feed, tick } = fixture(t);
  const { code } = manage(connect());
  const [row] = use(store => store.children('blog'));
  const edit = title => write({ ...row, title, updatedAt: Date.now() });
  const title = () => feed(code).posts[0].title;
  edit('Draft revision');
  tick(20_000);
  edit('Final revision');
  tick(29_999);
  assert.equal(title(), seed.title);
  tick(1);
  assert.equal(title(), 'Final revision');
  edit('Paused');
  manage({ action: 'automatic', code, enabled: false });
  tick(60_000);
  assert.equal(title(), 'Final revision');
  assert.equal(manage().pending, true);
  manage({ action: 'publish', code });
  assert.equal(title(), 'Paused');
});

test('published links and dates survive edits, empty drafts and erroneous siblings', t => {
  const { write, manage, feed, tick, use } = fixture(t);
  const { code } = manage(connect());
  const first = post('story', { 'blog-published': true }, { title: 'Żółty ślad' });
  write(first);
  tick(30_000);
  const original = feed(code).posts.find(p => p.slug === 'zolty-slad');
  assert.equal(original.date, '2026-03-05');
  assert.equal(manage(undefined, 'story').code, code);
  tick(86_400_000);
  write({ ...first, title: 'New heading' });
  tick(30_000);
  assert.deepEqual(feed(code).posts.find(p => p.slug === original.slug), { ...original, title: 'New heading' });
  write(post('unsafe', { 'blog-published': true }, { markdown: '<iframe>' }),
    post('string', { 'blog-published': 'true' }), post('empty', {}, { markdown: '' }));
  assert.equal(manage().issues.length, 1);
  manage({ action: 'automatic', enabled: false, code });
  write(post('story', { 'blog-published': false }));
  assert.deepEqual(feed(code).posts, [seed]);
  const root = use(store => store.note('blog'));
  write({ ...root, archivedAt: Date.now() });
  assert.equal(feed(code), undefined);
});

test('article import accepts named covers and rejects invalid feeds before creating any rows', t => {
  const { manage, use } = fixture(t);
  for (const change of [
    blog => blog.posts.push({ ...seed }),
    blog => { blog.posts[0].slug = 'first/post'; },
    blog => { blog.posts[0].date = '2026-02-31'; },
    blog => { blog.posts[0].cover = 'unknown'; },
    blog => { blog.posts[0].language = 'de'; },
    blog => { blog.posts[0].markdown = '![image](notes://file/id)'; },
  ]) {
    const action = connect();
    change(action.manifest.blog);
    assert.throws(() => manage(action), { status: 400 });
    assert.equal(use(store => store.children('blog')).length, 0);
  }
  const action = connect();
  action.manifest.blog.covers.push({ id: 'prototype', label: 'Prototype' });
  action.manifest.blog.posts[0].cover = 'prototype';
  action.manifest.blog.posts[0].markdown = '## Heading\n\n- Point one\n- Point two\n\n> Quote';
  assert.equal(manage(action).pages[0].path, '/pl/#post-oferta');
});

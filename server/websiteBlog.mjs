import { randomUUID } from 'node:crypto';
import { readDatabaseData } from '../shared/databaseRows.mjs';
import { parseWebsiteManifest, validArticleBody, validArticleDate, validArticleText, validSlug } from '../shared/websiteManifest.mjs';
import { RequestError } from './store.mjs';
import { availableParent } from './websiteContent.mjs';

export function importBlog(parent, raw, language) {
  let manifest;
  try { manifest = parseWebsiteManifest(raw); } catch { /* handled below */ }
  if (!manifest?.blog) throw new RequestError(400, 'Invalid blog');
  const { name, origin, blog: { languages, covers, posts, directAnchors } } = manifest;
  const en = language === 'en';
  const properties = [
    { id: 'blog-published', name: en ? 'Publish' : 'Publikuj', type: 'checkbox' },
    { id: 'blog-language', name: en ? 'Language' : 'Język', type: 'status', defaultStatus: languages[0],
      options: languages.map((id, i) => ({ id, label: id.toUpperCase(), color: i % 2 ? 'purple' : 'blue' })) },
    { id: 'blog-date', name: en ? 'Date' : 'Data', type: 'date' },
    { id: 'blog-intro', name: en ? 'Intro' : 'Wstęp', type: 'text' },
    { id: 'blog-slug', name: 'Slug', type: 'text' },
  ];
  if (covers.length) properties.push({ id: 'blog-cover', name: en ? 'Cover' : 'Okładka', type: 'status',
    options: covers.map(option => ({ ...option, color: 'neutral' })) });
  const columns = [
    { id: 'title', hidden: false, width: 320 }, { id: 'icon', hidden: true, width: 64 },
    ...properties.map(({ id }, index) => ({ id, hidden: index > 2, width: [112,112,160][index] ?? 224 })),
  ];
  const views = [{ id: 'posts', type: 'table', name: en ? 'Posts' : 'Wpisy', columns,
    sorts: [], filters: [], filterJoin: 'all' }];
  const updatedAt = Date.now();
  const data = parent.databaseData ? JSON.parse(parent.databaseData) : {};
  const root = { ...parent, updatedAt,
    databaseData: JSON.stringify({ ...data, config: { enabled: true, properties, views } }) };
  const rows = posts.map((post, position) => blogRow(parent.id, post, position, updatedAt, true));
  const paths = Object.fromEntries(languages.map(code =>
    [code, manifest.pages.find(page => page.language === code)?.path ?? '/']));
  return { root, rows, mapping: { kind: 'blog', name, origin, languages, paths, directAnchors,
    covers: covers.map(c => c.id), properties: properties.map(({ id, type, name }) => ({ id, type, name })) } };
}

export function blogRow(parentId, post, position, updatedAt, published) {
  const values = { 'blog-published': published, 'blog-language': post.language, 'blog-date': post.date,
    'blog-intro': post.intro, 'blog-slug': post.slug };
  if (post.cover) values['blog-cover'] = post.cover;
  return { id: randomUUID(), parentId, title: post.title, markdown: post.markdown,
    position, archivedAt: null, updatedAt, icon: null, font: 'sans', databaseData: JSON.stringify({ values }) };
}

function slugFrom(title) {
  return title.toLowerCase().replaceAll('ł', 'l').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-|-$/g, '');
}

function excerpt(markdown) {
  const first = markdown.split('\n').find(line => line && !line.startsWith('#')) || markdown.split('\n')[0];
  const plain = first.replace(/^(?:#{2,3} |[-*] |\d+\. |> )/, '').trim();
  return plain.length <= 200 ? plain : plain.slice(0, 199).replace(/\s+\S*$/, '') + '…';
}

function article(note, values, mapping, prior, today) {
  const title = note.title.trim();
  const markdown = note.markdown.replace(/\r\n?/g, '\n').trim();
  const language = values['blog-language'] ?? mapping.languages[0];
  const cover = values['blog-cover'] ?? '';
  const slug = values['blog-slug'] || prior?.slug || slugFrom(title);
  const date = values['blog-date'] || prior?.date || today;
  const field = (id, max) => ({ reason: 'field', label: mapping.properties.find(p => p.id === id)?.name ?? id, max });
  if (!validArticleText(title, 180)) return field('title', 180);
  if (!mapping.languages.includes(language)) return field('blog-language');
  if (cover !== '' && !mapping.covers.includes(cover)) return field('blog-cover');
  if (!validSlug(slug)) return field('blog-slug', 80);
  if (!validArticleDate(date)) return field('blog-date');
  if (!validArticleBody(markdown)) return { reason: 'article', max: 40000 };
  const intro = values['blog-intro'] || excerpt(markdown);
  if (!validArticleText(intro, 600)) return field('blog-intro', 600);
  return { post: { slug, language, title, intro, date, cover, markdown } };
}

export function blogPages(mapping, records) {
  return records.map(({ post: { language, title, slug } }) => {
    const anchor = mapping.directAnchors.includes(slug) ? slug : 'post-' + slug;
    return { language, title, id: language + '/' + slug, path: mapping.paths[language] + '#' + anchor };
  });
}

export function projectBlog(store, parentId, mapping, previous, now) {
  const root = store.note(parentId);
  const config = root && readDatabaseData(root).config;
  const checked = new Set(), pages = [], details = [];
  let drafts = 0;
  if (!config?.enabled || !availableParent(store, root) ||
      !mapping.properties.every(p => config.properties.some(f => f?.id === p.id && f.type === p.type))) {
    return { hidden: true, details: [{ title: mapping.name, reason: 'unavailable' }], pages, checked, drafts };
  }
  const last = new Map(previous.map(entry => [entry.noteId, entry.post]));
  const day = new Date(now).toISOString().slice(0, 10);
  const slugs = new Set();
  for (const note of store.children(parentId)) {
    const { values, template, config: nested } = readDatabaseData(note);
    if (note.archivedAt !== null || template || nested?.enabled) continue;
    if (values?.['blog-published'] !== true) { drafts++; continue; }
    checked.add(note.id);
    if (checked.size > 100) {
      if (checked.size === 101) details.push({ title: mapping.name, reason: 'limit' });
      continue;
    }
    const result = article(note, values, mapping, last.get(note.id), day);
    if (!result.post) { details.push({ title: note.title, ...result }); continue; }
    const { post } = result;
    const key = post.language + '/' + post.slug;
    if (slugs.has(key)) details.push({ title: note.title, reason: 'duplicate' });
    else {
      slugs.add(key);
      // The private ID keeps generated dates and slugs stable across edits.
      // Only the post object may be included in the public response.
      pages.push({ noteId: note.id, post });
    }
  }
  pages.sort((a, b) => b.post.date.localeCompare(a.post.date) || a.noteId.localeCompare(b.noteId));
  return { pages, checked, drafts, details, hidden: false };
}

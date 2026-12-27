// Only declarative copy slots cross the boundary. Never store selectors, scripts or fetch targets.
function check(ok) {
  if (!ok) throw new TypeError('Invalid Notes website manifest');
}

function identifier(value) {
  check(typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(value) &&
    !['constructor', 'prototype'].includes(value));
  return value;
}

function text(value, limit) {
  check(typeof value === 'string' && value.trim() && value.length <= limit && !/[\u0000-\u001f\u007f<>]/.test(value));
  return value.trim();
}

function slot({ key, max }) {
  check(Number.isInteger(max) && max > 0 && max <= 4000);
  return { key: identifier(key), max };
}

export function parseWebsiteManifest(raw) {
  check(raw?.version === 1 && Array.isArray(raw.pages) && raw.pages.length > 0 && raw.pages.length <= 50);
  const name = text(raw.name, 120);
  const origin = text(raw.origin, 300);
  const url = new URL(origin);
  check(url.protocol === 'https:' && url.origin === origin);
  const ids = new Set(), paths = new Set();
  const columns = new Map(), labels = new Map();
  const pages = raw.pages.map(page => {
    const id = identifier(page.id);
    const path = text(page.path, 500);
    const language = text(page.language, 35);
    check(/^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(language) && /^\/(?!\/)/.test(path) &&
      !/[\\?#\s]/.test(path) && new URL(path, origin).href === origin + path);
    check(!ids.has(id) && !paths.has(path));
    ids.add(id);
    paths.add(path);
    check(Array.isArray(page.fields) && page.fields.length <= 20 &&
      Array.isArray(page.blocks) && page.blocks.length && page.blocks.length <= 100);
    const fields = page.fields.map(field => {
      const { key, max } = slot(field);
      const label = text(field.label, 80);
      check((!columns.has(key) || columns.get(key) === label) && (!labels.has(label) || labels.get(label) === key));
      columns.set(key, label);
      labels.set(label, key);
      return { key, max, label, value: text(field.value, max) };
    });
    const blocks = page.blocks.map(block => {
      const { key, max } = slot(block);
      check(['h1', 'h2', 'h3', 'p'].includes(block.type));
      return { key, max, type: block.type, text: text(block.text, max) };
    });
    check(columns.size <= 20 && [fields, blocks].every(list => new Set(list.map(s => s.key)).size === list.length));
    return { id, path, title: text(page.title, 180), language, fields, blocks };
  });
  const manifest = { version: 1, name, origin, pages };
  if (raw.blog !== undefined) manifest.blog = parseBlog(raw.blog);
  return manifest;
}

// Blog entries are data, never templates. Validate the same plain Markdown
// subset on import and on each subsequent publication.
export function validArticleText(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max &&
    !/[<>\u0000-\u001f\u007f]|notes:|(?:file|data|javascript):\/\/|!\[|\]\(|\[\[|:::|::[a-z]+\{|\x60|__|\*\*|~~/i.test(value);
}

export function validArticleBody(markdown) {
  if (typeof markdown !== 'string' || markdown.length > 40000 || !markdown.trim()) return false;
  return markdown.split('\n').every(line => {
    const content = line.trim();
    if (!content) return true;
    if (/^(?:#(?!##? )|---|~~~|[-*] \[[ xX]\]|!\[|\[\^|[+*>]{2})/.test(content)) return false;
    return validArticleText(content.replace(/^(?:#{2,3} |[-*] |\d+\. |> )/, ''), 40000);
  });
}

export function validArticleDate(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value + 'T');
}

export function validSlug(value) {
  return typeof value === 'string' && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function parseBlog(blog) {
  const { languages, covers, posts, directAnchors = [] } = blog;
  check(Array.isArray(languages) && languages.length && languages.length <= 20 &&
    languages.every(code => typeof code === 'string' && /^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(code)) &&
    new Set(languages.map(code => code.toLowerCase())).size === languages.length);
  check(Array.isArray(covers) && covers.length <= 32);
  const options = covers.map(c => {
    // Unlike public field keys, option IDs are only compared as string values.
    check(typeof c.id === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(c.id));
    return { id: c.id, label: text(c.label, 80) };
  });
  check(new Set(options.map(c => c.id)).size === options.length && new Set(options.map(c => c.label)).size === options.length);
  check(Array.isArray(directAnchors) && directAnchors.length <= 100 && directAnchors.every(s => validSlug(s) && !s.startsWith('post-')));
  check(Array.isArray(posts) && posts.length <= 100);
  const seen = new Set();
  const articles = posts.map(post => {
    const { slug, language, title, intro, date, cover, markdown } = post;
    const key = language + '/' + slug;
    check(languages.includes(language) && validSlug(slug) && !seen.has(key) && validArticleDate(date));
    check(validArticleText(title, 180) && validArticleText(intro, 600) && validArticleBody(markdown));
    check(cover === '' || options.some(option => option.id === cover));
    seen.add(key);
    return { slug, language, title, intro, date, cover, markdown };
  });
  return { languages, covers: options, directAnchors, posts: articles };
}

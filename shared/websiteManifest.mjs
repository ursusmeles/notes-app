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
  return { version: 1, name, origin, pages };
}

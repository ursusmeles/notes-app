// Android through 1.4 uses sync v3. Its property renderer requires an icon
// for every field type. Keep a projection on the wire only, never on disk.
const hidden = field => ['relation', 'rollup', 'progress'].includes(field?.type);
const fallback = view => ['gallery', 'timeline'].includes(view?.type);

function parse(value) {
  if (!value) return;
  try { return JSON.parse(value); } catch { return; }
}

export function legacyDatabase(value) {
  if (!value || !/relation|rollup|progress|gallery|timeline/.test(value)) return value;
  const data = parse(value);
  let changed = false;
  function hideFields(parent, key) {
    if (!Array.isArray(parent?.[key]) || !parent[key].some(hidden)) return;
    parent[key] = parent[key].filter(field => !hidden(field));
    changed = true;
  }
  hideFields(data, 'fields');
  hideFields(data?.config, 'properties');
  if (Array.isArray(data?.config?.views)) {
    for (const view of data.config.views) if (fallback(view)) {
      view.type = 'table';
      changed = true;
    }
  }
  return changed ? JSON.stringify(data) : value;
}

// Merge only after matching the base hash of the projection. Unrelated text,
// cover and title edits preserve every byte of the current database settings.
export function restoreDatabase(original, projected, incoming) {
  if (original === projected) return incoming;
  if (incoming === projected || incoming === undefined) return original;
  const before = parse(original);
  const next = parse(incoming);
  if (!next || typeof next !== 'object' || Array.isArray(next)) return original;
  function restoreFields(old, parent, key) {
    if (!Array.isArray(old) || !old.some(hidden)) return;
    const ids = new Set(old.filter(hidden).map(field => field.id));
    const visible = Array.isArray(parent[key]) ? parent[key].filter(field => !ids.has(field?.id)) : [];
    old.forEach((field, index) => { if (hidden(field)) visible.splice(index, 0, field); });
    parent[key] = visible;
  }
  restoreFields(before.fields, next, 'fields');
  if (before.config) {
    if (!Array.isArray(next.config?.properties) || !Array.isArray(next.config?.views)) {
      next.config = before.config;
    } else {
      restoreFields(before.config.properties, next.config, 'properties');
      const views = new Map((Array.isArray(before.config.views) ? before.config.views : [])
        .filter(fallback).map(view => [view.id, view]));
      for (const view of next.config.views) {
        const previous = views.get(view?.id);
        if (previous && view.type === 'table') view.type = previous.type;
      }
    }
  }
  return JSON.stringify(next);
}

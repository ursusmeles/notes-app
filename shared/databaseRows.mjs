import { calculateFormula, validFormula } from './databaseFormula.mjs';

export const compareNotes = (first, second) => first.position - second.position || second.updatedAt - first.updatedAt || first.id.localeCompare(second.id);

const builtIns = [{ id: 'icon', name: 'Ikona', type: 'icon' }, { id: 'title', name: 'Tytuł', type: 'title' }];

export const columnSizes = { xs: 64, s: 112, m: 160, l: 224, xl: 320 };

const defaultSizes = {
  icon: 'xs', title: 'l', text: 'l', number: 's', currency: 'm', tags: 'm', date: 'm', url: 'l', checkbox: 'xs', status: 'm', formula: 's',
  relation: 'l', rollup: 's', progress: 'm',
};


export function readDatabaseData(note) {
  if (!note.databaseData) return {};
  try {
    const data = JSON.parse(note.databaseData);
    if (!data || typeof data !== 'object') return {};
    const { config, values, fields, template, files } = data;
    const usable = config && Array.isArray(config.properties) && Array.isArray(config.views) && config.views.length ? config : undefined;
    const isStoredFormula = (property) => property?.type === 'number' && validFormula(property.formula);
    return {
      config: usable?.properties.some(isStoredFormula) ? {
        ...usable, properties: usable.properties.map(property => isStoredFormula(property) ? { ...property, type: 'formula' } : property),
      } : usable,
      values: values && typeof values === 'object' && !Array.isArray(values) ? values : undefined,
      fields: Array.isArray(fields) ? fields.filter(field => field && typeof field.id === 'string' && typeof field.name === 'string') : undefined,
      template: template === true || undefined,
      files: Array.isArray(files) ? files : undefined,
    };
  } catch { return {}; }
}


export function readCell({ note, values }, property) {
  if (property.type === 'title') return note.title;
  if (property.type === 'icon') return note.icon;
  const value = values[property.id];
  if (property.type === 'checkbox') return value === true;
  if (property.type === 'progress') return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
  if (property.type === 'relation') return Array.isArray(value) ? value : [];
  if (property.type === 'status') return property.options?.some(option => option.id === value) ? value : null;
  if (property.type === 'tags') return Array.isArray(value) ? value.filter(id => property.options?.some(option => option.id === id)) : null;
  return value ?? null;
}

export function supportsColumnSummary(property) {
  return property.type === 'number' || property.type === 'currency' || property.type === 'formula' ||
    property.type === 'rollup' && property.aggregate !== 'percent';
}

export function sumColumn(rows, property) {
  let total = 0;
  let hasValue = false;
  for (const row of rows) {
    const value = readCell(row, property);
    if (!Number.isFinite(value)) continue;
    total += value;
    hasValue = true;
  }
  if (!hasValue || !Number.isFinite(total)) return null;
  return Math.abs(total) < 1e15 ? Number(total.toPrecision(15)) : total;
}

// Rebuild once per active notebook snapshot. Links are stable entry IDs, never
// copies of another database's labels or values in the source note.
export function indexRelations(notes) {
  const sources = new Map();
  for (const note of notes) {
    if (note.archivedAt != null || !note.databaseData?.includes('"config"')) continue;
    const { config } = readDatabaseData(note);
    if (!config?.enabled) continue;
    sources.set(note.id, { note, config, entries: new Map(), rows: new Map() });
  }
  if (sources.size) for (const note of notes) {
    if (note.archivedAt == null) sources.get(note.parentId)?.entries.set(note.id, note);
  }
  return sources;
}

function resolveRollup(field, relation, ids, sources) {
  if (relation?.type !== 'relation' || !Array.isArray(ids)) return null;
  const source = sources?.get(relation.databaseId);
  if (!source) return null;
  const aggregate = field.aggregate;
  if (aggregate === 'count') return ids.length;
  const target = source.config.properties.find(p => p.id === field.targetId);
  const checkbox = aggregate === 'checked' || aggregate === 'percent';
  // Never recursively evaluate other rollups, including indirect cycles.
  if (!target || !(checkbox ? target.type === 'checkbox' :
      ['number', 'currency', 'progress', 'formula'].includes(target.type))) return null;

  let total = 0, count = 0, least = Infinity, most = -Infinity;
  for (const id of ids) {
    if (!source.rows.has(id)) source.rows.set(id, localRow(source.entries.get(id), source.config.properties));
    const value = readCell(source.rows.get(id), target);
    const number = checkbox ? Number(value) : value;
    if (!Number.isFinite(number)) continue;
    count++;
    total += number;
    least = Math.min(least, number);
    most = Math.max(most, number);
  }
  if (!count) return aggregate === 'checked' ? 0 : null;
  if (aggregate === 'min') return least;
  if (aggregate === 'max') return most;
  if (aggregate === 'average') total /= count;
  else if (aggregate === 'percent') total = total / count * 100;
  else if (aggregate !== 'sum' && aggregate !== 'checked') return null;
  return Number.isFinite(total) ? Number(total.toPrecision(15)) : null;
}

function localRow(note, properties) {
  const values = readDatabaseData(note).values ?? {};
  const formulas = properties.filter(property => property.type === 'formula');
  if (!formulas.length) return { note, values };
  const numericFields = new Set(properties.filter(property =>
    property.type === 'number' || property.type === 'currency' || property.type === 'progress').map(property => property.id));
  const calculated = { ...values };
  for (const { id, formula } of formulas) {
    calculated[id] = calculateFormula(formula, field => numericFields.has(field) ? values[field] : null);
  }
  return { note, values: calculated };
}

export function rowWithFormulas(note, properties, sources) {
  const row = localRow(note, properties);
  // Drop unavailable targets from presentation only. Restoring an archived
  // entry restores its connection without modifying any referring notes.
  for (const field of properties) {
    if (field.type !== 'relation') continue;
    const entries = sources?.get(field.databaseId)?.entries;
    const ids = row.values[field.id];
    row.values[field.id] = Array.isArray(ids) && entries ? [...new Set(ids.filter(id => entries.has(id)))] : [];
  }
  for (const field of properties) {
    if (field.type !== 'rollup') continue;
    const relation = properties.find(p => p.id === field.relationId);
    row.values[field.id] = resolveRollup(field, relation, row.values[field.relationId], sources);
  }
  return row;
}

export function databaseProperties(config) { return [...builtIns, ...config.properties]; }

export function listCheckbox(view, properties) {
  return properties.find(property => property.type === 'checkbox' && property.id === view.checkboxId)
    ?? properties.find(property => property.type === 'checkbox');
}

export function calendarDate(view, properties) {
  return properties.find(property => property.type === 'date' && property.id === view.dateId)
    ?? properties.find(property => property.type === 'date');
}


export function viewColumns(view, properties) {
  const resolved = new Set(properties.map(({ id }) => id));
  const stored = view.columns.filter(column => resolved.has(column.id));
  const included = new Set(stored.map(({ id }) => id));
  return [...stored, ...properties.filter(({ id }) => !included.has(id)).map(({ id, type }) => ({
    id, hidden: (view.type === 'list' && type === 'icon') || (['calendar', 'timeline', 'gallery'].includes(view.type) && type !== 'title' && type !== 'icon'),
    width: columnSizes[defaultSizes[type]],
  }))];
}


const collator = new Intl.Collator('pl-PL', { numeric: true, sensitivity: 'base' });

const isEmpty = (value) => value === null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length);

function comparable(value, property, sources) {
  if (property.type === 'relation' && Array.isArray(value)) {
    const entries = sources?.get(property.databaseId)?.entries;
    return value.map(id => entries?.get(id)?.title ?? '').join(', ');
  }
  if (property.type === 'checkbox') return Number(value === true);
  if (property.type === 'status') return property.options?.findIndex(option => option.id === value) ?? -1;
  if (Array.isArray(value)) {
    return property.options?.map((option, index) => value.includes(option.id) ? String(index).padStart(6, '0') : '')
      .filter(Boolean).join(',') ?? '';
  }
  return value ?? '';
}

function compare(first, second, property, sources) {
  const left = comparable(first, property, sources);
  const right = comparable(second, property, sources);
  return typeof left === 'number' && typeof right === 'number' ? left - right
    : collator.compare(String(left), String(right));
}

function matches(value, { op, value: expected }, property) {
  if (op === 'empty') return isEmpty(value);
  if (op === 'filled') return !isEmpty(value);
  if (op === 'contains' || op === 'excludes') {
    const includes = Array.isArray(value) ? value.includes(String(expected)) :
      String(value ?? '').toLocaleLowerCase('pl-PL').includes(String(expected).toLocaleLowerCase('pl-PL'));
    return op === 'contains' ? includes : !includes;
  }
  if (isEmpty(value)) return op === 'ne';
  const sample = property.type === 'date' && typeof value === 'string' && typeof expected === 'string' && expected.length === 10
    ? value.slice(0, 10) : value;
  const result = compare(sample, expected, property);
  switch (op) {
    case 'eq': return result === 0;
    case 'ne': return result !== 0;
    case 'gt': return result > 0;
    case 'gte': return result >= 0;
    case 'lt': return result < 0;
    case 'lte': return result <= 0;
  }
}

export function viewRows(notes, properties, view, sources) {
  const indexed = new Map(properties.map(property => [property.id, property]));
  const filters = view.filters.flatMap(rule => {
    const property = indexed.get(rule.property);
    return property && (rule.op === 'empty' || rule.op === 'filled' || !isEmpty(rule.value)) ? [{ rule, property }] : [];
  });
  const sorts = view.sorts.flatMap(({ property: id, direction }) => {
    const property = indexed.get(id);
    return property ? [{ direction, property }] : [];
  });
  const checkbox = view.type === 'list' && !sorts.length ? listCheckbox(view, properties) : undefined;
  if (checkbox) sorts.push({ direction: 'asc', property: checkbox });
  return notes.map(note => rowWithFormulas(note, properties, sources)).filter(row => {
    if (!filters.length) return true;
    const test = ({ rule, property }) => matches(readCell(row, property), rule, property);
    return view.filterJoin === 'any' ? filters.some(test) : filters.every(test);
  }).sort((a, b) => {
    for (const { direction, property } of sorts) {
      const first = readCell(a, property);
      const second = readCell(b, property);
      if (isEmpty(first) !== isEmpty(second)) return isEmpty(first) ? 1 : -1;
      const result = compare(first, second, property, sources);
      if (result !== 0) return direction === 'asc' ? result : -result;
    }
    return compareNotes(a.note, b.note);
  });
}

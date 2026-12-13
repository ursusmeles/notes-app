import { calendarDate, databaseProperties, listCheckbox, readCell, viewColumns, viewRows } from './databaseRows.mjs';

const privateField = field => field.type === 'relation' || field.type === 'rollup';

export function usesPrivateFilter(view, properties) {
  return view.filters.some(rule => properties.some(field => field.id === rule.property && privateField(field)));
}

export function shareViewFields(view, properties) {
  const date = view.type === 'calendar' ? calendarDate(view, properties) : undefined;
  const checkbox = view.type === 'list' ? listCheckbox(view, properties) : undefined;
  // The legacy read-only board renders statuses. Don't add a different
  // hidden status property when the local board groups by another field.
  const group = view.type === 'board' ? properties.find(p => p.type === 'status' && (!view.groupBy || p.id === view.groupBy)) : undefined;
  const required = new Set(['title', date?.id, checkbox?.id, group?.id]);
  const excluded = new Set(properties.filter(privateField).map(field => field.id));
  const fields = viewColumns(view, properties).filter(column => !excluded.has(column.id) && (!column.hidden || required.has(column.id)));
  return { fields, dateId: date?.id, checkboxId: checkbox?.id, groupBy: group?.id };
}

export function makeSharedView(config, view) {
  const properties = databaseProperties(config);
  const { fields, dateId, checkboxId, groupBy } = shareViewFields(view, properties);
  return {
    viewId: view.id, type: view.type, fields, dateId, checkboxId, groupBy,
    sorts: view.sorts, filters: view.filters, filterJoin: view.filterJoin,
    types: Object.fromEntries(properties.map(p => [p.id, p.type])),
  };
}

function publicValue(value) {
  return typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value) ||
    (Array.isArray(value) && value.every(item => typeof item === 'string')) ? value : null;
}

export function projectSharedView(config, share, entries) {
  const current = config?.enabled && config.views.find(view => view.id === share.viewId);
  if (!current || current.type !== share.type) return;
  const properties = databaseProperties(config);
  const indexed = new Map(properties.map(p => [p.id, p]));
  const missing = id => !indexed.has(id) || privateField(indexed.get(id)) || indexed.get(id).type !== share.types[id];
  if ([share.dateId, share.checkboxId, share.groupBy].some(id => id && missing(id)) ||
    share.filters.some(({ property, op, value }) => {
      if (missing(property)) return true;
      const field = indexed.get(property);
      return (field.type === 'status' || field.type === 'tags') && !['empty', 'filled'].includes(op) &&
        typeof value === 'string' && value.trim() && !field.options?.some(option => option.id === value);
    })) return;

  const fields = share.fields.filter(column => !missing(column.id)).map(column => {
    const { id, name, type, options, currency, dateFormat, display } = indexed.get(column.id);
    return {
      width: column.width, mobileMin: column.mobileMin === true || undefined,
      property: { id, name, type, options: options?.map(({ id, label, color }) => ({ id, label, color })), currency, dateFormat, display },
    };
  });
  const view = { ...share, sorts: share.sorts.filter(({ property }) => !missing(property)) };
  const rows = viewRows(entries.filter(note => note.archivedAt === null), properties, view).map(row =>
    fields.map(({ property }) => publicValue(readCell(row, property))));
  return { name: current.name, type: share.type, fields, rows, dateId: share.dateId, checkboxId: share.checkboxId, groupBy: share.groupBy };
}

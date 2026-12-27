import { dateFormatter, locale, t } from './language';
import { maxFormulaDecimalPlaces, type Formula } from '../shared/databaseFormula.mjs';
import { columnSizes, databaseProperties as storedProperties, readDatabaseData } from '../shared/databaseRows.mjs';
import type { Note } from './noteModel';

export { calendarDate, columnSizes, listCheckbox, readCell, readDatabaseData, rowWithFormulas, sumColumn, supportsColumnSummary,
  viewColumns, viewRows } from '../shared/databaseRows.mjs';

export const propertyLabels = {
  title: 'Tytuł', icon: 'Ikona', text: 'Tekst', number: 'Liczba', currency: 'Waluta',
  tags: 'Etykiety', date: 'Data', url: 'Adres URL', checkbox: 'Pole wyboru', status: 'Status', formula: 'Formuła',
  relation: 'Relacja', rollup: 'Podsumowanie relacji', progress: 'Postęp',
} as const;

export const colors = {
  neutral: 'Szary', red: 'Czerwony', orange: 'Pomarańczowy', amber: 'Żółty', green: 'Zielony',
  teal: 'Turkusowy', blue: 'Niebieski', purple: 'Fioletowy', pink: 'Różowy',
} as const;

export const dateFormats = ['dotted', 'short', 'long'] as const;
export const customTypes = ['text', 'number', 'currency', 'tags', 'date', 'url', 'checkbox', 'status', 'formula', 'relation', 'rollup', 'progress'] as const;

export type CustomType = typeof customTypes[number];
export type PropertyType = keyof typeof propertyLabels;
export type Option = { id: string; label: string; color: keyof typeof colors };
export type Value = string | number | boolean | string[] | null;
export type Values = Record<string, Value>;
export type DateFormat = typeof dateFormats[number];
export const aggregateLabels = {
  count: 'Liczba wpisów', sum: 'Suma', average: 'Średnia', min: 'Minimum', max: 'Maksimum',
  checked: 'Liczba zaznaczonych', percent: 'Procent zaznaczonych',
} as const;
export type Aggregate = keyof typeof aggregateLabels;
export type Property = {
  id: string; type: PropertyType; name: string; options?: Option[];
  currency?: string; dateFormat?: DateFormat; defaultStatus?: string; formula?: Formula;
  databaseId?: string; relationId?: string; targetId?: string; aggregate?: Aggregate; display?: 'bar' | 'ring';
};
export type Column = { id: string; hidden: boolean; width: number; auto?: boolean; mobileMin?: boolean; summary?: boolean };
export type SortRule = { id: string; property: string; direction: 'asc' | 'desc' };
export type FilterOp = 'contains' | 'excludes' | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'empty' | 'filled';
export type FilterRule = { id: string; property: string; op: FilterOp; value: Value };
export type View = {
  id: string; name: string; type: 'table' | 'board' | 'list' | 'calendar' | 'gallery' | 'timeline'; columns: Column[];
  groupBy?: string; subGroupBy?: string; checkboxId?: string; dateId?: string; endDateId?: string;
  sorts: SortRule[]; filters: FilterRule[]; filterJoin: 'all' | 'any';
};
export const viewNames: Record<View['type'], string> = { table: 'Tabela', board: 'Tablica', list: 'Lista', calendar: 'Kalendarz', gallery: 'Galeria', timeline: 'Oś czasu' };

export type Database = { enabled: boolean; properties: Property[]; views: View[] };
export type Row = { note: Note; values: Values };
type DatabaseData = ReturnType<typeof readDatabaseData>;

export function propertyLabel(property: Property) {
  return property.id === 'title' ? t("Tytuł") : property.id === 'icon' ? t("Ikona") : property.name;
}

export function databaseProperties(config: Database): Property[] {
  return storedProperties(config).map(property => property.id === 'title' || property.id === 'icon'
    ? { ...property, name: propertyLabel(property) } : property);
}

export function boardGroup(view: View, properties: Property[]) {
  return properties.find(property => property.id === view.groupBy) ??
    properties.find(property => property.type === 'status');
}

export const operators: Record<FilterOp, string> = {
  contains: 'zawiera', excludes: 'nie zawiera', eq: 'jest równe', ne: 'nie jest równe',
  gt: 'większe niż', gte: 'co najmniej', lt: 'mniejsze niż', lte: 'co najwyżej', empty: 'jest puste', filled: 'nie jest puste',
};

export type ColumnSize = keyof typeof columnSizes;
const sizePresets = Object.keys(columnSizes) as ColumnSize[];

export function encodeDatabaseData({ config, ...data }: DatabaseData) {
  // Older clients can still open the database as a table of ordinary numeric fields.
  const stored = config?.properties.some(property => property.type === 'formula') ? {
    ...config, properties: config.properties.map(property => property.type === 'formula' ? { ...property, type: 'number' } : property),
  } : config;
  return JSON.stringify({ config: stored, ...data });
}

export function setDatabaseConfig(note: Note, revise: (config?: Database) => Database | undefined): Note {
  const data = readDatabaseData(note);
  const config = revise(data.config);
  return config === data.config ? note : { ...note, databaseData: encodeDatabaseData({ ...data, config }) };
}

export function setCellValue(note: Note, property: Property, value: Value): Note {
  if (property.type === 'formula' || property.type === 'rollup') return note;
  if (property.type === 'progress' && value !== null &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100)) throw new RangeError('Invalid progress');
  if (property.type === 'relation' && value !== null) {
    if (!Array.isArray(value)) throw new TypeError('Invalid relation');
    value = [...new Set(value)];
  }
  if (property.type === 'title') return note.title === value ? note : { ...note, title: typeof value === 'string' ? value : '' };
  if (property.type === 'icon') return note.icon === value ? note : { ...note, icon: typeof value === 'string' ? value : null };
  const data = readDatabaseData(note);
  const values = { ...data.values };
  if (JSON.stringify(values[property.id] ?? null) === JSON.stringify(value)) return note;
  if (value === null) delete values[property.id];
  else values[property.id] = value;
  return { ...note, databaseData: encodeDatabaseData({ ...data, values }) };
}


export function makeProperty(type: CustomType, name: string): Property {
  const property: Property = { id: crypto.randomUUID(), name, type };
  if (type === 'currency') property.currency = 'PLN';
  if (type === 'rollup') property.aggregate = 'count';
  if (type === 'progress') property.display = 'bar';
  if (type === 'formula') property.formula = { operator: '+', left: 0, right: 0 };
  if (type === 'date') property.dateFormat = 'dotted';
  if (type === 'tags') property.options = [];
  if (type === 'status') {
    const options: Option[] = [
      { id: crypto.randomUUID(), label: 'To Do', color: 'neutral' },
      { id: crypto.randomUUID(), label: 'In Progress', color: 'blue' },
      { id: crypto.randomUUID(), label: 'Done', color: 'green' },
    ];
    property.options = options;
    property.defaultStatus = options[0]?.id;
  }
  return property;
}

export function columnWidth(width: number) { return Math.min(800, Math.max(52, Math.round(width))); }

export function columnSizing(column?: Column, listTitle = false) {
  if (column?.mobileMin) return 'min';
  return (column?.auto ?? (listTitle && (!column || column.width === columnSizes.l))) ? 'auto' : 'fixed';
}

export function columnSize(width: number) {
  return sizePresets.reduce((closest, size) =>
    Math.abs(width - columnSizes[size]) < Math.abs(width - columnSizes[closest]) ? size : closest, 'xs');
}


export function makeView(type: View['type'], name: string, groupBy?: string): View {
  return { id: crypto.randomUUID(), name, type, groupBy, columns: [], sorts: [], filters: [], filterJoin: 'all' };
}

export function toggleDatabase(config?: Database): Database {
  return config ? { ...config, enabled: !config.enabled } : { enabled: true, properties: [], views: [makeView('table', t("Tabela"))] };
}

// A duplicated post, template or filtered view cannot opt a new article into publication.
export function draftValues(values: Values, resetSlug = true) {
  if (!Object.hasOwn(values, 'blog-published') && !Object.hasOwn(values, 'blog-slug')) return values;
  return { ...values, 'blog-published': false, ...(resetSlug && { 'blog-slug': null }) };
}

export function asDraft(note: Note, resetSlug = true) {
  if (!note.databaseData?.includes('"blog-')) return note;
  const data = readDatabaseData(note);
  if (!data.values) return note;
  return { ...note, databaseData: encodeDatabaseData({ ...data, values: draftValues(data.values, resetSlug) }) };
}

export function entryValues(config: Database, group?: { property: string; value: string | null }) {
  const values: Values = {};
  for (const property of config.properties) {
    if (property.type !== 'status') continue;
    const wanted = group?.property === property.id ? group.value : property.defaultStatus;
    if (wanted && property.options?.some(option => option.id === wanted)) values[property.id] = wanted;
  }
  return values;
}

export function moveItem<T>(items: T[], index: number, offset: number): T[] {
  const next = index + offset;
  if (index < 0 || !items[index] || next < 0 || next >= items.length) return items;
  const result = [...items];
  result.splice(next, 0, ...result.splice(index, 1));
  return result;
}

export function filterOperators(type: PropertyType): FilterOp[] {
  if (type === 'number' || type === 'currency' || type === 'formula' || type === 'date' || type === 'progress' || type === 'rollup') return ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'empty', 'filled'];
  if (type === 'tags' || type === 'relation') return ['contains', 'excludes', 'empty', 'filled'];
  if (type === 'checkbox') return ['eq', 'ne'];
  if (type === 'status' || type === 'icon') return ['eq', 'ne', 'empty', 'filled'];
  return ['contains', 'excludes', 'eq', 'ne', 'empty', 'filled'];
}

export function makeFilter(property: Property, id: string = crypto.randomUUID()): FilterRule {
  return { id, property: property.id, op: filterOperators(property.type)[0]!, value: property.type === 'checkbox' ? true : null };
}

const numberFormatters = new Map<string, Intl.NumberFormat>();

export function numberInput(value: number) {
  const text = String(value);
  return locale() === 'pl-PL' ? text.replace('.', ',') : text;
}

export function parseNumber(input: string) {
  const raw = input.trim().replace(/\s/g, '').replace('−', '-');
  if (locale() === 'en-GB' && raw.includes(',') && !/^-?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(raw)) return undefined;
  const clean = locale() === 'pl-PL' ? raw.replace(',', '.') : raw.replaceAll(',', '');
  if (!clean) return null;
  const number = Number(clean);
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean) && Number.isFinite(number) ? number : undefined;
}

export function formatDate(day: string, format: DateFormat = 'dotted') {
  if (format === 'dotted') return day.split('-').reverse().join(locale() === 'pl-PL' ? '.' : '/');
  return dateFormatter({ day: 'numeric', month: format, year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
}

export function formatValue(value: Value, property: Property) {
  if (typeof value === 'number') {
    const tag = locale();
    const currency = property.type === 'currency' ? property.currency ?? 'PLN' : property.type === 'rollup' ? property.currency : null;
    const percent = property.type === 'progress' || property.type === 'rollup' && property.aggregate === 'percent';
    const decimals = property.type === 'formula' && property.formula?.roundUp ? property.formula.decimalPlaces ?? 0 : undefined;
    const maxDecimals = decimals ?? (percent || property.type === 'rollup' ? 2 : maxFormulaDecimalPlaces);
    const id = `${tag}:${currency ?? ''}:${decimals ?? ''}:${maxDecimals}`;
    let formatter = numberFormatters.get(id);
    if (!formatter) {
      formatter = new Intl.NumberFormat(tag, currency ? { style: 'currency', currency } :
        { minimumFractionDigits: decimals, maximumFractionDigits: maxDecimals });
      numberFormatters.set(id, formatter);
    }
    return formatter.format(value) + (percent ? '%' : '');
  }
  if (typeof value !== 'string') return '';
  if (property.type !== 'date' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(value)) return value;
  const [day = '', time] = value.split('T');
  const date = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return value;
  const rendered = formatDate(day, property.dateFormat);
  return time ? `${rendered}, ${time}` : rendered;
}

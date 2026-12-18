import { isQuickEntry } from './QuickEntry';
import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { OptionChip } from './DatabaseCells';
import { useRelations } from './DatabaseRelations';
import { formatValue, readCell, type Property, type Row, type Value } from './databaseModel';
import { locale, t } from './language';
import { NoteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { Button } from './ui';

type Group = {
  id: string;
  label: string;
  property: Property;
  value: Value;
  rows: Row[];
};

function groupLabel(property: Property, value: Value, targets?: Map<string, Note>) {
  if (value === null) return property.type === 'status' ? t('Brak statusu') : t('Bez wartości');
  if (property.type === 'checkbox') return value ? t('Zaznaczone') : t('Niezaznaczone');
  if (property.type === 'relation') {
    const target = targets?.get(String(value));
    return target ? noteTitle(target) : t('Brak dostępu');
  }
  return property.options?.find(option => option.id === value)?.label ?? formatValue(value, property);
}

// A tag or relation can put one entry in several groups. Preserve the view's
// original sort within each group. A date groups by civil day, including timed rows.
function partition(rows: Row[], property: Property, board: boolean, targets?: Map<string, Note>) {
  const groups = new Map<string, Group>();
  function add(value: Value) {
    const id = String(value ?? '');
    let group = groups.get(id);
    if (!group) {
      group = { id, label: groupLabel(property, value, targets), property, value, rows: [] };
      groups.set(id, group);
    }
    return group;
  }
  for (const option of property.options ?? []) add(option.id);
  if (property.type === 'checkbox') { add(false); add(true); }
  for (const row of rows) {
    const value = readCell(row, property);
    if (Array.isArray(value) && value.length) {
      // Multi-value entries can appear several times, but only one title can have focus.
      for (const id of new Set(value)) {
        add(id).rows.push(row);
        if (isQuickEntry(row)) break;
      }
      continue;
    }
    const key = Array.isArray(value) || typeof value === 'string' && !value.trim() ? null
      : property.type === 'date' && typeof value === 'string' ? value.slice(0, 10) : value;
    add(key).rows.push(row);
  }
  if (board && !groups.size) add(null);
  const items = [...groups.values()].filter(group => board || group.rows.length);
  if (!property.options?.length && property.type !== 'checkbox') {
    const collator = new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' });
    items.sort((a, b) => {
      if (!a.id || !b.id) return Number(!a.id) - Number(!b.id);
      if (typeof a.value === 'number' && typeof b.value === 'number') return a.value - b.value;
      return property.type === 'date' ? a.id.localeCompare(b.id) : collator.compare(a.label, b.label);
    });
  }
  return items;
}

export function useRowGroups(rows: Row[], property?: Property, board = false) {
  const targets = useRelations().get(property?.databaseId ?? '')?.entries;
  const [closed, setClosed] = useState(new Set<string>());
  const language = locale();
  const groups = useMemo(() => property ? partition(rows, property, board, targets) : [],
    [rows, property, board, targets, language]);
  return groups.map(group => {
    const key = JSON.stringify([group.property.id, group.id]);
    return {
      ...group, closed: closed.has(key) && !group.rows.some(isQuickEntry),
      toggle: () => setClosed(before => {
        const next = new Set(before);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    };
  });
}

// Keep empty drop targets for small boards. When both axes have many
// distinct values (e.g. dates and titles), render only populated intersections.
export function groupColumns(columns: ReturnType<typeof useRowGroups>, bands: ReturnType<typeof useRowGroups>) {
  const indexes = new Map<Row, number[]>();
  columns.forEach((column, index) => {
    for (const row of column.rows) {
      const current = indexes.get(row);
      if (current) current.push(index);
      else indexes.set(row, [index]);
    }
  });
  const all = columns.map((_, i) => i);
  const maxEmptyLanes = 12;
  return bands.map(band => {
    const groups = new Map<number, Row[]>();
    for (const row of band.rows) {
      for (const index of indexes.get(row) ?? []) {
        const members = groups.get(index);
        if (members) members.push(row);
        else groups.set(index, [row]);
      }
    }
    const keys = columns.length <= maxEmptyLanes ? all : [...groups.keys()].sort((a,b) => a - b);
    return { band, lanes: keys.map(index => ({ ...columns[index]!, rows: groups.get(index) ?? [] })) };
  });
}

// A drop changes only the tag being dragged, not the rest of the selection.
export function groupValue({ property, value }: Group, row?: Row, previous?: string): Value {
  if (property.type === 'formula' || property.type === 'rollup') return null;
  const current = row && readCell(row, property);
  if (property.type === 'tags' || property.type === 'relation') {
    const keep = Array.isArray(current) ? current.filter(id => id !== previous) : [];
    return value == null ? [] : [...new Set([...keep, String(value)])];
  }
  if (property.type === 'date' && value && typeof current === 'string' && current.includes('T')) {
    return String(value) + current.slice(10);
  }
  return value;
}

export function GroupHeader({ group }: { group: ReturnType<typeof useRowGroups>[number] }) {
  const option = group.property.options?.find(item => item.id === group.id);
  return <Button className="db-group-header" aria-expanded={!group.closed}
    aria-label={group.label} title={group.label} onClick={group.toggle}>
    <ChevronRight className="db-group-chevron" size={14} aria-hidden="true"/>
    {option ? <OptionChip option={option} status={group.property.type === 'status'}/> :
      group.property.type === 'icon' && group.id ? <NoteIcon value={group.id} size={16}/> :
      <span className="db-group-label">{group.label}</span>}
    <span className="db-count">{group.rows.length}</span>
  </Button>;
}

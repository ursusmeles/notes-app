import { ArrowUpRight, Search } from 'lucide-react';
import { createContext, useContext, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { indexRelations, type RelationSources } from '../shared/databaseRows.mjs';
import { formatValue, type Property, type Value } from './databaseModel';
import { t } from './language';
import { NoteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { searchQuery } from './searchText';
import { autoFocusOptionalField, Button } from './ui';
import './relations.css';

const empty: RelationSources = new Map();
const Relations = createContext<() => RelationSources>(() => empty);
const OpenEntry = createContext<((id: string) => void) | undefined>(undefined);

export function DatabaseRelations({ notes, children, onOpen }: {
  notes: Note[]; children: ReactNode; onOpen?: (id: string) => void;
}) {
  // Plain notes never pay for an index. Tables and their pickers share a
  // snapshot. Each target row is parsed only when a calculation needs it.
  const index = useMemo(() => {
    let sources: RelationSources | undefined;
    return () => sources ??= indexRelations(notes);
  }, [notes]);
  return <Relations.Provider value={index}><OpenEntry.Provider value={onOpen}>{children}</OpenEntry.Provider></Relations.Provider>;
}

export function useRelations() {
  return useContext(Relations)();
}

export function RelationValue({ property, value }: { property: Property; value: Value }) {
  const entries = useRelations().get(property.databaseId ?? '')?.entries;
  const first = entries && Array.isArray(value) && value.length ? entries.get(value[0]!) : undefined;
  if (!first || !Array.isArray(value)) return null;
  return <span className="db-relation-value" title={noteTitle(first)}>
    <NoteIcon value={first.icon} size={14} />
    <span className="db-ellipsize">{noteTitle(first)}</span>
    {value.length > 1 && <small>+{value.length - 1}</small>}
  </span>;
}

export function RelationPicker({ property, selected, onChange, onClose }: {
  property: Property; selected: string[]; onChange: (selection: string[]) => void; onClose: () => void;
}) {
  const entries = useRelations().get(property.databaseId ?? '')?.entries;
  const open = useContext(OpenEntry);
  const [initial] = useState(() => new Set(selected));
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(80);
  const choices = useMemo(() => Array.from(entries?.values() ?? [])
    .map(note => ({ note, title: noteTitle(note), key: searchQuery(noteTitle(note)) }))
    .sort((a,b) => Number(initial.has(b.note.id)) - Number(initial.has(a.note.id))), [entries, initial]);
  const filter = searchQuery(query);
  const matches = filter ? choices.filter(({ key }) => key.includes(filter)) : choices;
  const active = new Set(selected);
  const dirty = initial.size !== active.size || selected.some(id => !initial.has(id));
  const toggle = (id: string) => onChange(active.has(id) ? selected.filter(value => value !== id) : [...selected, id]);
  if (!entries) return <p className="db-muted">{t("Baza jest niedostępna.")}</p>;
  return <>
    <label className="db-relation-search">
      <Search size={15} aria-hidden="true" />
      <input type="search" autoFocus={autoFocusOptionalField()} aria-label={t("Szukaj wpisów")} placeholder={t("Szukaj...")} value={query}
        onChange={event => { setQuery(event.currentTarget.value); setLimit(80); }}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (matches[0]) { toggle(matches[0].note.id); setQuery(''); }
        }} />
    </label>
    <div className="db-relation-options">
      {matches.slice(0, limit).map(({ note, title }) => <div key={note.id}>
        <label><input type="checkbox" checked={active.has(note.id)} onChange={() => toggle(note.id)} />
          <NoteIcon value={note.icon} size={15} /><span className="db-ellipsize">{title}</span>
        </label>
        {open && !dirty && initial.has(note.id) && <Button className="db-square" aria-label={t("Otwórz: {0}",title)}
          onClick={() => { onClose(); open(note.id); }}><ArrowUpRight size={15} aria-hidden="true" /></Button>}
      </div>)}
      {!matches.length && <p className="db-muted">{t("Brak wyników")}</p>}
      {matches.length > limit && <Button className="db-action" onClick={() => setLimit(limit + 80)}>{t("Pokaż więcej")}</Button>}
    </div>
  </>;
}

export function ProgressValue({ property, value }: { property: Property; value: number }) {
  const text = formatValue(value, property);
  return <span role="meter" aria-label={property.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}
    aria-valuetext={text} className="db-progress" data-complete={value === 100 || undefined} data-display={property.display ?? 'bar'}
    style={{ '--percent': value + '%' } as CSSProperties}>
    <span aria-hidden="true" />{text}
  </span>;
}

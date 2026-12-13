import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { DatabaseDialog } from './DatabaseCells';
import { autoFocusOptionalField, Button } from './ui';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { searchQuery } from './searchText';
import { t } from './language';

type Dismiss = { close: () => void };
export function DestinationDialog({notes,root,choose,close,recent}: Dismiss & {
  notes:Note[];root?:boolean;recent:string[];choose:(note?:Note)=>Promise<void>;
}) {
  const [query,setQuery] = useState('');
  const [busy,pending] = useState(false);
  const [error,setError] = useState(false);
  const [index, highlight] = useState(0);
  const needle = searchQuery(query);
  const byId = useMemo(() => new Map(notes.map(n=>[n.id,n])),[notes]);
  function path(n:Note) {
    const titles:string[] = [];
    let id = n.parentId;
    while (id && titles.length < 5) {
      const parent = byId.get(id);
      if (!parent) break;
      titles.unshift(noteTitle(parent));
      id = parent.parentId;
    }
    return titles.join(' / ');
  }
  const rank = (n: Note) => recent.includes(n.id) ? recent.indexOf(n.id) : recent.length;
  const options: (Note|undefined)[] = notes.filter(n => searchQuery(noteTitle(n)).includes(needle))
    .sort((a,b) => Number(searchQuery(noteTitle(b)).startsWith(needle))-Number(searchQuery(noteTitle(a)).startsWith(needle)) || rank(a)-rank(b) || b.updatedAt-a.updatedAt).slice(0,50);
  if (root && !needle) options.unshift(undefined);
  async function move(note?:Note) {
    if (busy) return;
    pending(true);
    try { await choose(note); close(); }
    catch { setError(true); pending(false); }
  }
  return <DatabaseDialog label={t("Przenieś do…")} onClose={() => {if(!busy)close();}} className="destination-dialog">
    <label className="destination-search"><Search size={16}/><input autoFocus={autoFocusOptionalField()} type="search" value={query} aria-label={t("Szukaj...")}
      placeholder={t("Szukaj...")} onChange={event => {setQuery(event.target.value);highlight(0);}}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || !options.length) return;
        if (event.key === 'Enter') void move(options[index]);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const i = (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
          highlight(i);
          document.querySelectorAll('.destination-list button')[i]?.scrollIntoView({block:'nearest'});
        }
      }}/></label>
    <div className="destination-list">{options.map((n,i) => <Button key={n?.id ?? 'root'} data-active={index===i || undefined}
      disabled={busy} onClick={() => void move(n)}><NoteIcon value={noteIcon(n)} size={16}/>
      <span>{n ? noteTitle(n) : t("Główny poziom notesu")}{n?.parentId && <small>{path(n)}</small>}</span></Button>)}
      {!options.length && <p>{t("Brak wyników.")}</p>}</div>
    {error && <p role="alert">{t("Nie udało się przenieść notatki.")}</p>}
  </DatabaseDialog>;
}

export function NameDialog({initial='',label,save,close}: Dismiss & {initial?:string;label:string; save:(value:string)=>Promise<void>}) {
  const [value,set] = useState(initial);
  const [busy,pending] = useState(false);
  const [error,setError] = useState(false);
  return <DatabaseDialog label={label} onClose={() => {if(!busy)close();}} className="name-dialog">
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy || !value.trim()) return;
      pending(true);
      try { await save(value.trim()); close(); }
      catch { setError(true); pending(false); }
    }}>
      <input autoFocus value={value} aria-label={label} placeholder={label} onFocus={event => event.target.select()} onChange={event => set(event.target.value)}/>
      <Button type="submit" disabled={busy || !value.trim()}>{t("Utwórz")}</Button>
    </form>
    {error && <p role="alert">{t("Nie udało się utworzyć notatki.")}</p>}
  </DatabaseDialog>;
}


export function DailyOptions({notes,templates,value,change,close}:Dismiss & {
  notes:Note[]; templates:Note[];value:{parent:string;template:string};
  change:(next:{parent:string;template:string})=>void;
}) {
  return <DatabaseDialog label={t("Notatki dzienne")} onClose={close}>
    <div className="db-form">
      <label>{t("Notatka nadrzędna")}
        <select value={value.parent} onChange={event => change({...value,parent:event.target.value})}>
          <option value="">{t("Brak")}</option>
          {notes.map(n=><option key={n.id} value={n.id}>{noteTitle(n)}</option>)}
        </select>
      </label>
      <label>{t("Szablon")}
        <select value={value.template} onChange={event => change({...value,template:event.target.value})}>
          <option value="">{t("Brak")}</option>
          {templates.map(n=><option key={n.id} value={n.id}>{noteTitle(n)}</option>)}
        </select>
      </label>
    </div>
  </DatabaseDialog>;
}

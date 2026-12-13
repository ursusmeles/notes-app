import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { EditorView } from '@milkdown/kit/prose/view';
import { DatabaseView } from './DatabaseView';
import { DatabaseDialog } from './DatabaseCells';
import { readDatabaseData, type Database, type Property, type Value, type Values } from './databaseModel';
import { decodeLayout, insertLinkedDatabase, type MountedDatabase } from './linkedView';
import { noteTitle, type Note } from './noteModel';
import { t } from './language';
import { searchQuery } from './searchText';
import { layouts } from './viewOptions';
import { autoFocusOptionalField, Button } from './ui';

export function DatabasePicker({editor,notes,close}:{editor:EditorView;notes:Note[];close:()=>void}) {
  const [query,search] = useState('');
  const sources = useMemo(()=>notes.flatMap(note=>{
    const db = readDatabaseData(note).config;
    return db?.enabled ? db.views.map(view=>({note,view})) : [];
  }),[notes]);
  const options = sources.filter(({note,view})=>searchQuery(noteTitle(note)+' '+view.name).includes(searchQuery(query)));
  function choose(index:number) {
    const item = options[index];
    if (!item || editor.isDestroyed) return;
    insertLinkedDatabase(editor,item.note.id,item.view,noteTitle(item.note));
    close();
  }
  return <DatabaseDialog label={t("Połącz widok bazy")} onClose={close} className="destination-dialog">
    <label className="destination-search"><Search size={16}/>
      <input type="search" autoFocus={autoFocusOptionalField()} aria-label={t("Szukaj...")} placeholder={t("Szukaj...")} value={query} onChange={event=>search(event.target.value)}
        onKeyDown={event=>{ if (event.key==='Enter' && !event.nativeEvent.isComposing) choose(0); }}/>
    </label>
    <div className="destination-list">
      {options.map(({note,view},index)=>{
        const Icon = layouts[view.type];
        return <Button className="db-source-option" key={note.id+':'+view.id} onClick={()=>choose(index)}>
          <Icon size={16}/><span>{noteTitle(note)}</span><small>{view.name}</small>
        </Button>;
      })}
      {!options.length && <p>{sources.length?t("Brak wyników."):t("Brak baz danych w tym notesie.")}</p>}
    </div>
  </DatabaseDialog>;
}

export function LinkedDatabase({item,notes,notebookId,reading,open,create,revise,update}:{
  item:MountedDatabase;notes:Note[];notebookId:string;reading:boolean;open:(id:string)=>void;
  create:(values:Values,source:string)=>void;revise:(id:string,edit:(db:Database)=>Database)=>Promise<void>;
  update:(id:string,property:Property,value:Value)=>Promise<void>;
}) {
  const source = notes.find(n=>n.id===item.source);
  const db = useMemo(()=>source && readDatabaseData(source).config,[source]);
  const layout = useMemo(()=>decodeLayout(item.layout),[item.layout]);
  const entries = useMemo(()=>notes.filter(n=>n.parentId===item.source),[notes,item.source]);
  const config = useMemo(()=>db?.enabled && layout ? {...db,views:[layout]} : undefined,[db,layout]);
  if (!config || !source || !db || !layout) return <div className="linked-database-unavailable">
    {t("Baza jest niedostępna.")}
    {!reading && <Button className="db-square" aria-label={t("Usuń z notatki")} onClick={()=>item.change(null)}><X size={15}/></Button>}
  </div>;

  // Only the layout belongs to this note. A layout change may need a new
  // date or status field on the source, but never changes its own views.
  async function configure(edit:(db:Database)=>Database) {
    if (reading || !config) return;
    const next = edit(config);
    const added = next.properties.filter(p=>!config.properties.some(existing=>existing.id===p.id));
    if (added.length) await revise(item.source,current=>({...current,properties:[...current.properties,...added]}));
    if (next.views[0] && next.views[0]!==config.views[0]) item.change(next.views[0]);
  }
  return <DatabaseView id={item.source} notebookId={notebookId} config={config} entries={entries}
    embedded={{name:noteTitle(source),remove:()=>item.change(null),readOnly:reading}}
    onOpen={open} onCreate={values=>{if (!reading) create(values,item.source);}} onConfig={configure}
    onValue={(id,field,value)=>!reading || field.type==='checkbox' ? update(id,field,value) : Promise.resolve()}/>;
}

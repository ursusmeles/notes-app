import { Archive, CheckCheck, Copy, FolderInput, Pencil, SquareCheck, X } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DatabaseDialog, EditCellDialog, PropertyIcon } from './DatabaseCells';
import type { Property, Row } from './databaseModel';
import { t } from './language';
import { branchIds, noteTitle, type Note } from './noteModel';
import type { EntryChange } from './notes';
import { DestinationDialog } from './NotebookPrompts';
import { Button } from './ui';

export type BatchHandler = (source: string, ids: string[], change: EntryChange) => Promise<void>;
export const EntryHost = createContext<{ notes: Note[]; run: BatchHandler; insert: (note: Note) => Promise<void> } | null>(null);
const selection = createContext<Set<string> | null>(null);
export function useEntryMarker() {
  const picked = useContext(selection);
  return (id:string) => ({ 'data-db-entry':id, 'data-picked': picked?.has(id) || undefined });
}

type Menu = { id: string; anchor: DOMRect } | 'move' | 'field' | 'archive' | Property;

export function useEntryActions(source: string, rows: Row[], properties: Property[], view: string) {
  const host = useContext(EntryHost);
  const [picked, pick] = useState<Set<string> | null>(null);
  const [menu, open] = useState<Menu>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const selected = useMemo(() => picked && new Set(rows.filter(r=>picked.has(r.note.id)).map(r=>r.note.id)), [rows,picked]);
  const ids = selected ? [...selected] : [];
  const fields = properties.filter(p=>!['icon','title','formula','rollup'].includes(p.type));
  const cancel = () => { pick(null); open(undefined); setFailed(false); };
  useEffect(cancel,[source, view]);
  useEffect(() => {
    if (!selected || menu) return;
    function escape(event:KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]:not(.note-drawer)')) {
        event.stopPropagation();
        cancel();
      }
    }
    window.addEventListener('keydown',escape,true);
    return () => window.removeEventListener('keydown',escape,true);
  },[selected,menu]);

  function target(e:MouseEvent) {
    return e.target instanceof Element && !e.target.closest('dialog') ? e.target.closest<HTMLElement>('[data-db-entry]')?.dataset.dbEntry : undefined;
  }
  function toggle(id:string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    pick(next);
  }
  const enabled = !!host && host.notes.some(n => n.id === source);
  const handlers = !enabled ? {} : {
    onContextMenuCapture(e:MouseEvent) {
      const id = target(e);
      if (!id || busy) return;
      e.stopPropagation();
      e.preventDefault();
      if (selected) { toggle(id); return; }
      open({id,anchor:new DOMRect(e.clientX,e.clientY,1,1)});
    },
    onClickCapture(e:MouseEvent) {
      if (!selected && !e.ctrlKey && !e.metaKey) return;
      const id = target(e);
      if (!id) return;
      e.stopPropagation();
      e.preventDefault();
      if (!busy) toggle(id);
    },
  };
  async function apply(change:EntryChange, entries = ids) {
    if (!entries.length || !host || busy) return;
    setBusy(true);
    setFailed(false);
    try { await host.run(source,entries,change); cancel(); }
    finally { setBusy(false); }
  }
  function run(change: EntryChange, entries?:string[]) {
    void apply(change,entries).catch(()=>setFailed(true));
  }
  function tool(name:string,icon:ReactNode,action:()=>void,disabled=false) {
    return <Button className="db-square" disabled={disabled || busy} aria-label={name} title={name} onClick={action}>{icon}</Button>;
  }
  const bar = selected && <div className="db-batch" role="group" aria-label={t("Zaznaczenie")}>
    {tool(t("Zaznacz wszystkie"),<CheckCheck size={17}/>,()=>pick(new Set(rows.map(r=>r.note.id))))}
    <output aria-live="polite">{ids.length} / {rows.length}</output>
    {!!fields.length && tool(t("Edytuj właściwość"),<Pencil size={16}/>,()=>open('field'),!ids.length)}
    {tool(t("Duplikuj"),<Copy size={16}/>,()=>run({kind:'duplicate'}),!ids.length)}
    {tool(t("Przenieś do…"),<FolderInput size={16}/>,()=>open('move'),!ids.length)}
    {tool(t("Archiwizuj"),<Archive size={16}/>,()=>open('archive'),!ids.length)}
    {tool(t("Anuluj"),<X size={17}/>,cancel)}
  </div>;
  const close = () => { open(undefined); setFailed(false); };
  function popup() {
    if (!menu || !host) return null;
    if (menu === 'move') {
      const excluded = branchIds(host.notes,ids);
      return <DestinationDialog root recent={[]} close={close} notes={host.notes.filter(n=>!excluded.has(n.id) && n.id!==source)}
        choose={note=>apply({kind:'move',parentId:note?.id ?? null})}/>;
    }
    if (menu === 'archive') return <DatabaseDialog label={t("Archiwizuj wpisy ({0})?",ids.length)} onClose={close}>
      <div className="db-form"><footer className="db-dialog-actions">
        <Button className="db-action" onClick={close}>{t("Anuluj")}</Button>
        <Button className="db-action db-primary" disabled={busy || !ids.length} onClick={()=>run({kind:'archive'})}>{t("Archiwizuj")}</Button>
      </footer></div></DatabaseDialog>;
    if (menu === 'field') return <DatabaseDialog label={t("Edytuj właściwość")} onClose={close}>
      <div className="db-form">{fields.map(field=><Button className="db-property-menu" key={field.id} onClick={()=>open(field)}>
        <PropertyIcon type={field.type}/><span>{field.name}</span>
      </Button>)}</div></DatabaseDialog>;
    if ('anchor' in menu) {
      const row = rows.find(row=>row.note.id===menu.id);
      if (!row) return null;
      return <DatabaseDialog label={noteTitle(row.note)} className="db-command-menu" anchor={menu.anchor} onClose={close}>
        <Button disabled={busy} onClick={()=>run({kind:'duplicate'},[menu.id])}><Copy size={16}/>{t("Duplikuj")}</Button>
        <Button onClick={()=>{pick(new Set([menu.id]));close();}}><SquareCheck size={16}/>{t("Zaznacz wpisy")}</Button>
      </DatabaseDialog>;
    }
    if (menu.type === 'checkbox') return <DatabaseDialog label={menu.name} className="db-command-menu" onClose={close}>
      {[true,false].map(value=><Button key={String(value)} disabled={busy} onClick={()=>run({kind:'value',property:menu,value})}>
        {value ? t("Zaznacz") : t("Odznacz")}</Button>)}
    </DatabaseDialog>;
    return <EditCellDialog property={menu} value={null} onSave={value=>apply({kind:'value',property:menu,value})} onClose={close}/>;
  }
  return { handlers, bar, provider:selection.Provider, selected, begin:enabled ? ()=>pick(new Set<string>()) : undefined,
    popup:menu ? createPortal(popup(),document.body) : null,
    error:failed && <p className="db-error" role="alert">{t("Nie udało się zapisać wpisu.")}</p> };
}

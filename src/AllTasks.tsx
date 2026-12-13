import { useMemo, useState, type ReactNode } from 'react';
import { closestCenter, DndContext, DragOverlay } from '@dnd-kit/core';
import { useReorderableRow, useRowReordering } from './useRowReordering';
import { useLanding } from './useLanding';
import { ArrowUpRight, ChevronRight, ChevronsDownUp, ChevronsUpDown, GripVertical } from 'lucide-react';
import { listCheckbox, moveItem, readDatabaseData, setCellValue, type Property } from './databaseModel';
import type { Entry, Task } from './searchCache';
import { noteTitle, type Note } from './noteModel';
import { NoteIcon, noteIcon } from './NoteIcon';
import { Button, SidebarButton } from './ui';
import { changeMarkdown, notebookStorageKey, reviseDatabaseNote } from './notes';
import { t } from './language';

type Row = Pick<Task,'label'|'checked'> & {note:Note; index?:number; property?:Property; offset?: number};
function collect(notes:Note[], entries:Map<string,Entry>) {
  const groups = new Map<Note,Row[]>();
  const children = new Map<string,Note[]>();
  for (const note of notes) {
    if (!note.parentId) continue;
    if (!children.has(note.parentId)) children.set(note.parentId,[]);
    children.get(note.parentId)!.push(note);
  }
  for (const note of notes) {
    const config = readDatabaseData(note).config;
    if (!config?.enabled) {
      const entry = entries.get(note.id);
      if (entry?.updatedAt === note.updatedAt && entry.tasks?.length)
        groups.set(note,entry.tasks.map((task,index) => ({...task,index,note})));
      continue;
    }
    const list = config.views.find(v => v.type === 'list');
    const property = list && listCheckbox(list, config.properties);
    if (!property) continue;
    const rows = children.get(note.id)?.map(child => ({
      note: child, label: noteTitle(child), checked: readDatabaseData(child).values?.[property.id] === true, property,
    }));
    if (rows?.length) groups.set(note,rows);
  }
  return [...groups];
}

// Keep ids that are temporarily absent while indexing, filtering or completing a group.
function readLayout(key: string) {
  function ids(value: unknown): string[] {
    return Array.isArray(value) ? value.filter(id => typeof id === 'string') : [];
  }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    return { order: [...new Set(ids(saved.order))], collapsed: new Set(ids(saved.collapsed)) };
  } catch { return { order: [], collapsed: new Set<string>() }; }
}

function TaskGroup({note, count, closed, movable, edge, toggle, open, children}: {
  note: Note; count: number; closed: boolean; movable: boolean; edge: 'before'|'after';
  toggle: () => void; open: () => void; children: ReactNode;
}) {
  const title = noteTitle(note);
  // Only measure the header. Expanded pages may have hundreds of rows.
  const {row, setActivatorNodeRef, attributes, listeners, isDragging, isOver} = useReorderableRow<HTMLElement>(note.id, !movable);
  return <section className="task-group" data-dragging={isDragging || undefined} data-drop={isOver && !isDragging ? edge : undefined}>
    <header ref={row}>
      <Button className="db-group-header" aria-expanded={!closed} aria-label={title} title={title}
        onMouseDown={event=>listeners?.onMouseDown?.(event)} onTouchStart={event=>listeners?.onTouchStart?.(event)} onClick={toggle}>
        <ChevronRight className="db-group-chevron" size={14} aria-hidden="true"/>
        <NoteIcon value={noteIcon(note)} size={15}/>
        <span className="db-group-label">{title}</span>
        <span className="db-count">{count}</span>
      </Button>
      {movable && <Button className="task-grip" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-roledescription={t("przeciągana notatka")} aria-label={t("Przenieś: {0}",title)}
        title={t("Przenieś: {0}",title)}><GripVertical size={15}/></Button>}
      <Button className="task-source" aria-label={t("Otwórz: {0}",title)} title={t("Otwórz: {0}",title)}
        onClick={open}><ArrowUpRight size={15}/></Button>
    </header>
    {children}
  </section>;
}

export function AllTasks({notebook,notes,entries,version,tabs,open,sidebar,expanded,update,indexing,onRearrange}:{
  onRearrange: () => void; notebook:string; notes:Note[];entries:Map<string,Entry>; version:number; tabs:ReactNode; indexing:boolean;
  open:(note:Note,task?:number)=>void; sidebar:()=>void; expanded?:boolean; update:(note:Note)=>void;
}) {
  const [showDone,setShowDone] = useState(false);
  const layoutKey = notebookStorageKey(notebook, 'notes-task-layout');
  const [{order,collapsed},setLayout] = useState(() => readLayout(layoutKey));
  const [draggedId,setDraggedId] = useState<string>();
  const landing = useLanding();
  function saveLayout(nextOrder: string[], nextCollapsed: Set<string>) {
    setLayout({order:nextOrder, collapsed:nextCollapsed});
    try { localStorage.setItem(layoutKey, JSON.stringify({order:nextOrder, collapsed:[...nextCollapsed]})); }
    catch { /* Still usable until the next visit when storage is full. */ }
  }
  const [saving,setSaving] = useState(false);
  const [failed,setFailed] = useState(false);
  const groups = useMemo(() => collect(notes,entries),[notes,version,entries]);
  const {visible, remaining, completed} = useMemo(() => {
    let remaining = 0, completed = 0;
    const visible = groups.flatMap(([note,rows]) => {
      const pending = rows.filter(task => !task.checked);
      remaining += pending.length;
      completed += rows.length - pending.length;
      const tasks = showDone ? [...pending, ...rows.filter(task => task.checked)] : pending;
      return tasks.length ? [{note, tasks}] : [];
    });
    const ranks = new Map(order.map((id,i) => [id,i]));
    visible.sort((a,b) => (ranks.get(a.note.id) ?? order.length) - (ranks.get(b.note.id) ?? order.length));
    return {visible, remaining, completed};
  }, [groups, showDone, order]);
  const ids = visible.map(group => group.note.id);
  const sensors = useRowReordering(ids,225);
  const draggedIndex = draggedId ? ids.indexOf(draggedId) : -1;
  const dragged = visible[draggedIndex]?.note;
  function reorder(source: string, target: string) {
    const all = [...new Set([...order, ...ids])];
    const from = all.indexOf(source);
    const to = all.indexOf(target);
    if (from >= 0 && to >= 0 && from !== to) saveLayout(moveItem(all, from, to - from),collapsed);
  }
  const allClosed = visible.every(({note}) => collapsed.has(note.id));
  const foldLabel = allClosed ? t("Rozwiń wszystkie") : t("Zwiń wszystkie");
  const doneLabel = showDone ? t("Ukryj zrobione") : t("Pokaż zrobione");
  function toggleGroup(id: string) {
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    saveLayout(order,next);
  }
  function toggleAll() {
    const next = new Set(collapsed);
    for (const {note} of visible) {
      if (allClosed) next.delete(note.id);
      else next.add(note.id);
    }
    saveLayout(order,next);
  }
  async function check({note,offset,checked,property}: Row) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      if (property) update(await reviseDatabaseNote(notebook,note.id,current => {
        if (current.parentId !== note.parentId) throw new Error('Task moved');
        return setCellValue(current,property,!checked);
      }));
      else update(await changeMarkdown(notebook,note.id,current => {
        if (current.updatedAt !== note.updatedAt || offset === undefined ||
            current.markdown.slice(offset-1,offset+2).toLowerCase() !== (checked ? '[x]' : '[ ]'))
          throw new Error('Stale task');
        return {...current,markdown:current.markdown.slice(0,offset)+(checked?' ':'x')+current.markdown.slice(offset+1)};
      }));
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }
  return <main className="screen tasks-screen">{tabs}
    <header className="editor-nav"><div className="editor-nav-inner">
      <SidebarButton expanded={expanded} onClick={sidebar}/>
      <div className="editor-nav-actions">
        {completed > 0 && <Button className="tasks-completed" aria-label={doneLabel} title={doneLabel}
          aria-pressed={showDone} onClick={() => setShowDone(!showDone)}>
          {t("Zrobione")} <span className="db-count">{completed}</span>
        </Button>}
        {visible.length > 1 && <Button className="icon-button" title={foldLabel} aria-label={foldLabel} onClick={toggleAll}>
          {allClosed ? <ChevronsUpDown size={18}/> : <ChevronsDownUp size={18}/>}
        </Button>}
      </div>
    </div></header>
    <section className="paper">
      <h1>{t("Wszystkie zadania")} <small>{remaining || ''}</small></h1>
      {failed && <p role="alert">{t("Zadanie zmieniono. Spróbuj ponownie.")}</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter}
        onDragStart={({active,activatorEvent}) => {
          onRearrange();
          landing.pickup(activatorEvent);
          setDraggedId(String(active.id));
        }}
        onDragCancel={() => setDraggedId(undefined)}
        onDragEnd={({active,over}) => {
          setDraggedId(undefined);
          if (over) reorder(String(active.id),String(over.id));
        }}
        accessibility={{screenReaderInstructions:{draggable:t("Spacja podnosi i odkłada element. Użyj strzałek w górę i w dół, żeby zmienić miejsce. Escape anuluje przenoszenie.")},
          announcements:{
            onDragStart:()=>t("Podniesiono element."),
            onDragOver:({over})=>{ const item=visible.find(v=>v.note.id===over?.id); return item && noteTitle(item.note); },
            onDragEnd:()=>t("Zakończono przenoszenie notatki."), onDragCancel:()=>t("Anulowano przenoszenie notatki."),
          }}}>
        {visible.map(({note,tasks},index) => {
          const closed = collapsed.has(note.id);
          return <TaskGroup key={note.id} note={note} count={tasks.length} closed={closed} movable={ids.length>1}
            edge={index < draggedIndex ? 'before' : 'after'} toggle={() => toggleGroup(note.id)} open={() => open(note)}>
            {!closed && tasks.map(task => <div className="task-row" key={task.note.id + '-' + task.index} data-done={task.checked || undefined}>
              <label><input type="checkbox" checked={task.checked} aria-label={task.label || t("Zrobione")}
                disabled={saving} onChange={() => void check(task)}/></label>
              <Button onClick={() => open(task.note,task.index)}>{task.label || t("Bez tytułu")}</Button>
            </div>)}
          </TaskGroup>;
        })}
        <DragOverlay dropAnimation={landing.land}>{dragged && <div className="task-preview" aria-hidden="true">
          <NoteIcon value={noteIcon(dragged)} size={15}/><span className="db-group-label">{noteTitle(dragged)}</span>
        </div>}</DragOverlay>
      </DndContext>
      {!indexing && !visible.length && <p className="tasks-empty">{t("Brak zadań.")}</p>}
    </section>
  </main>;
}

import { closestCenter, DndContext } from '@dnd-kit/core';
import { Plus, X } from 'lucide-react';
import { t } from './language';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { tabLibrarySection, type NoteTab } from './tabSession';
import { Button } from './ui';
import { useReorderableRow, useRowReordering } from './useRowReordering';

function Tab({ tab, note, active, onOpen, onClose }: {
  tab: NoteTab; note?: Note; active: boolean; onOpen: () => void; onClose: () => void;
}) {
  const { row, setActivatorNodeRef, attributes, listeners, isDragging, isOver } = useReorderableRow<HTMLDivElement>(tab.id);
  const section = tabLibrarySection(tab.target);
  const title = tab.target === ':daily' ? t("Notatki dzienne") : tab.target === ':tasks' ? t("Wszystkie zadania") : note ? noteTitle(note) : section === 'templates' ? t("Szablony") :
    section === 'archive' ? t("Archiwum i szablony") : t("Nowa karta");
  return <div className="note-tab" ref={row} data-active={active || undefined} data-dragging={isDragging || undefined}
    data-over={isOver && !isDragging || undefined} onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
    onAuxClick={event => { if (event.button === 1) { event.preventDefault(); onClose(); } }}>
    <Button className="note-tab-label" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-current={active ? 'page' : undefined}
      title={title} onClick={onOpen}><NoteIcon value={tab.target === ':daily' ? 'icon:calendar' : noteIcon(note)} size={15} /><span>{title}</span></Button>
    <Button className="note-tab-close" aria-label={t("Zamknij kartę: {0}", title)} onClick={onClose}><X size={14} aria-hidden="true" /></Button>
  </div>;
}

export function NoteTabs({ tabs, active, notes, onOpen, onClose, onAdd, onMove }: {
  tabs: NoteTab[]; active: string; notes: Map<string, Note>; onOpen: (tab: NoteTab) => void; onClose: (id: string) => void;
  onAdd: () => void; onMove: (id: string, target: string) => void;
}) {
  const sensors = useRowReordering(tabs.map(tab => tab.id), 150, undefined, 'horizontal');
  if (tabs.length < 2) return null;
  return <nav className="note-tabs" aria-label={t("Karty")}>
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
      if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
    }}>
      <div className="note-tab-list">{tabs.map(tab => <Tab key={tab.id} tab={tab} note={notes.get(tab.target ?? '')}
        active={active === tab.id} onOpen={() => onOpen(tab)} onClose={() => onClose(tab.id)} />)}</div>
    </DndContext>
    <Button className="note-tab-add" aria-label={t("Nowa karta")} title={t("Nowa karta")} onClick={onAdd}><Plus size={18} aria-hidden="true" /></Button>
  </nav>;
}

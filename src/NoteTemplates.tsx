import { closestCenter, DndContext } from '@dnd-kit/core';
import { ChevronDown, FilePlus2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useRef } from 'react';
import { DatabaseDialog } from './DatabaseCells';
import { t } from './language';
import { NoteRowContents } from './NoteRow';
import { noteTitle, type Note } from './noteModel';
import { Button } from './ui';
import { useReorderableRow, useRowReordering } from './useRowReordering';

export function NewNoteButton({ disabled, className, onNew, onTemplate }: {
  disabled?: boolean; className: string; onNew: () => void; onTemplate: () => void;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const run = (action: () => void) => { menu.current?.hidePopover(); action(); };
  return <div className="new-note-split">
    <Button className={className} disabled={disabled} onClick={onNew}><Plus size={16} aria-hidden="true" /> {t("Nowa")}</Button>
    <Button className={className + ' new-note-caret'} disabled={disabled} popoverTarget={id}
      onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (menu.current) {
          menu.current.style.top = bounds.bottom + 5 + 'px';
          menu.current.style.left = Math.max(8, Math.min(innerWidth - 220, bounds.right - 210)) + 'px';
        }
      }}
      aria-label={t("Opcje nowej notatki")} title={t("Opcje nowej notatki")}><ChevronDown size={14} aria-hidden="true" /></Button>
    <div className="note-actions-menu" popover="auto" id={id} ref={menu} role="group" aria-label={t("Opcje nowej notatki")}>
      <Button onClick={() => run(onNew)}><Plus size={16} aria-hidden="true" /> {t("Nowa")}</Button>
      <Button onClick={() => run(onTemplate)}><FilePlus2 size={16} aria-hidden="true" /> {t("Nowa z szablonu")}</Button>
    </div>
  </div>;
}

function TemplateRow({ note, draggable, onOpen, onEdit, onDelete }: {
  note: Note; draggable: boolean; onOpen: () => void; onEdit?: () => void; onDelete: () => void;
}) {
  const { row, setActivatorNodeRef, attributes, listeners, isDragging, isOver } = useReorderableRow<HTMLLIElement>(note.id, !draggable);
  return <li className="template-row" ref={row} data-dragging={isDragging || undefined} data-over={isOver && !isDragging || undefined}>
    <Button className="note-row" data-note-open-id={!onEdit ? note.id : undefined} ref={setActivatorNodeRef}
      {...(draggable ? attributes : {})} {...listeners} onClick={onOpen}><NoteRowContents note={note} showDate={false} /></Button>
    {onEdit && <Button className="icon-button" aria-label={t("Edytuj szablon: {0}", noteTitle(note))} onClick={onEdit}><Pencil size={15} aria-hidden="true" /></Button>}
    <Button className="icon-button note-action-delete" aria-label={t("Usuń szablon: {0}", noteTitle(note))} onClick={onDelete}>
      <Trash2 size={15} aria-hidden="true" />
    </Button>
  </li>;
}

export function TemplatesList({ notes, onUse, onEdit, onDelete, onAdd, onMove }: {
  notes: Note[]; onUse?: (note: Note) => void; onEdit: (note: Note) => void; onDelete: (note: Note) => void; onAdd: () => void;
  onMove?: (id: string, target: string) => void;
}) {
  const sensors = useRowReordering(notes.map(note => note.id));
  return <>
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
      if (over && active.id !== over.id) onMove?.(String(active.id), String(over.id));
    }}>
      <ul className="template-list" aria-label={t("Szablony")}>{notes.map(note => <TemplateRow key={note.id} note={note}
        draggable={Boolean(onMove && notes.length > 1)} onOpen={() => (onUse ?? onEdit)(note)}
        onEdit={onUse ? () => onEdit(note) : undefined} onDelete={() => onDelete(note)} />)}</ul>
    </DndContext>
    <Button className="template-add" onClick={onAdd}><Plus size={16} aria-hidden="true" /> {t("Dodaj nowy szablon")}</Button>
  </>;
}

export function TemplatePicker({ onClose, ...list }: Parameters<typeof TemplatesList>[0] & { onClose: () => void }) {
  return <DatabaseDialog label={t("Nowa z szablonu")} className="template-dialog" onClose={onClose}>
    <TemplatesList {...list} />
  </DatabaseDialog>;
}

import { t } from './language';
import { closestCenter, DndContext, DragOverlay, pointerWithin, type CollisionDetection } from '@dnd-kit/core';
import { Pin, PinOff } from 'lucide-react';
import { useId, useState } from 'react';
import { noteTitle, type Note } from './noteModel';
import { noteMenuFromKeyboard, noteMenuFromMouse, type OpenNoteMenu } from './NoteContextMenu';
import { NoteRowContents } from './NoteRow';
import { Button } from './ui';
import { useReorderableRow, useRowReordering } from './useRowReordering';

function PinnedRow({ note, active, busy, draggable, dropEdge, onOpen, onMenu, onUnpin }: {
  note: Note; active: boolean; busy: boolean; draggable: boolean; dropEdge?: 'before' | 'after'; onOpen: () => void;
  onMenu?: OpenNoteMenu; onUnpin: () => void;
}) {
  const { row, setActivatorNodeRef, attributes, listeners, isDragging, isOver } = useReorderableRow<HTMLLIElement>(note.id, busy || !draggable);
  return <li className="pinned-note-row" ref={row} data-dragging={isDragging || undefined} data-drop={isOver && !isDragging ? dropEdge : undefined}>
    <Button className="pinned-note" data-note-open-id={note.id} ref={setActivatorNodeRef} {...(draggable ? attributes : {})} {...listeners}
      aria-current={active ? 'page' : undefined} aria-roledescription={draggable ? t("przeciągana notatka") : undefined}
      aria-haspopup={onMenu ? 'menu' : undefined} aria-keyshortcuts={onMenu ? 'Shift+F10' : undefined}
      onContextMenu={onMenu ? event => noteMenuFromMouse(event, note, onMenu) : undefined}
      onKeyDown={event => { if (!noteMenuFromKeyboard(event, note, onMenu)) listeners?.onKeyDown?.(event); }}
      disabled={busy} onClick={onOpen}>
      <NoteRowContents note={note} showDate={false} />
    </Button>
    {onMenu && !isDragging && <div className="desktop-row-actions">
      <Button className="desktop-row-action" aria-label={t("Odepnij")} title={t("Odepnij")} disabled={busy} onClick={onUnpin}>
        <PinOff size={15} aria-hidden="true" />
      </Button>
    </div>}
  </li>;
}

const pinCollision: CollisionDetection = args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);

export function PinnedNotes({ notes, activeId, busy, onOpen, onMove, onRearrange, onMenu, onUnpin }: {
  notes: Note[]; activeId?: string; busy: boolean; onOpen: (note: Note) => void; onMove: (id: string, targetId: string) => void;
  onRearrange: () => void; onMenu?: OpenNoteMenu; onUnpin: (id: string) => void;
}) {
  const heading = useId();
  const [draggedId, setDraggedId] = useState<string>();
  const sensors = useRowReordering(notes.map(note => note.id), 225);
  const draggedIndex = notes.findIndex(note => note.id === draggedId);
  const dragged = notes[draggedIndex];
  if (!notes.length) return null;

  return <section className="pinned-notes" aria-labelledby={heading}>
    <h2 id={heading}><Pin size={13} aria-hidden="true" /> {t("Przypięte")}</h2>
    <DndContext sensors={sensors} collisionDetection={pinCollision}
      onDragStart={({ active }) => { onRearrange(); setDraggedId(String(active.id)); }} onDragCancel={() => setDraggedId(undefined)}
      onDragEnd={({ active, over }) => {
        setDraggedId(undefined);
        if (over && active.id !== over.id) onMove(String(active.id), String(over.id));
      }}
      accessibility={{ screenReaderInstructions: { draggable: t("Spacja podnosi lub odkłada notatkę. Użyj strzałek w górę i w dół, żeby zmienić kolejność.") },
        announcements: { onDragStart: () => t("Podniesiono przypiętą notatkę."), onDragOver: ({ over }) => {
          const target = notes.find(note => note.id === over?.id);
          return target ? noteTitle(target) : undefined;
        }, onDragEnd: () => t("Zakończono zmianę kolejności przypiętych notatek."), onDragCancel: () => t("Anulowano przenoszenie notatki.") } }}>
      <ul className="pinned-list" aria-labelledby={heading} data-moving={!!dragged}>
        {notes.map((note, index) => <PinnedRow key={note.id} note={note} active={activeId === note.id} busy={busy} draggable={notes.length > 1}
          dropEdge={draggedIndex < 0 ? undefined : index < draggedIndex ? 'before' : 'after'} onOpen={() => onOpen(note)}
          onMenu={onMenu} onUnpin={() => onUnpin(note.id)} />)}
      </ul>
      <DragOverlay dropAnimation={null}>{dragged ? <div className="pinned-preview" aria-hidden="true">
        <NoteRowContents note={dragged} showDate={false} />
      </div> : null}</DragOverlay>
    </DndContext>
  </section>;
}

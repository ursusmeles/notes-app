import { DragTouchSensor } from './useRowReordering';
import { useLanding } from './useLanding';
import { t, useLanguage } from './language';
import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin,
  useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection,
} from '@dnd-kit/core';
import { CornerDownRight } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { OpenNoteMenu } from './NoteContextMenu';
import { noteListTree, visibleNoteRows } from './noteListModel';
import { NoteListRow, NoteRowContents, type RowSide } from './NoteRow';
import { branchIds, type Note, type NoteDrop } from './noteModel';
import { notebookStorageKey } from './notes';

const dropKinds = ['before', 'inside', 'after'] as const;
const touchDropOffset = 48;
const overscan = 8;
const windowThreshold = 70;
type RowActions = {
  onOpen: (note: Note) => void;
  onArchive: (note: Note) => void;
  onDelete: (note: Note) => void;
};

function savedBranches(collapsedKey: string) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(collapsedKey) ?? '[]');
    return new Set<string>(Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []);
  } catch { return new Set<string>(); }
}

function DropZone({ drop }: { drop: NoteDrop }) {
  const { setNodeRef, isOver } = useDroppable({ id: `${drop.kind}:${drop.id}`, data: { drop } });
  return (
    <div ref={setNodeRef} className={`drop-zone drop-${drop.kind}`} data-over={isOver} aria-hidden="true">
      {drop.kind === 'inside' && isOver ? <span className="drop-caption"><CornerDownRight size={14} /> {t("Wewnątrz")}</span> : null}
    </div>
  );
}

const TreeRow = memo(function TreeRow({ note, offset, index, count, depth, active, busy, acceptsDrop, expanded, database, side, actions, onToggle, onReveal, onMenu }: {
  note: Note; offset?: number; index: number; count: number; depth: number; active: boolean; busy: boolean; acceptsDrop: boolean; side: RowSide | null;
  expanded?: boolean; database: boolean; actions: RefObject<RowActions>;
  onToggle: (id: string) => void;
  onReveal: (id: string, side: RowSide | null) => void;
  onMenu?: OpenNoteMenu;
}) {
  const language = useLanguage();
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({ id: note.id, disabled: busy });
  // dnd-kit updates each draggable as the pointer moves. Keep the row controls stable.
  const content = useMemo(() => (
    <NoteListRow note={note} side={side} mode="archive" disabled={busy} dragging={isDragging} onMenu={onMenu} database={database}
      branch={expanded === undefined ? undefined : { expanded, toggle: () => onToggle(note.id) }}
      onOpen={() => actions.current.onOpen(note)} onReveal={side => onReveal(note.id, side)}
      onPrimaryAction={() => { onReveal(note.id, null); actions.current.onArchive(note); }}
      onDelete={() => { onReveal(note.id, null); actions.current.onDelete(note); }} buttonProps={{
        ref: setActivatorNodeRef,
        'aria-current': active ? 'page' : undefined,
        ...attributes,
        ...listeners,
        'aria-roledescription': t("przeciągana notatka"),
      }} />
  ), [note, side, busy, isDragging, onMenu, database, expanded, onToggle, actions, onReveal, setActivatorNodeRef, active, attributes, listeners, language]);
  return (
    <li ref={setNodeRef} className="tree-row" aria-posinset={index+1} aria-setsize={count}
      data-note-id={note.id} data-dragging={isDragging} style={{ '--depth': depth, ...(offset === undefined ? {} : { position: 'absolute', insetInline: 0, top: offset }) } as CSSProperties}>
      <div className="tree-row-content">{content}</div>
      {acceptsDrop && dropKinds.map(kind => <DropZone key={kind} drop={{ kind, id: note.id }} />)}
    </li>
  );
});

export function NotesTree({ notebookId, notes, activeId, open, busy, onOpen, onMove, onRearrange, onArchive, onDelete, onMenu }: {
  notebookId: string; notes: Note[]; activeId?: string; open: boolean; busy: boolean; onOpen: (note: Note) => void;
  onMove: (id: string, drop: NoteDrop) => void | Promise<void>; onRearrange: () => void;
  onArchive: RowActions['onArchive']; onDelete: RowActions['onDelete'];
  onMenu?: OpenNoteMenu;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [range, setRange] = useState({ first: 0, end: 36, height: 0 });
  const [focused, setFocused] = useState<string>();
  const [revealed, setRevealed] = useState<{ id: string; side: RowSide } | null>(null);
  const collapsedKey = notebookStorageKey(notebookId, 'notes-sidebar-collapsed');
  const [collapsed, setCollapsed] = useState(() => savedBranches(collapsedKey));
  const landing = useLanding();
  const draggingByTouch = useRef(false);
  const list = useRef<HTMLUListElement>(null);
  const actions = useRef({ onOpen, onArchive, onDelete });
  useLayoutEffect(() => { actions.current = { onOpen, onArchive, onDelete }; }, [onOpen, onArchive, onDelete]);
  useEffect(() => { if (!open) setRevealed(null); }, [open]);
  const dragged = dragId ? notes.find(({ id }) => id === dragId) : undefined;
  const blockedDrops = useMemo(() => dragId ? branchIds(notes, [dragId]) : null, [notes, dragId]);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(DragTouchSensor, { activationConstraint: { delay: 225, tolerance: 10 } }),
    useSensor(KeyboardSensor),
  );
  const screenReaderInstructions = { draggable:
    t("Naciśnij spację, aby podnieść notatkę. Użyj strzałek, aby ją przenieść, i spacji, aby upuścić. Escape anuluje przenoszenie. ") +
    (onMenu ? t("Shift+F10 otwiera menu notatki.") : t("Alt ze strzałką w prawo pokazuje archiwizację, a w lewo usuwanie.")),
  };
  const { ordered, databases, parents } = useMemo(() => noteListTree(notes), [notes]);
  const rows = useMemo(() => visibleNoteRows(ordered, id => !collapsed.has(id)), [ordered, collapsed]);

  const windowed = rows.length > windowThreshold;
  useLayoutEffect(() => {
    const element = list.current;
    const viewport = element?.parentElement;
    if (!windowed || !element || !viewport || !open) return;
    let frame = 0;
    function measure() {
      frame = 0;
      const height = element!.firstElementChild?.getBoundingClientRect().height;
      if (!height) return;
      const bounds = viewport!.getBoundingClientRect();
      const offset = bounds.top - element!.getBoundingClientRect().top;
      const first = Math.max(0, Math.min(rows.length - 1, Math.floor(offset / height)) - overscan);
      const end = Math.min(rows.length, Math.max(first + overscan, Math.ceil((offset + bounds.height) / height) + overscan));
      setRange(old => old.first === first && old.end === end && old.height === height ? old : { first, end, height });
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(viewport);
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    viewport.addEventListener('scroll', schedule, { passive: true });
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
    };
  }, [windowed, open, rows]);

  const mounted = useMemo(() => {
    if (!windowed) return rows.map((row, index) => ({ row, index }));
    const first = Math.min(range.first, rows.length - 1);
    const indices = rows.slice(first, range.end).map((_, i) => first + i);
    // Keep the drag source and keyboard focus alive across scroll boundaries.
    for (const id of [dragId, focused]) {
      if (!id) continue;
      const index = rows.findIndex(row => row.note.id === id);
      if (index >= 0 && !indices.includes(index)) indices.push(index);
    }
    return indices.sort((a,b) => a - b).map(index => ({ row: rows[index]!, index }));
  }, [rows, windowed, range, dragId, focused]);
  const extra = dragged && draggingByTouch.current ? touchDropOffset : 0;
  const toggleBranch = useCallback((id: string) => {
    setCollapsed(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setRevealed(null);
  }, []);
  useEffect(() => {
    try { localStorage.setItem(collapsedKey, JSON.stringify([...collapsed])); } catch { /* The branch still toggles in this session. */ }
  }, [collapsedKey, collapsed]);

  const revealRow = useCallback((id: string, side: RowSide | null) => setRevealed(side ? { id, side } : null), []);
  const collision: CollisionDetection = (args) => {
    const pointer = args.pointerCoordinates;
    const pointerCoordinates = pointer && draggingByTouch.current ? { x: pointer.x, y: pointer.y - touchDropOffset } : pointer;
    const options = { ...args, pointerCoordinates };
    return pointerCoordinates ? pointerWithin(options) : closestCenter(options);
  };
  return (
    <DndContext sensors={sensors} collisionDetection={collision}
      accessibility={{ screenReaderInstructions, announcements: {
        onDragStart: () => t("Podniesiono notatkę."),
        onDragOver: ({ over }) => {
          const drop = over?.data.current?.drop as NoteDrop | undefined;
          if (drop) return drop.kind === 'inside' ? t("Wewnątrz notatki.") : t("Między notatkami.");
        },
        onDragEnd: () => t("Zakończono przenoszenie notatki."),
        onDragCancel: () => t("Anulowano przenoszenie."),
      } }}
      onDragStart={({ active, activatorEvent }) => {
        landing.pickup(activatorEvent);
        draggingByTouch.current = activatorEvent.type === 'touchstart';
        onRearrange();
        setRevealed(null);
        setDragId(String(active.id));
      }}
      onDragCancel={() => { setDragId(null); }}
      onDragEnd={({ active, over }) => {
        setDragId(null);
        const drop = over?.data.current?.drop as NoteDrop | undefined;
        if (drop) landing.destination(onMove(String(active.id), drop), () => {
          const find = (id: string) => list.current?.querySelector('[data-note-id="' + CSS.escape(id) + '"]');
          return find(String(active.id)) ?? find(drop.id)?.querySelector('.note-row :is(svg,.page-emoji)') ?? null;
        });
      }}>
      <ul ref={list} className="note-list" aria-label="Notes" data-moving={Boolean(dragged)}
        onFocusCapture={event => setFocused(event.target.closest('li')?.dataset.noteId)}
        onBlurCapture={() => setFocused(undefined)}
        style={windowed ? { position: 'relative', height: range.height ? rows.length * range.height + extra : undefined }
          : { paddingBlockEnd: extra || undefined }}>
        {mounted.map(({ row: { note, depth }, index }) => (
          <TreeRow key={note.id} index={index} count={rows.length} note={note} depth={depth} active={note.id === activeId} busy={busy} onMenu={onMenu}
            offset={windowed && range.height ? index * range.height : undefined}
            acceptsDrop={!!dragged && !blockedDrops?.has(note.id)}
            database={databases.has(note.id)} expanded={parents.has(note.id) && !databases.has(note.id) ? !collapsed.has(note.id) : undefined}
            side={revealed?.id === note.id ? revealed.side : null} actions={actions} onToggle={toggleBranch} onReveal={revealRow} />
        ))}
      </ul>
      <DragOverlay dropAnimation={landing.land}>
        {dragged ? <div className="drag-preview"><NoteRowContents note={dragged} showDate={!parents.has(dragged.id)}
          database={databases.has(dragged.id)} /></div> : null}
      </DragOverlay>
    </DndContext>
  );
}

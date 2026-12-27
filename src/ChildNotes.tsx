import { useLanding } from './useLanding';
import { t } from './language';
import { closestCenter, DndContext, DragOverlay, MouseSensor, pointerWithin, useDraggable, useDroppable, type CollisionDetection,
  type DragEndEvent, type DragMoveEvent } from '@dnd-kit/core';
import { ArrowUpRight, GripVertical } from 'lucide-react';
import { NodeSelection, Selection } from '@milkdown/kit/prose/state';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject, type SyntheticEvent } from 'react';
import {
  blockLabel, bodyDropPoint, canMoveToList, childRows, moveBodyBlock, moveChildRows, readChildLayoutView, restoreChildBlock,
  type BodyBlock, type ChildLayoutView, type ChildRow,
} from './childNoteLayout';
import { DesktopBlockSelection, moveDesktopSelection } from './desktopBlockSelection';
import { DesktopElementMenu, type ElementMenuActions, type ElementMenuTarget } from './DesktopElementMenu';
import { isListItem, listItemDropPoint, moveListItem } from './listItemDrag';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { Button } from './ui';
import { useReorderableRow, useRowReordering } from './useRowReordering';

const bodyId = 'note-body';
const sourceId = 'source:body';
const marginSweepDistance = 6;
type Edge = 'before' | 'after';
type DropMark = { id: string; edge?: Edge; line?: number; width?: number; left?: number };
type ActivateBlock = (block: BodyBlock, event: SyntheticEvent, name: 'onMouseDown' | 'onTouchStart') => boolean;
type Sweep = {
  pointerId: number; gutter: HTMLDivElement; layout: ChildLayoutView; anchor: BodyBlock;
  y: number; crossedBlock: boolean; initialY: number; canSweep: boolean;
};

class BodyMouseSensor extends MouseSensor {
  constructor(props: ConstructorParameters<typeof MouseSensor>[0]) {
    const gutter = props.event.target instanceof Element && props.event.target.closest('.desktop-block-gutter');
    super(String(props.active).startsWith('source:') && !gutter
      ? { ...props, options: { ...props.options, activationConstraint: { delay: 225, tolerance: 8 } } }
      : props);
  }
}

function rowLabel(row: ChildRow) {
  return 'note' in row ? noteTitle(row.note) : blockLabel(row.block);
}

function RowContent({ row }: { row: ChildRow }) {
  if ('note' in row) return <>
    <NoteIcon value={noteIcon(row.note)} size={19} />
    <span>{rowLabel(row)}</span>
    <ArrowUpRight size={14} aria-hidden="true" />
  </>;
  return row.block.type.name === 'hr' ? <span className="child-divider-line" aria-hidden="true" /> : <span>{rowLabel(row)}</span>;
}

function ChildListRow({ row, disabled, edge, onOpen, onMenu }: {
  row: ChildRow; disabled: boolean; edge?: Edge; onOpen: (id: string) => void;
  onMenu?: (event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const { row: rowRef, setActivatorNodeRef, attributes, listeners, isDragging } = useReorderableRow<HTMLLIElement>(row.id, disabled);
  const linked = 'note' in row;
  return <li className="child-layout-row" ref={rowRef} data-dragging={isDragging || undefined} data-drop={edge}>
    <Button className={linked ? 'child-link' : 'child-link child-decoration'} ref={setActivatorNodeRef}
      data-note-open-id={linked ? row.note.id : undefined}
      {...attributes} {...listeners} aria-label={linked ? undefined : rowLabel(row)}
      aria-roledescription={linked ? t("przeciągana notatka") : t("przeciągany element")}
      onContextMenu={onMenu} onKeyDown={event => {
        if (onMenu && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) onMenu(event);
        // Enter follows a link. Space still starts keyboard reordering.
        else if (!linked || event.key !== 'Enter') listeners?.onKeyDown?.(event);
      }}
      onClick={linked ? () => onOpen(row.note.id) : undefined}>
      <RowContent row={row} />
    </Button>
  </li>;
}

// A single pointer can drag only one block. Register one source for the
// editor and bind its DOM node at pickup. Using character offsets as React
// keys used to unmount every following drag source on each keystroke.
function BodySource({ activate, source }: {
  activate: RefObject<ActivateBlock | null>; source: RefObject<BodyBlock | null>;
}) {
  const { setNodeRef, listeners } = useDraggable({ id: sourceId });
  useImperativeHandle(activate, () => (block, event, name) => {
    const start = listeners?.[name];
    if (!start) return false;
    source.current = block;
    setNodeRef(block.element);
    start(event);
    return true;
  }, [setNodeRef, listeners, source]);
  return null;
}

function EditorBody({ root, line, width, left, start, click, desktop, hover, leave, gutter, onMenu }: {
  root: RefObject<HTMLDivElement | null>; line?: number; width?: number; left?: number; desktop?: boolean;
  start: (event: SyntheticEvent, name: 'onMouseDown' | 'onTouchStart') => void; click: (event: MouseEvent) => void;
  hover: (event: MouseEvent) => void; leave: () => void; gutter?: React.ReactNode;
  onMenu?: (event: MouseEvent) => void;
}) {
  const { setNodeRef } = useDroppable({ id: bodyId });
  return <div ref={setNodeRef} className="child-layout-body" onMouseMove={desktop ? hover : undefined}
    onMouseLeave={desktop ? leave : undefined} onContextMenu={onMenu}>
    <div ref={root} className="editor-root" onMouseDownCapture={event => start(event, 'onMouseDown')}
      onTouchStartCapture={event => start(event, 'onTouchStart')} onClickCapture={click}
      onKeyDownCapture={event => {
        if (!desktop && event.key === 'Escape' && event.target instanceof HTMLElement) event.target.blur();
      }} />
    {gutter}
    {line !== undefined && <span className="child-body-drop" style={{ top: line, insetInlineStart: left, width }} aria-hidden="true" />}
  </div>;
}

// Blocks are in document order. Inspect the two neighbours and their enclosing
// containers so list items and expanded toggles take priority over their parent.
function verticalBlock(blocks: BodyBlock[], y: number, nearest: boolean) {
  let start = 0, end = blocks.length;
  while (start < end) {
    const mid = (start + end) >>> 1;
    if (blocks[mid]!.element.getBoundingClientRect().top <= y) start = mid + 1;
    else end = mid;
  }
  let candidate: BodyBlock | undefined;
  let gap = Infinity;
  for (const index of [start - 1, start]) {
    const body = blocks[index];
    if (!body) continue;
    const rect = body.element.getBoundingClientRect();
    if (rect.height && rect.top <= y && y < rect.bottom) return body;
    const distance = Math.min(Math.abs(rect.top - y), Math.abs(rect.bottom - y));
    if (rect.height && distance < gap) { gap = distance; candidate = body; }
  }
  const before = blocks[start - 1], after = blocks[start];
  // Resolve row gaps before the enclosing list can take the grip.
  if (before && after && isListItem(before.block) && isListItem(after.block) &&
      after.element.parentElement?.contains(before.element)) return candidate;
  if (before) {
    for (let parent = before.element.parentElement; parent && !parent.classList.contains('ProseMirror'); parent = parent.parentElement) {
      const container = blocks.find(block => block.element === parent);
      if (container && container.element.getBoundingClientRect().bottom > y) return container;
    }
  }
  return nearest ? candidate : undefined;
}

export function ChildNoteLayout({ view, notes, root, disabled, reading, desktop, onOpen, context, canAppend, onDropBlocks }: {
  view: ChildLayoutView | null; notes: Note[]; root: RefObject<HTMLDivElement | null>;
  disabled: boolean; reading?: boolean; desktop?: boolean; onOpen: (id: string) => void;
  context: ElementMenuActions;
  canAppend: (id: string) => boolean;
  onDropBlocks: (id: string, range: Selection) => Promise<void>;
}) {
  const [activeId, setActiveId] = useState<string>();
  const [mark, setMark] = useState<DropMark>();
  const [hovered, setHovered] = useState<BodyBlock>();
  const [menu, setMenu] = useState<ElementMenuTarget>();
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const dropColumn = useRef(0);
  const activate = useRef<ActivateBlock>(null);
  const picked = useRef<BodyBlock>(null);
  const pendingClick = useRef(false);
  const lastTouch = useRef(-Infinity);
  const sweep = useRef<Sweep | null>(null);
  const scrollFrame = useRef(0);
  const draggingSelection = useRef<DesktopBlockSelection | null>(null);
  const rows = childRows(view?.doc, notes);
  const rowIds = rows.map(row => row.id);
  const sensors = useRowReordering([...rowIds, bodyId], 225, BodyMouseSensor);
  const inBody = (id: string) => id === sourceId ? picked.current ?? undefined : undefined;
  const hoverFrame = useRef(0);
  useLayoutEffect(() => () => cancelAnimationFrame(hoverFrame.current), [view, activeId]);

  function blockAt(target: Element, y?: number, blocks = view?.blocks ?? []) {
    if (y !== undefined && target.closest('.desktop-block-gutter')) return verticalBlock(blocks, y, false);
    if (y !== undefined && target.matches('.managed-list')) {
      const rows = blocks.filter(block => isListItem(block.block) && target.contains(block.element));
      if (rows.length) return verticalBlock(rows, y, true);
    }
    for (let i = blocks.length - 1; i >= 0; i--) if (blocks[i]!.element.contains(target)) return blocks[i];
  }

  function hoverBody(event: MouseEvent) {
    const { target, clientY } = event;
    if (activeId || sweep.current || !(target instanceof Element)) return;
    cancelAnimationFrame(hoverFrame.current);
    hoverFrame.current = requestAnimationFrame(() => {
      if (!sweep.current && target.isConnected) setHovered(blockAt(target, clientY));
    });
  }

  function bodyMenu(event: MouseEvent) {
    if (!view || !(event.target instanceof Element) || event.target.closest('input, textarea, select')) return;
    const layout = readChildLayoutView(view.editor);
    const source = blockAt(event.target, event.clientY, layout.blocks);
    if (!source) return;
    event.preventDefault();
    setMenu({ source, trigger: view.editor.dom, point: { x: event.clientX, y: event.clientY } });
  }

  function selectedRange(source: BodyBlock) {
    const selection = view?.editor.state.selection;
    return selection instanceof DesktopBlockSelection && source.at >= selection.from &&
      source.at + source.block.nodeSize <= selection.to ? selection : null;
  }

  function selectedNodeAt(source: BodyBlock, blocks: BodyBlock[]) {
    const selection = view?.editor.state.selection;
    if (!(selection instanceof NodeSelection) || source.at < selection.from || source.at >= selection.to) return;
    return blocks.find(block => block.at === selection.from && block.block === selection.node);
  }

  function stopSweep() {
    const current = sweep.current;
    sweep.current = null;
    cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = 0;
    if (current?.gutter.hasPointerCapture(current.pointerId)) current.gutter.releasePointerCapture(current.pointerId);
  }

  useLayoutEffect(() => stopSweep, [view?.editor, desktop, disabled]);

  function clickMargin(source: BodyBlock) {
    if (!view) return;
    const { editor } = view;
    const { doc, selection, tr } = editor.state;
    const block = doc.nodeAt(source.at);
    if (selection instanceof DesktopBlockSelection) {
      const position = block === source.block ? source.at : selection.from;
      tr.setSelection(Selection.near(doc.resolve(position)));
    } else {
      if (block !== source.block || !NodeSelection.isSelectable(block)) return;
      tr.setSelection(NodeSelection.create(doc, source.at));
    }
    editor.dispatch(tr);
    editor.focus();
  }

  function updateSweep(current: Sweep) {
    if (!current.canSweep || current.layout.editor.isDestroyed) return;
    const { editor, blocks } = current.layout;
    const { doc } = editor.state;
    if (doc !== current.layout.doc) { stopSweep(); return; }
    const head = verticalBlock(blocks, current.y, true);
    if (!head) return;
    current.crossedBlock ||= current.anchor.at !== head.at;
    if (!current.crossedBlock) return;
    const selection = DesktopBlockSelection.between(doc, current.anchor.at, head.at);
    if (!selection.eq(editor.state.selection)) editor.dispatch(editor.state.tr.setSelection(selection));
  }

  function startSweep(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.pointerType !== 'mouse' || activeId || !view) return;
    const layout = view.doc === view.editor.state.doc ? view : readChildLayoutView(view.editor);
    const onGrip = event.target instanceof Element && !!event.target.closest('.desktop-block-grip');
    const hit = onGrip ? layout.blocks.find(block => block.at === hovered?.at) : verticalBlock(layout.blocks, event.clientY, true);
    if (!hit) return;
    const selectedNode = selectedNodeAt(hit, layout.blocks);
    const source = selectedNode ?? hit;
    event.currentTarget.setPointerCapture(event.pointerId);
    sweep.current = { pointerId: event.pointerId, gutter: event.currentTarget, layout, anchor: source,
      y: event.clientY, initialY: event.clientY, crossedBlock: false,
      canSweep: event.target === event.currentTarget && !selectedNode && !selectedRange(source) };
    view.editor.focus();
  }

  function moveSweep(event: PointerEvent<HTMLDivElement>) {
    const current = sweep.current;
    if (!current?.canSweep || current.pointerId !== event.pointerId) return;
    current.y = event.clientY;
    updateSweep(current);
    if (!current.crossedBlock && Math.abs(current.y - current.initialY) <= marginSweepDistance) return;
    if (scrollFrame.current) return;
    const scroll = () => {
      scrollFrame.current = 0;
      if (sweep.current !== current) return;
      const top = 72;
      const bottom = window.innerHeight - 36;
      const distance = current.y < top ? current.y - top : current.y > bottom ? current.y - bottom : 0;
      if (!distance) return;
      const previous = window.scrollY;
      window.scrollBy(0, Math.max(-18, Math.min(18, distance / 3)));
      if (window.scrollY === previous) return;
      updateSweep(current);
      scrollFrame.current = requestAnimationFrame(scroll);
    };
    scroll();
  }

  function startBody(event: SyntheticEvent, name: 'onMouseDown' | 'onTouchStart') {
    pendingClick.current = false;
    if (desktop) {
      const editor = view?.editor;
      if (editor?.state.selection instanceof DesktopBlockSelection && name === 'onMouseDown' && (event as MouseEvent).button === 0) {
        const { clientX, clientY } = event as MouseEvent;
        const hit = editor.posAtCoords({ left: clientX, top: clientY });
        if (hit) editor.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.doc.resolve(hit.pos))));
      }
      return;
    }
    if (name === 'onTouchStart') lastTouch.current = performance.now();
    else if (performance.now() - lastTouch.current < 700 || (event as MouseEvent).button !== 0) return;
    const target = event.target;
    if (!view || view.editor.hasFocus() || document.activeElement?.matches('.note-title') ||
        !(target instanceof Element) || target.closest('a, button, input, textarea, select')) return;
    const block = blockAt(target);
    if (!block || !activate.current?.(block, event, name)) return;
    if (name === 'onMouseDown') {
      // Keep ProseMirror from starting a selection until the press resolves to a click.
      event.preventDefault();
      event.stopPropagation();
      pendingClick.current = true;
    }
  }

  function clickBody(event: MouseEvent) {
    if (!pendingClick.current || !view) return;
    pendingClick.current = false;
    const { editor } = view;
    const hit = editor.posAtCoords({ left: event.clientX, top: event.clientY });
    if (hit) editor.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.doc.resolve(hit.pos))));
    editor.focus();
  }
  const edgeAt = (event: DragMoveEvent | DragEndEvent): Edge => {
    if (!event.over) return 'before';
    const { top, height } = event.over.rect;
    if (pointer.current) return pointer.current.y >= top + height / 2 ? 'after' : 'before';
    const from = rowIds.indexOf(String(event.active.id));
    return from >= 0 && from < rowIds.indexOf(String(event.over.id)) ? 'after' : 'before';
  };
  const collision: CollisionDetection = args => {
    pointer.current = args.pointerCoordinates;
    dropColumn.current = args.collisionRect.left;
    const id = String(args.active.id);
    const block = inBody(id);
    const options = { ...args, droppableContainers: args.droppableContainers.filter(target =>
      target.id === bodyId ? Boolean(block || id.startsWith('block:')) : !draggingSelection.current && (!block || canMoveToList(block.block))) };
    return args.pointerCoordinates ? pointerWithin(options) : closestCenter(options);
  };

  function dropPoint(source: BodyBlock | undefined, y: number, range: DesktopBlockSelection | null):
    ReturnType<typeof listItemDropPoint> | ReturnType<typeof bodyDropPoint> {
    if (!view) return;
    const point = bodyDropPoint(view.editor, y, pointer.current?.x);
    if (point.expand === undefined && source && isListItem(source.block) && (!range || range.listItems)) {
      return listItemDropPoint(view.editor, source, dropColumn.current, y, point.container, !range) ?? point;
    }
    return point;
  }

  // The sidebar lives outside this DndContext. Hit-test both lists at the
  // pointer, so the preview's width and grab offset cannot change the target.
  const linkTarget = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => () => linkTarget.current?.removeAttribute('data-content-drop'), []);
  function targetAtPointer(source?: BodyBlock) {
    if (!source || !pointer.current) return null;
    const { x, y } = pointer.current;
    const link = document.elementFromPoint(x, y)?.closest<HTMLElement>(
      '.child-link[data-note-open-id], #notes-sidebar .tree-row[data-note-id], #notes-sidebar .pinned-note[data-note-open-id]');
    const id = link?.dataset.noteOpenId ?? link?.dataset.noteId;
    if (!link || !id || !canAppend(id)) return null;
    // Keep the edges available for placing a divider or heading among child links.
    if (link.classList.contains('child-link') && canMoveToList(source.block) && !draggingSelection.current) {
      const rect = link.getBoundingClientRect();
      if (Math.min(y - rect.top, rect.bottom - y) < 7) return null;
    }
    return {link, id};
  }

  function highlight(link: HTMLElement | null) {
    if (linkTarget.current === link) return;
    linkTarget.current?.removeAttribute('data-content-drop');
    link?.setAttribute('data-content-drop', '');
    linkTarget.current = link;
  }

  function updateMark(event: DragMoveEvent) {
    const target = targetAtPointer(inBody(String(event.active.id)));
    highlight(target?.link ?? null);
    if (target) { setMark(undefined); return; }
    const id = event.over?.id;
    if (!id || id === event.active.id || !view) { setMark(undefined); return; }
    if (id === bodyId) {
      const bounds = root.current?.parentElement?.getBoundingClientRect();
      const y = pointer.current?.y ?? bounds?.top ?? 0;
      const source = inBody(String(event.active.id));
      const range = draggingSelection.current;
      const point = dropPoint(source, y, range);
      const from = range?.from ?? source?.at;
      const to = range?.to ?? (source && source.at + source.block.nodeSize);
      if (point && from !== undefined && to !== undefined && point.position >= from && point.position <= to) {
        setMark(undefined);
        return;
      }
      setMark(point && bounds ? { id, line: point.line - bounds.top,
        width: "width" in point ? point.width : undefined, left: point.left === undefined ? undefined : point.left - bounds.left } : undefined);
    } else setMark({ id: String(id), edge: edgeAt(event) });
  }

  function reset() { highlight(null); setActiveId(undefined); setMark(undefined); draggingSelection.current = null; }

  const landing = useLanding();
  function finish(event: DragEndEvent) {
    const range = draggingSelection.current;
    const id = String(event.active.id);
    const source = inBody(id);
    const target = targetAtPointer(source);
    reset();
    if (!view) return;
    const { editor } = view;
    if (source && (source.at >= editor.state.doc.content.size || editor.state.doc.nodeAt(source.at) !== source.block)) return;
    if (source && target) {
      const selection = range ?? DesktopBlockSelection.between(editor.state.doc, source.at, source.at);
      if (selection instanceof DesktopBlockSelection) {
        landing.destination(onDropBlocks(target.id, selection), () => target.link);
      }
      return;
    }
    if (!event.over || event.active.id === event.over.id) return;
    const from = rows.find(row => row.id === id);
    const kept = rows.filter(row => row !== from);
    if (event.over.id === bodyId) {
      const y = pointer.current?.y ?? editor.dom.getBoundingClientRect().top;
      const point = dropPoint(source, y, range);
      if (!point) return;
      const expand = 'expand' in point ? point.expand : undefined;
      if (range) {
        moveDesktopSelection(editor, range, point.position, expand);
      } else if (source && isListItem(source.block)) {
        moveListItem(editor, source, point);
      } else {
        if (source) moveBodyBlock(editor, source, point);
        else if (from && 'block' in from) restoreChildBlock(editor, kept, from.block, point.position, expand);
      }
      return;
    }
    if (range) return;
    const row = from ?? (source && canMoveToList(source.block) ? { id, block: source.block } : undefined);
    const index = kept.findIndex(item => item.id === event.over?.id);
    if (!row || index < 0) return;
    kept.splice(index + (edgeAt(event) === 'after' ? 1 : 0), 0, row);
    if (source || kept.some((item, index) => rows[index] !== item)) moveChildRows(editor, kept, source);
  }

  const active = rows.find(row => row.id === activeId);
  const activeBlock = activeId && inBody(activeId);
  const hoveredBlock = desktop && !disabled && !reading && !activeId && hovered &&
    view && view.doc === view.editor.state.doc && hovered.element.isConnected && hovered.at < view.doc.content.size &&
    view.doc.nodeAt(hovered.at) === hovered.block ? hovered : undefined;
  const gripBounds = hoveredBlock?.element.getBoundingClientRect();
  const gutter = desktop && view && !disabled && !reading && <div className="desktop-block-gutter"
    data-selection-hover={hoveredBlock && (selectedNodeAt(hoveredBlock, view.blocks) || selectedRange(hoveredBlock)) ? true : undefined}
    onPointerDown={startSweep} onPointerMove={moveSweep}
    onPointerUp={event => {
      const current = sweep.current;
      if (!current || event.pointerId !== current.pointerId) return;
      current.y = event.clientY;
      updateSweep(current);
      if (sweep.current === current && !current.crossedBlock) clickMargin(current.anchor);
      stopSweep();
    }} onLostPointerCapture={stopSweep}
    onMouseDown={event => {
      const current = sweep.current;
      if (event.button !== 0 || activeId || !current) return;
      if (!current.canSweep) activate.current?.(current.anchor, event, 'onMouseDown');
      event.preventDefault();
    }} onClick={event => {
      if (event.detail === 0 && hoveredBlock && !activeId) clickMargin(hoveredBlock);
    }}>
    <div className="desktop-block-drag-zone">
      {hoveredBlock && gripBounds && root.current && <Button className="desktop-block-grip"
        style={{ top: gripBounds.top - root.current.getBoundingClientRect().top }}
        aria-label={t("Zaznacz lub przeciągnij blok")}>
        <GripVertical size={15} aria-hidden="true" />
      </Button>}
    </div>
  </div>;
  return <DndContext sensors={sensors} collisionDetection={collision}
    accessibility={{ screenReaderInstructions: {
      draggable: t("Spacja podnosi i odkłada element. Użyj strzałek w górę i w dół, żeby zmienić miejsce. Escape anuluje przenoszenie."),
    } }}
    onDragStart={({ active, activatorEvent }) => {
      landing.pickup(activatorEvent);
      const id = String(active.id);
      const source = inBody(id);
      if (source) {
        stopSweep();
        pendingClick.current = false;
        const range = desktop ? selectedRange(source) : null;
        draggingSelection.current = range && range.blocks().length > 1 ? range : null;
        if (!draggingSelection.current) view?.editor.dom.blur();
      }
      setActiveId(id);
    }} onDragMove={updateMark} onDragOver={updateMark}
    onDragCancel={reset} onDragEnd={finish}>
    <div hidden={disabled}>
      {rows.length > 0 && <ul className="child-links" aria-label={t("Notatki podrzędne")}>
        {rows.map(row => <ChildListRow key={row.id} row={row} onOpen={onOpen} disabled={!view || !!reading}
          onMenu={desktop && view && !disabled && !reading ? event => {
            event.preventDefault();
            const point = 'clientX' in event ? { x: event.clientX, y: event.clientY } : undefined;
            setMenu({ row, trigger: event.currentTarget, point });
          } : undefined}
          edge={mark?.id === row.id ? mark.edge : undefined} />)}
      </ul>}
      <EditorBody root={root} line={mark?.line} width={mark?.width} left={mark?.left} start={startBody} click={clickBody}
        desktop={desktop} hover={hoverBody} leave={() => { cancelAnimationFrame(hoverFrame.current); setHovered(undefined); }} gutter={gutter}
        onMenu={desktop && !disabled && !reading ? bodyMenu : undefined} />
      {view && !disabled && !reading && <BodySource activate={activate} source={picked} />}
      {desktop && view && !disabled && !reading && menu && <DesktopElementMenu target={menu} editor={view.editor}
        notes={notes} controls={context} onClose={() => setMenu(undefined)} />}
    </div>
    <DragOverlay dropAnimation={landing.land}>
      {active || activeBlock ? <div className="child-layout-preview" aria-hidden="true">
        {draggingSelection.current
          ? draggingSelection.current.blocks().map(({ node, at }) => <div key={at}>{blockLabel(node)}</div>)
          : active ? rowLabel(active) : activeBlock && blockLabel(activeBlock.block)}
      </div> : null}
    </DragOverlay>
  </DndContext>;
}

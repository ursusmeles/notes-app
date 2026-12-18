import { isQuickEntry, useQuickEntry } from './QuickEntry';
import { createPortal } from 'react-dom';
import { useEntryMarker, useEntryActions } from './EntryActions';
import { useRelations } from './DatabaseRelations';
import { DatabaseGallery, DatabaseTimeline } from './DatabaseLayouts';
import { useRowGroups, GroupHeader, groupColumns, groupValue } from './databaseGroups';
import { configureView, layouts, type Layout } from './viewOptions';
import { useLanding } from './useLanding';
import { useViewOffset } from './useTabPosition';
import { locale, t } from './language';
import {
  DndContext, DragOverlay, MouseSensor, pointerWithin, useDraggable, useDroppable, type CollisionDetection,
} from '@dnd-kit/core';
import {
  ChevronDown, ChevronRight, ChevronsUpDown, CheckSquare, Square, ArrowDownUp, ArrowUpRight, Columns3, Ellipsis, ExternalLink, Eye, EyeOff,
  GripVertical, ListFilter, Pencil, Plus, Settings2, SlidersHorizontal, SquareCheck, Table2, Trash2,
} from 'lucide-react';
import { lazy, Suspense, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { DatabaseCalendar, todayDateKey } from './DatabaseCalendar';
import { CellValue, CheckboxCell, EditCellDialog, DatabaseDialog, PropertyIcon } from './DatabaseCells';

import {
  boardGroup, calendarDate, columnSize, columnSizes, columnSizing, columnWidth, databaseProperties, entryValues,
  formatValue, listCheckbox, makeProperty, moveItem, readCell, readDatabaseData, rowWithFormulas, sumColumn, supportsColumnSummary, viewColumns, viewRows,
  type Column, type Database, type Property, type Row, type Value, type Values, type View,
} from './databaseModel';
import { HorizontalPane } from './DatabaseScrollbar';
import { KanbanScroll } from './KanbanScroll';
import { IconPicker, NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { NewNoteButton } from './NoteTemplates';
import { notebookStorageKey } from './notes';
import { Button } from './ui';
import { useRowReordering } from './useRowReordering';

const PropertiesDialog = lazy(() => import('./DatabaseSettings').then(m => ({ default: m.PropertiesDialog })));
const PropertyDialog = lazy(() => import('./DatabaseSettings').then(m => ({ default: m.PropertyDialog })));
const RulesDialog = lazy(() => import('./DatabaseSettings').then(m => ({ default: m.RulesDialog })));
const ViewDialog = lazy(() => import('./DatabaseSettings').then(m => ({ default: m.ViewDialog })));

type ChangeValue = (id: string, property: Property, value: Value) => Promise<void>;
type Cell = { row: Row; property: Property; anchor: DOMRect };
type OpenCell = (row: Row, property: Property, event: MouseEvent<HTMLButtonElement>) => void;
type Panel = 'view' | 'new-view' | 'properties' | 'filters' | 'sorts' | 'property';
type ToggleSummary = (columnId: string, enabled: boolean) => void;

function CellEditor({ cell, onChange, onClose, onError }: { cell: Cell; onChange: ChangeValue; onClose: () => void; onError: () => void }) {
  const { row, property, anchor } = cell;
  // Keep archived links while editing the visible choices. Clear removes all.
  const value = property.type === 'relation' ? readDatabaseData(row.note).values?.[property.id] ?? null : readCell(row, property);
  if (property.type === 'icon') return <IconPicker value={row.note.icon} onClose={onClose} onSelect={next => {
    void onChange(row.note.id, property, next).then(onClose).catch(onError);
  }} />;
  return <EditCellDialog property={property} value={value} anchor={anchor} onClose={onClose} onSave={next => onChange(row.note.id, property, next)} />;
}

function CellControl({ row, property, onEdit, onToggle, onOpen, compact }: {
  row: Row; property: Property; onEdit: OpenCell; onToggle: ChangeValue; onOpen?: (id: string) => void; compact?: boolean;
}) {
  const value = readCell(row, property);
  if (isQuickEntry(row)) {
    if (property.type === 'title') return row.quickTitle;
    return value == null ? null : <CellValue property={property} value={value} readOnly/>;
  }
  if (!writable(property)) return <span className="db-formula-value">
    {value === null ? <span className="db-empty-cell">—</span> : <CellValue property={property} value={value} />}
  </span>;
  const edit = (event: MouseEvent<HTMLButtonElement>) => onEdit(row, property, event);
  const label = `${property.name}: ${noteTitle(row.note)}`;
  if (property.type === 'checkbox') return <CheckboxCell label={label} checked={value === true} onChange={value => onToggle(row.note.id, property, value)} />;
  if (property.type === 'url' && value) return <div className="db-cell-pair">
    <CellValue property={property} value={value} />
    <Button className="db-cell-aux" aria-label={t("Edytuj {0}", label)} onClick={edit}><Pencil size={13} aria-hidden="true" /></Button>
  </div>;
  if (property.type === 'title' && onOpen) return <div className="db-cell-pair">
    <Button className="db-cell-button db-title-cell" aria-label={t("Edytuj {0}", label)} onClick={edit}><span>{noteTitle(row.note)}</span></Button>
    <Button className="db-cell-aux" data-note-open-id={row.note.id} aria-label={t("Otwórz: {0}", noteTitle(row.note))} title={t("Otwórz notatkę")} onClick={() => onOpen(row.note.id)}>
      <ArrowUpRight size={15} aria-hidden="true" />
    </Button>
  </div>;
  const empty = value == null || value === '' || (Array.isArray(value) && !value.length);
  return <Button className="db-cell-button" data-empty={empty || undefined} aria-label={t("Edytuj {0}", label)} onClick={edit}>
    {empty && property.type !== 'icon' ? <span className="db-empty-cell" aria-hidden="true">—</span> : <CellValue compact={compact} property={property} value={value} />}
  </Button>;
}

function ColumnSummary({ column, property, rows, onToggle, showName = false }: {
  column: Column; property: Property; rows: Row[]; onToggle: ToggleSummary; showName?: boolean;
}) {
  const enabled = column.summary !== false;
  const total = useMemo(() => enabled ? sumColumn(rows, property) : null, [enabled, rows, property]);
  const value = total === null ? '' : formatValue(total, property);
  const label = enabled ? t("Ukryj sumę: {0}", property.name) : t("Pokaż sumę: {0}", property.name);
  return <div className="db-column-summary">
    <Button className="db-summary-toggle" aria-label={label} title={label} onClick={() => onToggle(column.id, !enabled)}>
      {enabled ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
    </Button>
    {value && <span className="db-summary-value" title={t("Suma {0}: {1}", property.name, value)}>
      <small>{showName ? property.name : t("Suma")}</small><span>{value}</span>
    </span>}
  </div>;
}

function DatabaseTable({ view, properties, rows, filtered, onOpen, onEdit, onToggle, onAddProperty, onResize, onSummary }: {
  view: View; properties: Property[]; rows: Row[]; filtered: boolean; onOpen: (id: string) => void;
  onEdit: OpenCell; onToggle: ChangeValue; onAddProperty?: () => void; onResize: (id: string, width: number) => void; onSummary: ToggleSummary;
}) {
  const marker = useEntryMarker();
  const groups = useRowGroups(rows, properties.find(field => field.id === view.groupBy));
  const drag = useRef<{ id: string; x: number; width: number; next: number } | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const [preview, setPreview] = useState<{ id: string; width: number } | null>(null);
  const columns = viewColumns(view, properties).filter(column => !column.hidden || column.id === 'title')
    .map(column => ({ column, property: properties.find(entry => entry.id === column.id)!,
      sizing: preview?.id === column.id ? 'fixed' : columnSizing(column) }));
  const widthFor = (column: Column) => preview?.id === column.id ? preview.width : column.width;
  const primarySort = view.sorts[0];

  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    drag.current.next = columnWidth(drag.current.width + event.clientX - drag.current.x);
    if (!frame.current) frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (drag.current) setPreview({ id: drag.current.id, width: drag.current.next });
    });
  }

  function finish(cancel = false) {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    setPreview(null);
    if (!cancel && current.next !== current.width) onResize(current.id, current.next);
  }

  return <HorizontalPane className="db-scroll" tabIndex={0} role="region" aria-label={t("Przewijana tabela wpisów")}>
    <table className="db-table" aria-label={view.name}
      data-fit-columns={columns.some(({ sizing }) => sizing !== 'fixed') || undefined}
      data-auto-columns={columns.some(({ sizing }) => sizing === 'auto') || undefined} style={{
      '--table-width': `${columns.reduce((total, { column }) => total + widthFor(column), onAddProperty ? 44 : 0)}px`,
      '--table-touch-width': `${columns.reduce((total, { column }) => total + columnSizes[columnSize(column.width)], 44)}px`,
    } as CSSProperties}>
      <colgroup>{columns.map(({ column, sizing }) => <col key={column.id} className="db-table-column"
        data-mobile-min={sizing === 'min' || undefined} data-auto={sizing === 'auto' || undefined} style={{
        '--column-width': `${widthFor(column)}px`, '--column-touch-width': `${columnSizes[columnSize(column.width)]}px`,
      } as CSSProperties} />)}{onAddProperty && <col />}</colgroup>
      <thead><tr>{columns.map(({ column, property, sizing }) => {
        const iconOnly = property.type === 'icon' || property.type === 'checkbox';
        return <th scope="col" key={column.id} data-type={property.type} data-mobile-min={sizing === 'min' || undefined}
          data-auto={sizing === 'auto' || undefined} aria-label={property.name}
          aria-sort={primarySort?.property === column.id ? primarySort.direction === 'asc' ? 'ascending' : 'descending' : undefined}>
          <div className="db-column-heading" title={property.name} data-icon-only={iconOnly || undefined}>
            <PropertyIcon type={property.type} />{iconOnly ? null : <span>{property.name}</span>}
          </div>
          <button type="button" className="db-resize" aria-label={t("Zmień szerokość: {0}", property.name)} role="separator" aria-orientation="vertical"
            aria-valuemin={52} aria-valuemax={800} aria-valuenow={widthFor(column)}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0) return;
              event.preventDefault();
              const width = sizing !== 'fixed' ? Math.round(event.currentTarget.parentElement!.getBoundingClientRect().width) : widthFor(column);
              drag.current = { id: column.id, x: event.clientX, width, next: width };
              event.currentTarget.setPointerCapture(event.pointerId);
            }} onPointerMove={move} onPointerUp={() => finish()} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const width = sizing !== 'fixed' ? event.currentTarget.parentElement!.getBoundingClientRect().width : widthFor(column);
              onResize(column.id, columnWidth(width + (event.key === 'ArrowLeft' ? -12 : 12)));
            }}><GripVertical size={13} strokeWidth={1.6} aria-hidden="true" /></button>
        </th>;
      })}{onAddProperty && <th scope="col"><Button className="db-square" aria-label={t("Dodaj właściwość")} onClick={onAddProperty}><Plus size={17} aria-hidden="true" /></Button></th>}</tr></thead>
      {(groups.length ? groups : [null]).map(group => <tbody key={group?.id ?? ''}>
        {group && <tr className="db-table-group"><th scope="rowgroup" colSpan={columns.length + (onAddProperty ? 1 : 0)}>
          <GroupHeader group={group}/>
        </th></tr>}
        {!group?.closed && (group?.rows ?? rows).map(row => <tr key={row.note.id} {...(isQuickEntry(row) ? {} : marker(row.note.id))}>
          {columns.map(({ column, property, sizing }) =>
            <td key={column.id} data-type={property.type} data-mobile-min={sizing === 'min' || undefined} data-auto={sizing === 'auto' || undefined}>
              <div className="db-table-cell"><CellControl row={row} property={property} onEdit={onEdit} onToggle={onToggle} onOpen={onOpen} /></div>
            </td>)}{onAddProperty && <td />}
        </tr>)}
      </tbody>)}
      {rows.length && columns.some(({ property }) => supportsColumnSummary(property)) ? <tfoot className="db-table-summary"><tr>
        {columns.map(({ column, property, sizing }) => <td key={column.id} data-mobile-min={sizing === 'min' || undefined}
          data-auto={sizing === 'auto' || undefined}>{supportsColumnSummary(property)
          ? <ColumnSummary column={column} property={property} rows={rows} onToggle={onSummary} /> : null}</td>)}{onAddProperty && <td />}
      </tr></tfoot> : !rows.length && filtered ? <tfoot><tr>
        <td colSpan={columns.length + (onAddProperty ? 1 : 0)} className="db-table-message">{t("Brak wpisów pasujących do filtrów.")}</td>
      </tr></tfoot> : null}
    </table>
  </HorizontalPane>;
}

type ListProps = {
  view: View; properties: Property[]; checkbox?: Property; rows: Row[]; filtered: boolean;
  onOpen: (id: string) => void; onEdit: OpenCell; onToggle: ChangeValue; onSummary: ToggleSummary;
};

function DatabaseList(props: ListProps) {
  const groups = useRowGroups(props.rows, props.properties.find(field => field.id === props.view.groupBy));
  if (!groups.length) return <DatabaseListRows {...props}/>;
  return <>{groups.map(group => <section key={group.id} className="db-list-group">
    <GroupHeader group={group}/>
    {!group.closed && <DatabaseListRows {...props} rows={group.rows}/>}
  </section>)}</>;
}

function DatabaseListRows({ view, properties, checkbox, rows, filtered, onOpen, onEdit, onToggle, onSummary }: ListProps) {
  const marker = useEntryMarker();
  const columns = viewColumns(view, properties);
  const titleColumn = columns.find(column => column.id === 'title');
  const titleSizing = columnSizing(titleColumn, true);
  const titleWidth = columnWidth(titleColumn?.width ?? columnSizes.l);
  const details = columns.flatMap(column => {
    if (column.hidden || column.id === 'title' || column.id === checkbox?.id) return [];
    const property = properties.find(entry => entry.id === column.id);
    if (!property) return [];
    const sizing = columnSizing(column);
    return [{ property, column, attributes: {
      'data-type': property.type, 'data-mobile-min': sizing === 'min' || undefined, 'data-auto': sizing === 'auto' || undefined,
      style: { '--list-property-width': `${columnWidth(column.width)}px` } as CSSProperties,
    } }];
  });
  const list = useRef<HTMLUListElement>(null);
  const positions = useRef<Map<Element, number> | null>(null);
  const focus = useRef<HTMLInputElement | null>(null);
  function visibleRows() {
    const element = list.current;
    const first = element?.firstElementChild;
    const visible = new Map<Element, number>();
    if (!element || !first) return visible;
    const { top } = element.getBoundingClientRect();
    const height = first.getBoundingClientRect().height || 1;
    const from = Math.max(0, Math.floor(-top / height) - 1);
    const end = Math.min(element.childElementCount, Math.ceil((innerHeight - top) / height) + 1);
    for (let i = from; i < end; i++) {
      const row = element.children[i]!;
      if (row.hasAttribute('inert')) continue;
      visible.set(row, row.getBoundingClientRect().top);
    }
    return visible;
  }
  useLayoutEffect(() => {
    const before = positions.current;
    if (!before) return;
    positions.current = null;
    const after = visibleRows();
    for (const [row, y] of after) {
      const old = before.get(row);
      if (old === undefined || Math.abs(old - y) < 1) continue;
      row.animate([{ transform: 'translateY(' + (old - y) + 'px)' }, { transform: 'none' }],
        { duration: 160, easing: 'cubic-bezier(.15,.7,.25,1)' });
    }
    for (const [row, y] of before) {
      if (after.has(row) || y < 0 || y > innerHeight || !list.current) continue;
      const ghost = row.cloneNode(true) as HTMLElement;
      ghost.inert = true;
      ghost.removeAttribute('data-db-entry');
      ghost.removeAttribute('data-picked');
      ghost.querySelectorAll('[data-note-open-id]').forEach(node => node.removeAttribute('data-note-open-id'));
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.cssText = 'position:absolute;inset-inline:0;top:' + (y - list.current.getBoundingClientRect().top) + 'px';
      list.current.append(ghost);
      ghost.animate([{ opacity: .8 }, { opacity: 0 }], { duration: 110 }).finished.then(() => ghost.remove(), () => ghost.remove());
    }
  }, [rows]);
  async function check(row: Row, value: boolean) {
    if (!checkbox) return;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) positions.current = visibleRows();
    const input = document.activeElement;
    if (input instanceof HTMLInputElement && input.matches(':focus-visible')) focus.current = input;
    try { await onToggle(row.note.id, checkbox, value); }
    catch (error) { positions.current = null; throw error; }
    finally {
      const target = focus.current;
      focus.current = null;
      if (target) requestAnimationFrame(() => {
        if (target.isConnected && document.activeElement === document.body) target.focus({ preventScroll: true });
      });
    }
  }
  const titleStyle = {
    '--list-title-width': `${titleWidth}px`,
    '--list-title-share': `${Math.min(titleWidth / columnSizes.xl, 1) * 58}cqi`,
  } as CSSProperties;

  return <HorizontalPane className="db-list-content" style={titleStyle} scrollbar={titleSizing === 'min'}>
    <ul ref={list} className="db-list" data-checkbox={checkbox ? true : undefined} aria-label={view.name} data-auto={titleSizing === 'auto' || undefined}
      data-mobile-title-min={titleSizing === 'min' || undefined} data-properties={details.length > 0 || undefined}>
      {rows.map(row => {
        if (isQuickEntry(row)) return <li className="db-list-row" key={row.note.id}>
          {checkbox && <span/>}{row.quickTitle}
        </li>;
        const title = noteTitle(row.note);
        const checked = checkbox && readCell(row, checkbox) === true;
        return <li className="db-list-row" key={row.note.id} {...marker(row.note.id)} data-done={checked || undefined}>
          {checkbox && <CheckboxCell label={`${checkbox.name}: ${title}`} checked={!!checked}
            onChange={value => check(row, value)} />}
          <Button className="db-list-title" data-note-open-id={row.note.id} title={title} aria-label={t("Otwórz: {0}", title)} onClick={() => onOpen(row.note.id)}>
            <span>{title}</span>
          </Button>
          {details.length ? <div className="db-list-properties">
            {details.map(({ property, attributes }) => (
              <div className="db-list-property" key={property.id} {...attributes}>
                <CellControl compact row={row} property={property} onEdit={onEdit} onToggle={onToggle} />
              </div>
            ))}
          </div> : null}
        </li>;
      })}
      {rows.length && details.some(({ property }) => supportsColumnSummary(property)) ? <li className="db-list-row db-list-summary">
        <div className="db-list-properties">{details.filter(({ property }) => supportsColumnSummary(property)).map(({ property, column, attributes }) =>
          <div className="db-list-property" key={property.id} {...attributes}>
            <ColumnSummary column={column} property={property} rows={rows} onToggle={onSummary} showName />
          </div>)}</div>
      </li> : null}
    </ul>
    {!rows.length && filtered ? <p className="db-list-empty">{t("Brak wpisów pasujących do filtrów.")}</p> : null}
  </HorizontalPane>;
}

type BoardGroup = ReturnType<typeof useRowGroups>[number];

type BoardProps = {
  property: Property; subGroup?: Property; fields: Property[]; rows: Row[]; onEdit: OpenCell; onOpen: (id: string) => void;
  onCreate?: (values: Values) => void; onChange: ChangeValue; onReorder: (from: string, to: string) => void;
};

function writable(property: Property) {
  return property.type !== 'formula' && property.type !== 'rollup';
}

function BoardCard({ row, group, details, icon, onEdit, onOpen }: {
  row: Row; group: BoardGroup; details: Property[]; icon: boolean; onEdit: OpenCell; onOpen: (id: string) => void;
}) {
  const marker = useEntryMarker();
  const property = group.property;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: JSON.stringify([group.id, row.note.id]), disabled: !writable(property), data: { row, lane: group.id },
  });
  const values = details.flatMap(field => {
    const value = readCell(row, field);
    return value === null || value === '' || (Array.isArray(value) && !value.length) ? [] : [{ field, value }];
  });
  return <article ref={setNodeRef} className="db-card" {...marker(row.note.id)} onClick={event => {
    if (!(event.target as Element).closest('button,a,input')) onOpen(row.note.id);
  }} data-dragging={isDragging || undefined}>
    <div className="db-card-title">
      <Button className="db-card-open" data-note-open-id={row.note.id} onClick={() => onOpen(row.note.id)}>
        {icon && <NoteIcon value={noteIcon(row.note)} size={16} />}<span>{noteTitle(row.note)}</span>
      </Button>
      {writable(property) && <>
        <Button className="db-square db-card-status" title={property.type === 'status' ? t("Zmień status") : property.name}
          onClick={event => onEdit(row, property, event)} aria-label={property.type === 'status'
            ? t("Zmień status: {0}", noteTitle(row.note)) : t("Edytuj {0}", property.name + ' · ' + noteTitle(row.note))}>
          <ChevronsUpDown size={16} aria-hidden="true" />
        </Button>
        <Button className="db-square db-drag-handle" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={t("Przenieś: {0}", noteTitle(row.note))}>
          <GripVertical size={17} aria-hidden="true" />
        </Button>
      </>}
    </div>
    {values.length ? <div className="db-card-details">{values.map(({ field, value }) =>
      <span className="db-card-property" key={field.id} title={field.name}>{field.type === 'checkbox'
        ? <span role="img" aria-label={field.name + ' · ' + formatValue(value, field)}>
          {value ? <CheckSquare size={14} /> : <Square size={14} />}</span>
        : <CellValue property={field} value={value} />}</span>)}</div> : null}
  </article>;
}

const laneId = (id: string) => 'lane:' + id;

function BoardLane({ group, details, icon, dropEdge, onEdit, onOpen, onCreate }: {
  group: BoardGroup; details: Property[]; icon: boolean; dropEdge?: 'before' | 'after';
  onEdit: OpenCell; onOpen: (id: string) => void; onCreate?: () => void;
}) {
  const id = laneId(group.id);
  const reorderable = !!group.id && !!group.property.options?.length;
  const { isOver, setNodeRef: dropRef } = useDroppable({ id, data: { group, reorderable, label: group.label } });
  const { setNodeRef: dragRef, setActivatorNodeRef, listeners, attributes, isDragging } = useDraggable({
    id, disabled: !reorderable, data: { optionId: group.id },
  });
  const lane = useCallback((element: HTMLElement | null) => { dropRef(element); dragRef(element); }, [dragRef, dropRef]);
  return <section className="db-lane" ref={lane} aria-label={group.label} data-group-id={group.id}
    data-closed={group.closed || undefined} data-dragging={isDragging || undefined}
    data-over={isOver && !isDragging && !dropEdge || undefined}
    data-drop={isOver && !isDragging ? dropEdge : undefined}>
    <header>
      {reorderable && <Button className="db-lane-grip db-drag-handle" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={t("Przestaw grupę: {0}", group.label)}><GripVertical size={15} aria-hidden="true" /></Button>}
      <GroupHeader group={group}/>
      {onCreate && <Button className="db-square db-lane-add" aria-label={t("Nowy wpis: {0}", group.label)}
        onClick={onCreate}><Plus size={17} aria-hidden="true" /></Button>}
    </header>
    {!group.closed && <div className="db-cards">{group.rows.map(row => isQuickEntry(row)
      ? <article key={row.note.id} className="db-card">{row.quickTitle}</article>
      : <BoardCard key={row.note.id} row={row} group={group} details={details} icon={icon} onEdit={onEdit} onOpen={onOpen} />)}</div>}
  </section>;
}

const boardCollision: CollisionDetection = args => {
  const lanes = args.active.data.current?.optionId
    ? args.droppableContainers.filter(lane => lane.data.current?.reorderable)
    : args.droppableContainers;
  if (args.pointerCoordinates) return pointerWithin({ ...args, droppableContainers: lanes });
  const center = args.collisionRect.left + args.collisionRect.width / 2;
  return lanes.flatMap(lane => {
    const rect = args.droppableRects.get(lane.id);
    return rect ? [{ id: lane.id, data: { value: Math.abs(rect.left + rect.width / 2 - center) } }] : [];
  }).sort((a, b) => a.data.value - b.data.value);
};

function DatabaseBoard(props: BoardProps) {
  const columns = useRowGroups(props.rows, props.property, true);
  const bands = useRowGroups(props.rows, props.subGroup);
  if (!bands.length) return <BoardRow {...props} groups={columns}/>;
  return <>{groupColumns(columns, bands).map(({ band, lanes }) => <section key={band.id} className="db-board-group">
    <GroupHeader group={band}/>
    {!band.closed && <BoardRow {...props} groups={lanes} band={band}/>}
  </section>)}</>;
}

function BoardRow({ property, fields, groups, band, onEdit, onOpen, onCreate, onChange, onReorder }:
  BoardProps & { groups: BoardGroup[]; band?: BoardGroup }) {
  const landing = useLanding();
  const frame = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<{ row?: Row; lane?: string }>();
  const sensors = useRowReordering(groups.map(group => laneId(group.id)), 180, MouseSensor, 'horizontal');
  const draggedIndex = groups.findIndex(group => laneId(group.id) === dragged?.lane);
  const icon = fields.some(field => field.type === 'icon');
  const details = fields.filter(field => field.type !== 'icon' && field.id !== band?.property.id);
  const allowCreate = [property, band?.property].every(field => !field || writable(field) && field.type !== 'title' && field.type !== 'icon');
  return <div ref={frame}><DndContext sensors={sensors} collisionDetection={boardCollision}
    onDragStart={({ active, activatorEvent }) => {
      landing.pickup(activatorEvent);
      setDragged({ row: active.data.current?.row, lane: String(active.id) });
    }}
    onDragCancel={() => setDragged(undefined)} onDragEnd={({ active, over }) => {
      setDragged(undefined);
      const target = over?.data.current?.group as BoardGroup | undefined;
      if (!target || active.id === over?.id) return;
      const source = active.data.current?.optionId;
      if (typeof source === 'string') {
        if (target.id) onReorder(source, target.id);
      } else {
        const row = active.data.current?.row as Row | undefined;
        const previous = active.data.current?.lane;
        if (!row || target.id === previous) return;
        const next = groupValue(target, row, previous);
        if (target.closed) target.toggle();
        landing.destination(onChange(row.note.id, property, next),
          () => frame.current?.querySelector('[data-group-id="' + CSS.escape(target.id) +
            '"] .db-card-open[data-note-open-id="' + CSS.escape(row.note.id) + '"]')?.closest('article') ?? null);
      }
    }}
    accessibility={{ screenReaderInstructions: { draggable: t("Spacja podnosi lub odkłada element. Użyj strzałek w lewo i w prawo, aby go przenieść.") },
      announcements: { onDragStart: () => t("Podniesiono element."), onDragOver: ({ over }) => over ? t("Grupa {0}.", over.data.current?.label) : undefined,
        onDragEnd: ({ active, over }) => over && active.id !== over.id ? t("Zakończono przenoszenie.") : t("Anulowano przenoszenie."),
        onDragCancel: () => t("Anulowano przenoszenie.") } }}>
    <KanbanScroll>
      {groups.map((group, index) => <BoardLane key={group.id} group={group}
        details={details} icon={icon} dropEdge={draggedIndex < 0 ? undefined : index < draggedIndex ? 'before' : 'after'}
        onEdit={onEdit} onOpen={onOpen} onCreate={allowCreate && onCreate ? () => {
          if (group.closed) group.toggle();
          onCreate({ [property.id]: groupValue(group), ...(band && { [band.property.id]: groupValue(band) }) });
        } : undefined} />)}
    </KanbanScroll>
    <DragOverlay dropAnimation={landing.land}>{dragged?.row ? <div className="db-card db-drag-preview">
      {icon && <NoteIcon value={noteIcon(dragged.row.note)} size={16} />}{noteTitle(dragged.row.note)}
    </div> : draggedIndex >= 0 ? <div className="db-card db-drag-preview">{groups[draggedIndex]!.label}</div> : null}</DragOverlay>
  </DndContext></div>;
}

type EntryFields = { note: Note; properties: Property[]; onChange: ChangeValue };

export function EntryProperties({ storageKey, reading, ...fields }: EntryFields & { storageKey: string; reading: boolean }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(storageKey) === '1');
  function toggle() {
    setCollapsed(!collapsed);
    try {
      if (collapsed) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, '1');
    } catch { /* Keep the disclosure usable when storage is full. */ }
  }
  return <section className="db-entry-properties" aria-label={t("Właściwości wpisu")}>
    <Button className="db-group-header" aria-expanded={!collapsed} onClick={toggle}>
      <ChevronRight className="db-group-chevron" size={14} aria-hidden="true"/>{t("Właściwości")}
    </Button>
    {!collapsed && <div inert={reading}><EntryPropertyFields {...fields}/></div>}
  </section>;
}

function EntryPropertyFields({ note, properties, onChange }: EntryFields) {
  const [cell, setCell] = useState<Cell | null>(null);
  const [error, setError] = useState(false);
  const row = rowWithFormulas(note, properties, useRelations());
  const change: ChangeValue = async (...args) => {
    setError(false);
    try { await onChange(...args); } catch (issue) { setError(true); throw issue; }
  };
  return <>
    <dl>{properties.map(property => <div key={property.id}>
      <dt><PropertyIcon type={property.type} /><span>{property.name}</span></dt>
      <dd><CellControl row={row} property={property} onToggle={change} onEdit={(row, property, event) => setCell({ row, property, anchor: event.currentTarget.getBoundingClientRect() })} /></dd>
    </div>)}</dl>
    {error ? <p className="db-error" role="alert">{t("Nie udało się zapisać właściwości wpisu.")}</p> : null}
    {cell ? <CellEditor cell={cell} onChange={change} onClose={() => setCell(null)} onError={() => setError(true)} /> : null}
  </>;
}

export function DatabaseView({ embedded, positionKey, notebookId, id, config, entries, onConfig, onValue, onOpen, onCreate, onTemplate }: {
  embedded?: { name:string; remove:()=>void; readOnly:boolean };
  positionKey?: string; notebookId: string; id: string; config: Database; entries: Note[]; onConfig: (edit: (current: Database) => Database) => Promise<void>;
  onValue: ChangeValue; onOpen: (id: string) => void; onCreate?: (values: Values) => void;
  onTemplate?: (values: Values) => void;
}) {
  const key = notebookStorageKey(notebookId, `notes-database-view-${id}`);
  const [active, setActive] = useState(() => localStorage.getItem(key));
  const [options, setOptions] = useState<DOMRect>();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [propertyId, setPropertyId] = useState<string>();
  const [cell, setCell] = useState<Cell | null>(null);
  const [error, setError] = useState('');
  const view = config.views.find(entry => entry.id === active) ?? config.views[0]!;
  useViewOffset(positionKey, id, view.id, view.type);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const area = strip.current;
    if (!area) return;
    function reveal() {
      const current = area?.querySelector<HTMLElement>('[aria-pressed=true]');
      if (!current || !area) return;
      const bounds = area.getBoundingClientRect();
      const tab = current.getBoundingClientRect();
      if (tab.left < bounds.left) area.scrollLeft += tab.left - bounds.left;
      else if (tab.right > bounds.right) area.scrollLeft += tab.right - bounds.right;
    }
    const observer = new ResizeObserver(reveal);
    observer.observe(area);
    reveal();
    return () => observer.disconnect();
  }, [view.id]);
  const language = locale();
  const properties = useMemo(() => databaseProperties(config), [config, language]);
  const relations = useRelations();
  const savedRows = useMemo(() => viewRows(entries, properties, view, relations), [entries, properties, view, relations]);
  const actions = useEntryActions(id, savedRows, properties, view.id);
  const { row: draft, start: quickAdd } = useQuickEntry(id, entries, config, view, !!embedded?.readOnly || !!actions.selected);
  // Keep the draft in its lane/day while typing, even when the title is filtered or sorted.
  const rows = draft && !savedRows.some(row => row.note.id === draft.note.id) ? [draft, ...savedRows] : savedRows;
  const Selected = actions.provider;
  const group = boardGroup(view, properties);
  const checkbox = view.type === 'list' ? listCheckbox(view, properties) : undefined;
  const date = (view.type === 'calendar' || view.type === 'timeline') ? calendarDate(view, properties) : undefined;
  const cardFields = useMemo(() => ['calendar','board','gallery','timeline'].includes(view.type) ? viewColumns(view, properties).flatMap(column => {
    const property = properties.find(entry => entry.id === column.id);
    return column.hidden || !property || property.type === 'title' || (view.type === 'board' && (property.id === group?.id || property.id === view.subGroupBy)) ? [] : [property];
  }) : [], [view, properties, group]);

  function selectView(id: string) { setActive(id); localStorage.setItem(key, id); }
  function openProperty(id?: string) {
    setPropertyId(id);
    setPanel('property');
  }

  function applyView(edit: (view: View) => View) {
    setError('');
    void onConfig(current => ({ ...current, views: current.views.map(entry => entry.id === view.id ? edit(entry) : entry) }))
      .catch(() => setError(t("Nie udało się zapisać widoku.")));
  }

  function patchColumn(id: string, change: Partial<Column>) {
    applyView(current => ({ ...current, columns: viewColumns(current, properties).map(column =>
      column.id === id ? { ...column, ...change } : column) }));
  }

  async function saveView(layout: Layout) {
    const adding = panel === 'new-view';
    const target = adding ? crypto.randomUUID() : view.id;
    await onConfig(current=>configureView(current,target,layout));
    if (adding) selectView(target);
  }

  async function changeValue(id: string, property: Property, value: Value) {
    setError('');
    try { await onValue(id, property, value); } catch (issue) { setError(t("Nie udało się zapisać wpisu.")); throw issue; }
  }

  function reorderGroups(property: Property, from: string, to: string) {
    setError('');
    void onConfig(current => {
      const properties = current.properties.map(entry => {
        if (entry.id !== property.id || !entry.options) return entry;
        const first = entry.options.findIndex(option => option.id === from);
        const next = entry.options.findIndex(option => option.id === to);
        return next < 0 ? entry : { ...entry, options: moveItem(entry.options, first, next - first) };
      });
      return { ...current, properties };
    }).catch(() => setError(t("Nie udało się zapisać właściwości.")));
  }

  function edit(row: Row, property: Property, event: MouseEvent<HTMLButtonElement>) {
    if (embedded?.readOnly) return onOpen(row.note.id);
    setCell({ row, property, anchor: event.currentTarget.getBoundingClientRect() });
  }

  const createOn = date && quickAdd ? (day: string) => quickAdd({ [date.id]: day }) : undefined;
  const newValues = () => ({ ...entryValues(config), ...(date && { [date.id]: todayDateKey() }) });
  const close = () => setPanel(null);
  const needsField = (view.type === 'board' && !group) || (['timeline','calendar'].includes(view.type) && !date);
  const optionButton = <Button className="db-square" aria-label={t("Opcje widoku")} title={t("Opcje widoku")}
    aria-expanded={!!options} aria-haspopup="dialog" data-active={!!options || view.filters.length > 0 || view.sorts.length > 0}
    onClick={event=>setOptions(event.currentTarget.getBoundingClientRect())}>
    {embedded ? <Ellipsis size={17}/> : <SlidersHorizontal size={17}/>}
  </Button>;
  const choose = (next:Panel) => { setOptions(undefined); setPanel(next); };

  return <section className="database-view" data-embedded={!!embedded || undefined} data-readonly={embedded?.readOnly || undefined} data-view={view.type}
    data-selecting={!!actions.selected || undefined} aria-label={t("Baza danych")} {...(embedded?.readOnly ? {} : actions.handlers)}>
    {actions.bar ?? (embedded ? <div className="db-embedded-head">
      <Button className="db-source" title={embedded.name} onClick={()=>onOpen(id)}>{view.name}<ArrowUpRight size={14}/></Button>
      {!embedded.readOnly && <div className="db-tools">
        {quickAdd && !needsField && <Button className="db-square" aria-label={t("Nowy wpis")} onClick={() => quickAdd()}><Plus size={16}/></Button>}{optionButton}
      </div>}
    </div> : <div className="db-toolbar">
      <div className="mobile-view">
        <label><span>{view.name}</span><ChevronDown size={14} aria-hidden="true" />
          <select aria-label={t("Widoki bazy")} value={view.id} onChange={e => {
            if (e.target.value) selectView(e.target.value);
            else setPanel('new-view');
          }}>
            {config.views.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            <option value="">＋ {t("Dodaj widok")}</option>
          </select>
        </label>
      </div>
      <div ref={strip} className="db-tabs" role="group" aria-label={t("Widoki bazy")}>
        {config.views.map(entry => {
          const Icon = layouts[entry.type] ?? Table2;
          return <Button className="db-tab" key={entry.id} aria-pressed={entry.id === view.id} onClick={() => selectView(entry.id)}>
            <Icon size={16} strokeWidth={1.7} aria-hidden="true" /><span>{entry.name}</span>
          </Button>;
        })}
        <Button className="db-square db-add-view" aria-label={t("Dodaj widok")} title={t("Dodaj widok")} onClick={() => setPanel('new-view')}><Plus size={17} aria-hidden="true" /></Button>
      </div>
      <div className="db-tools">
        {optionButton}
        {onTemplate && onCreate && <NewNoteButton className="db-action db-primary" onNew={() => onCreate(newValues())}
          onTemplate={() => onTemplate(newValues())} />}
      </div>
    </div>)}
    {options && createPortal(<DatabaseDialog label={view.name} anchor={options} className="db-command-menu" onClose={()=>setOptions(undefined)}>
      <Button aria-label={t("Ustawienia widoku")} onClick={()=>choose('view')}><Columns3 size={16}/>{t("Ustawienia widoku")}</Button>
      <Button aria-label={t("Filtry")} onClick={()=>choose('filters')}><ListFilter size={16}/>{t("Filtry")}{!!view.filters.length && <small>{view.filters.length}</small>}</Button>
      <Button aria-label={t("Sortowanie")} onClick={()=>choose('sorts')}><ArrowDownUp size={16}/>{t("Sortowanie")}{!!view.sorts.length && <small>{view.sorts.length}</small>}</Button>
      {!embedded && <Button onClick={()=>choose('properties')}><Settings2 size={16}/>{t("Właściwości bazy")}</Button>}
      {actions.begin && !!rows.length && <Button onClick={()=>{setOptions(undefined);actions.begin?.();}}><SquareCheck size={16}/>{t("Zaznacz wpisy")}</Button>}
      {embedded && <>
        <Button onClick={()=>onOpen(id)}><ExternalLink size={16}/>{t("Otwórz bazę")}</Button>
        <Button className="db-danger" onClick={()=>{setOptions(undefined);embedded.remove();}}><Trash2 size={16}/>{t("Usuń z notatki")}</Button>
      </>}
    </DatabaseDialog>,document.body)}
    {actions.error}{actions.popup}
    <Selected value={actions.selected}>
    {error ? <p className="db-error db-save-error" role="alert">{error}</p> : null}
    {view.type === 'table' ? <DatabaseTable view={view} properties={properties} rows={rows} filtered={entries.length !== rows.length}
      onOpen={onOpen} onEdit={edit} onToggle={changeValue} onAddProperty={embedded ? undefined : () => openProperty()}
      onResize={(id, width) => patchColumn(id, { width, auto: false, mobileMin: false })}
      onSummary={(id, summary) => patchColumn(id, { summary })} /> : null}
    {view.type === 'list' ? <DatabaseList view={view} properties={properties} checkbox={checkbox}
      rows={rows} filtered={entries.length !== rows.length} onOpen={onOpen} onEdit={edit} onToggle={changeValue}
      onSummary={(id, summary) => patchColumn(id, { summary })} /> : null}
    {view.type === 'gallery' && <DatabaseGallery notebookId={notebookId} fields={cardFields} rows={rows} onOpen={onOpen} filtered={entries.length!==rows.length}/>}
    {view.type === 'timeline' && date && <DatabaseTimeline key={view.id} fields={cardFields} rows={rows} property={date}
      endProperty={properties.find(field=>field.type==='date' && field.id===view.endDateId)}
      onOpen={onOpen} onCreate={createOn} onEdit={edit} filtered={entries.length!==rows.length}/>}
    {(view.type === 'calendar' || (view.type === 'timeline' && !date)) && (date ? <DatabaseCalendar key={view.id}
      positionKey={positionKey && [positionKey, id, view.id, 'calendar'].join(':')} rows={rows} property={date}
      fields={cardFields.filter(property => property.type !== 'icon')} icon={cardFields.some(property => property.type === 'icon')}
      onOpen={onOpen} onToggle={changeValue} onCreate={createOn} onMove={embedded?.readOnly ? undefined : (id, value) => changeValue(id, date, value)} />
      : <div className="db-table-message"><Button className="db-action" onClick={() => {
        void onConfig(current => calendarDate(view, current.properties) ? current : {
          ...current, properties: [...current.properties, makeProperty('date', t("Data"))],
        }).catch(() => setError(t("Nie udało się dodać daty.")));
      }}><Plus size={16} aria-hidden="true" /> {t("Dodaj datę")}</Button></div>)}
    {view.type === 'board' && (group ? <DatabaseBoard key={view.id + ':' + group.id} property={group} fields={cardFields}
        rows={rows} onEdit={edit} onOpen={onOpen} onCreate={quickAdd}
        subGroup={properties.find(field=>field.id===view.subGroupBy && field.id!==group.id)} onChange={changeValue}
        onReorder={(from, to) => reorderGroups(group, from, to)} /> : <div className="db-table-message"><Button className="db-action" onClick={() => {
          const property = makeProperty('status', 'Status');
          void onConfig(current => ({ ...current, properties: [...current.properties, property] })).catch(() => setError(t("Nie udało się dodać statusu.")));
        }}><Plus size={16} aria-hidden="true" /> {t("Dodaj status")}</Button></div>)}
    </Selected>
    {createPortal(<><Suspense fallback={null}>
    {panel === 'view' || panel === 'new-view' ? <ViewDialog view={panel === 'view' ? view : undefined} properties={properties} canRemove={config.views.length > 1}
      onSave={saveView} onClose={close} onPatch={applyView} onRemove={() => onConfig(current => current.views.length < 2 ? current : {
        ...current, views: current.views.filter(entry => entry.id !== view.id),
      })} /> : null}
    {panel === 'properties' ? <PropertiesDialog config={config} onClose={close} onEdit={openProperty} /> : null}
    {panel === 'property' ? <PropertyDialog key={propertyId ?? 'new'} property={config.properties.find(property => property.id === propertyId)}
      properties={config.properties} onClose={close}
      onSave={property => onConfig(current => ({ ...current, properties: propertyId ? current.properties.map(entry => entry.id === property.id ? property : entry)
        : [...current.properties, property] }))} onRemove={id => onConfig(current => ({ ...current,
        properties: current.properties.filter(entry => entry.id !== id), views: current.views.map(entry => ({ ...entry,
          columns: entry.columns.filter(column => column.id !== id), filters: entry.filters.filter(rule => rule.property !== id),
          sorts: entry.sorts.filter(rule => rule.property !== id), groupBy: entry.groupBy === id ? undefined : entry.groupBy,
          checkboxId: entry.checkboxId === id ? undefined : entry.checkboxId,
          dateId: entry.dateId === id ? undefined : entry.dateId,
          endDateId: entry.endDateId === id ? undefined : entry.endDateId,
          subGroupBy: entry.subGroupBy === id ? undefined : entry.subGroupBy,
        })),
      }))} /> : null}
    {panel === 'filters' || panel === 'sorts' ? <RulesDialog kind={panel} view={view} properties={properties} onPatch={applyView} onClose={close} /> : null}
    </Suspense>
    {cell ? <CellEditor cell={cell} onChange={changeValue} onClose={() => setCell(null)} onError={() => setError(t("Nie udało się zapisać ikony."))} /> : null}
    </>, document.body)}
  </section>;
}

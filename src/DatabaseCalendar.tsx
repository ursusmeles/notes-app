import { DragTouchSensor } from './useRowReordering';
import { isQuickEntry } from './QuickEntry';
import { DatabaseScrollbar } from './DatabaseScrollbar';
import { useEntryMarker } from './EntryActions';
import { useLanding } from './useLanding';
import { dateFormatter, t } from './language';
import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, useDraggable, useDroppable,
  useSensor, useSensors, type CollisionDetection, type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { CalendarDays, List, ChevronLeft, ChevronRight, GripVertical, Plus, Square, SquareCheck } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CellValue, CheckboxCell } from './DatabaseCells';
import { readCell, type Property, type Row } from './databaseModel';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle } from './noteModel';
import { Button } from './ui';
import './databaseCalendar.css';

const dayMs = 86_400_000;
const weekDays = [0, 1, 2, 3, 4, 5, 6];
const pageDays = 8 * 7;
const maxDays = 36 * 7;
const datePattern = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2})?$/;
const dateOf = (day: number) => new Date(day * dayMs);
const dateKey = (day: number) => dateOf(day).toISOString().slice(0, 10);
const labelOf = (day: number) => dateFormatter({ dateStyle: 'full', timeZone: 'UTC' }).format(dateOf(day));
const monday = (day: number) => day - (dateOf(day).getUTCDay() + 6) % 7;

// Use local today, then work in whole civil days so DST never changes a note's date or time.
function todayDay() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / dayMs;
}

export function todayDateKey() { return dateKey(todayDay()); }

function monthStart(day: number, offset = 0) {
  const date = dateOf(day);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1) / dayMs;
}

function calendarWindow(day: number) {
  const week = monday(day);
  return { from: week - pageDays, to: week + 13 * 7 };
}

const calendarKeyboardCoordinates: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
  const direction = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.code];
  if (!direction) return;
  event.preventDefault();
  const day = context.over?.data.current?.day ?? context.active?.data.current?.day;
  if (typeof day !== 'number' || !context.collisionRect) return;
  const target = context.droppableRects.get(dateKey(day + direction));
  if (!target) return;
  const rect = context.collisionRect;
  return {
    x: currentCoordinates.x + target.left + target.width / 2 - rect.left - rect.width / 2,
    y: currentCoordinates.y + target.top + target.height / 2 - rect.top - rect.height / 2,
  };
};

type CardOptions = {
  icon: boolean;
  fields: Property[];
  onOpen?: (id: string) => void;
  onToggle?: (id: string, property: Property, checked: boolean) => Promise<void>;
};

function CalendarCard({ row, day, icon, fields, onOpen, onToggle, movable, agendaDate }: CardOptions & {
  row: Row; day: number; agendaDate?: string; movable: boolean;
}) {
  const marker = useEntryMarker();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: row.note.id, data: { day }, disabled: !movable || isQuickEntry(row),
  });
  if (isQuickEntry(row)) return <article className="db-calendar-card">{row.quickTitle}</article>;
  const title = noteTitle(row.note);
  const label = <>{icon && <NoteIcon value={noteIcon(row.note)} size={14} />}<span>{title}</span></>;
  const values = fields.flatMap(property => {
    const value = readCell(row, property);
    if (property.id === agendaDate && (typeof value !== 'string' || !value.includes('T'))) return [];
    return value == null || value === '' || (Array.isArray(value) && !value.length) ? [] : [{ property, value }];
  });
  const checks = values.filter(({ property }) => property.type === 'checkbox');
  const complete = checks.length > 0 && checks.every(({ value }) => value === true);
  return <article ref={setNodeRef} className="db-calendar-card" {...(onOpen && marker(row.note.id))}
    data-complete={complete || undefined} data-dragging={isDragging || undefined}>
    <div className="db-calendar-card-title">
      {onOpen ? <Button className="db-calendar-open" data-note-open-id={row.note.id} title={title} aria-label={t("Otwórz: {0}", title)}
        onMouseDown={event => listeners?.onMouseDown?.(event)} onClick={() => onOpen(row.note.id)}>
        {label}
      </Button> : <strong className="db-calendar-open" title={title}><span className="button-face">{label}</span></strong>}
      {movable && <Button className="db-square db-drag-handle db-calendar-grip" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={t("Przenieś: {0}", title)}><GripVertical size={14} aria-hidden="true" /></Button>}
    </div>
    {values.length > 0 && <div className="db-calendar-details">
      {values.map(({ property, value }) => <div key={property.id} className="db-calendar-value" data-type={property.type} title={property.name}>
        {property.id === agendaDate && typeof value === 'string' ? <time dateTime={value}>{value.slice(11, 16)}</time> :
          property.type !== 'checkbox' ? <CellValue property={property} value={value} readOnly={!onOpen} /> :
          onToggle ? <CheckboxCell label={property.name + ': ' + title} checked={value === true}
            onChange={checked => onToggle(row.note.id, property, checked)}>
            <span className="db-ellipsize">{property.name}</span>
          </CheckboxCell> : <>
            {value === true ? <SquareCheck size={14} aria-label={t("Zaznaczone")} /> : <Square size={14} aria-label={t("Niezaznaczone")} />}
            <span className="db-ellipsize">{property.name}</span>
          </>}
      </div>)}
    </div>}
  </article>;
}

function CalendarDay({ day, weekend, today, rows, onCreate, movable, ...card }: CardOptions & {
  day: number; weekend: boolean; today: boolean; rows?: Row[];
  onCreate?: (date: string) => void; movable: boolean;
}) {
  const key = dateKey(day);
  const date = dateOf(day).getUTCDate();
  const label = labelOf(day);
  const { isOver, setNodeRef } = useDroppable({ id: key, data: { day, label }, disabled: !movable });
  return <div ref={setNodeRef} className="db-calendar-day" role="cell" aria-label={label} data-date={key}
    data-weekend={weekend || undefined} data-over={isOver || undefined}>
    <div className="db-calendar-day-header">
      <time dateTime={key} aria-current={today ? 'date' : undefined}>
        {date === 1 ? dateFormatter({ day: 'numeric', month: 'short', timeZone: 'UTC' }).format(dateOf(day)) : date}
      </time>
      {onCreate && <Button className="db-square db-calendar-add" aria-label={t("Nowy wpis: {0}", label)} title={t("Dodaj wpis")}
        onClick={() => onCreate(key)}><Plus size={15} aria-hidden="true" /></Button>}
    </div>
    {rows?.map(row => <CalendarCard key={row.note.id} row={row} day={day} {...card} movable={movable} />)}
  </div>;
}

function WeekDate({ day, selected, today, onPick, movable }: {
  day: number; selected: boolean; today: boolean; onPick: () => void; movable: boolean;
}) {
  const key = dateKey(day);
  const label = labelOf(day);
  const { setNodeRef, isOver } = useDroppable({ id: key, data: { day, label }, disabled: !movable });
  return <button type="button" ref={setNodeRef} className="week-date" aria-label={label} data-date={key}
    aria-pressed={selected} aria-current={today ? 'date' : undefined} data-over={isOver || undefined} onClick={onPick}>
    <span>{dateFormatter({ weekday: 'short', timeZone: 'UTC' }).format(dateOf(day))}</span>
    <strong>{dateOf(day).getUTCDate()}</strong>
  </button>;
}

type ScrollAnchor = { week: number; offset: number; reveal?: number };

function savedDay(key: string | undefined, today: number) {
  if (key) try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (saved?.today === today && Number.isSafeInteger(saved.day) && Math.abs(saved.day) < 1e7) return Number(saved.day);
  } catch { /* Optional reading position. */ }
  return today;
}

export function DatabaseCalendar({ positionKey, rows, property, onCreate, onMove, ...card }: CardOptions & {
  positionKey?: string; rows: Row[]; property: Property;
  onCreate?: (date: string) => void; onMove?: (id: string, value: string) => void | Promise<void>;
}) {
  const landing = useLanding();
  const today = todayDay();
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 719px)').matches);
  const [grid, setGrid] = useState(false);
  const [selected, setSelected] = useState(() => savedDay(positionKey, today));
  useEffect(() => {
    if (!positionKey) return;
    try { sessionStorage.setItem(positionKey, JSON.stringify({ today, day: selected })); } catch { /* Optional. */ }
  }, [selected, positionKey, today]);
  const agenda = narrow && !grid;
  const sequence = useRef(selected);
  const agendaList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const direction = Math.sign(selected - sequence.current);
    sequence.current = selected;
    if (!direction || !agendaList.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const transition = agendaList.current.animate([
      { opacity: .48, transform: 'translateX(' + direction * 7 + 'px)' }, { opacity: 1, transform: 'none' },
    ], { duration: 155, easing: 'cubic-bezier(.2,.7,.25,1)' });
    return () => transition.cancel();
  }, [selected]);
  useEffect(() => {
    const media = matchMedia('(max-width: 719px)');
    const resize = () => setNarrow(media.matches);
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  const [month, setMonth] = useState(() => monthStart(selected));
  const [range, setRange] = useState(() => calendarWindow(selected));
  const [dragged, setDragged] = useState<Row | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const weekdaysRow = useRef<HTMLDivElement>(null);
  const weekList = useRef<HTMLDivElement>(null);
  const anchor = useRef<ScrollAnchor | null>({ week: monday(selected), offset: 0, reveal: selected });
  const lastGrid = useRef<ScrollAnchor | null>(null);
  const lastScrollTop = useRef<number | null>(null);
  const { grouped, unscheduled } = useMemo(() => {
    const days = new Map<string, Row[]>();
    const unscheduled: Row[] = [];
    for (const row of rows) {
      const value = readCell(row, property);
      const key = typeof value === 'string' ? datePattern.exec(value)?.[1] : undefined;
      const time = key ? Date.parse(key) : NaN;
      if (!key || !Number.isFinite(time) || dateKey(time / dayMs) !== key) {
        unscheduled.push(row);
        continue;
      }
      const entries = days.get(key);
      if (entries) entries.push(row);
      else days.set(key, [row]);
    }
    return { grouped: days, unscheduled };
  }, [rows, property]);
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(DragTouchSensor, { activationConstraint: { delay: 180, tolerance: 9 } }),
    useSensor(KeyboardSensor, { coordinateGetter: calendarKeyboardCoordinates }));
  const collisionDetection: CollisionDetection = args => {
    if (!args.pointerCoordinates) return closestCenter(args);
    if (agenda) return pointerWithin(args);
    const bounds = viewport.current?.getBoundingClientRect();
    const { x, y } = args.pointerCoordinates;
    if (!bounds || x < bounds.left || x > bounds.right || y < bounds.top + (weekdaysRow.current?.offsetHeight ?? 0) || y > bounds.bottom) return [];
    return pointerWithin(args);
  };

  useLayoutEffect(() => {
    if (!agenda && !anchor.current) anchor.current = lastGrid.current;
    if (!anchor.current || !viewport.current || !weekdaysRow.current) return;
    const { week, offset, reveal } = anchor.current;
    const element = weekList.current?.querySelector<HTMLElement>(`[data-week="${week}"]`);
    if (element) {
      viewport.current.scrollTop = element.offsetTop - weekdaysRow.current.offsetHeight + offset;
      lastScrollTop.current = viewport.current.scrollTop;
      if (reveal !== undefined) {
        const cell = element.querySelector<HTMLElement>('[data-date="' + dateKey(reveal) + '"]');
        if (cell) viewport.current.scrollLeft = cell.offsetLeft - (viewport.current.clientWidth - cell.offsetWidth) / 2;
      }
    }
    anchor.current = null;
  }, [range, agenda]);

  function jumpTo(day: number) {
    anchor.current = { week: monday(day), offset: 0, reveal: day };
    setSelected(day);
    setMonth(monthStart(day));
    setRange(calendarWindow(day));
  }

  function scroll() {
    const area = viewport.current;
    if (!area || !weekdaysRow.current || !weekList.current || anchor.current || lastScrollTop.current === area.scrollTop) return;
    lastScrollTop.current = area.scrollTop;
    const top = area.scrollTop + weekdaysRow.current.offsetHeight;
    const visible = Array.from(weekList.current.children).find((element): element is HTMLElement =>
      element instanceof HTMLElement && element.offsetTop + element.offsetHeight > top + 1);
    if (!visible) return;
    const week = Number(visible.dataset.week);
    lastGrid.current = { week, offset: top - visible.offsetTop };
    setMonth(monthStart(week + 6));

    // Keep a bounded window of weeks and anchor the visible row when adding or dropping weeks.
    const nearStart = area.scrollTop < area.clientHeight / 2;
    const nearEnd = area.scrollHeight - area.clientHeight - area.scrollTop < area.clientHeight / 2;
    if (!nearStart && !nearEnd) return;
    anchor.current = { week, offset: top - visible.offsetTop };
    if (nearStart) {
      const from = range.from - pageDays;
      setRange({ from, to: Math.min(range.to, from + maxDays) });
    } else {
      const to = range.to + pageDays;
      setRange({ from: Math.max(range.from, to - maxDays), to });
    }
  }

  const upcoming = useMemo(() => {
    if (!agenda) return [];
    const key = dateKey(selected);
    return [key, ...[...grouped.keys()].filter(k => k > key).sort()];
  }, [selected, grouped, agenda]);
  const undated = unscheduled.length > 0 && <section className="db-unscheduled" aria-label={t("Bez ustalonej daty")}>
    <h3>{t("Bez ustalonej daty")} <span>{unscheduled.length}</span></h3>
    <div className="db-unscheduled-cards">
      {unscheduled.map(row => <CalendarCard key={row.note.id} row={row} day={selected} {...card} movable={!!onMove} />)}
    </div>
  </section>;
  const [shown, setShown] = useState(14);
  useEffect(() => setShown(14), [selected]);
  // A linked calendar may prefill a filter date outside its current window.
  const first = rows[0];
  const draftDate = first && isQuickEntry(first) && readCell(first, property);
  const draftKey = typeof draftDate === 'string' ? draftDate.slice(0, 10) : undefined;
  useLayoutEffect(() => {
    if (!draftKey || !grouped.has(draftKey)) return;
    const day = Date.parse(draftKey) / dayMs;
    if (agenda ? !upcoming.slice(0, shown).includes(draftKey) : day < range.from || day >= range.to) jumpTo(day);
  }, [draftKey, agenda, range, shown, upcoming, grouped]);
  return <DndContext sensors={sensors} collisionDetection={collisionDetection}
    onDragStart={({ active, activatorEvent }) => {
      landing.pickup(activatorEvent);
      setDragged(rows.find(row => row.note.id === active.id) ?? null);
    }}
    onDragCancel={() => setDragged(null)}
    onDragEnd={({ active, over }) => {
      setDragged(null);
      const row = rows.find(row => row.note.id === active.id);
      const value = row && readCell(row, property);
      const parts = typeof value === 'string' ? datePattern.exec(value) : null;
      if (row && over && over.id !== parts?.[1]) {
        if (agenda && !parts && typeof over.data.current?.day === 'number') jumpTo(over.data.current.day);
        landing.destination(onMove?.(row.note.id, String(over.id) + (parts?.[2] ?? '')),
          () => document.querySelector('.db-calendar-open[data-note-open-id="' + CSS.escape(row.note.id) + '"]')
            ?? document.querySelector('[data-date="' + CSS.escape(String(over.id)) + '"]'));
      }
    }}
    accessibility={{ screenReaderInstructions: { draggable: t("Spacja podnosi lub odkłada wpis. Użyj strzałek, aby zmienić dzień.") },
      announcements: { onDragStart: () => t("Podniesiono wpis."), onDragOver: ({ over }) => over?.data.current?.label,
        onDragEnd: () => t("Zakończono przenoszenie wpisu."), onDragCancel: () => t("Anulowano przenoszenie.") } }}>
    <div className="db-calendar-toolbar">
      <h2 className="db-calendar-month" aria-live="polite">
        {dateFormatter({ month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dateOf(month))}
      </h2>
      <div className="db-calendar-nav">
        {narrow && <Button className="db-square" aria-label={agenda ? t("Widok miesiąca") : t("Widok tygodnia")}
          onClick={() => { jumpTo(agenda ? selected : month); setGrid(!grid); }}>
          {agenda ? <CalendarDays size={16}/> : <List size={16}/>}
        </Button>}
        <Button className="db-square" aria-label={(agenda ? t("Poprzedni tydzień") : t("Poprzedni miesiąc"))} title={(agenda ? t("Poprzedni tydzień") : t("Poprzedni miesiąc"))}
          onClick={() => jumpTo(agenda ? selected - 7 : monthStart(month, -1))}><ChevronLeft size={17} aria-hidden="true" /></Button>
        <Button className="db-action db-calendar-today" onClick={() => jumpTo(today)}>{t("Dzisiaj")}</Button>
        <Button className="db-square" aria-label={(agenda ? t("Następny tydzień") : t("Następny miesiąc"))} title={(agenda ? t("Następny tydzień") : t("Następny miesiąc"))}
          onClick={() => jumpTo(agenda ? selected + 7 : monthStart(month, 1))}><ChevronRight size={17} aria-hidden="true" /></Button>
      </div>
    </div>
    {agenda ? <div className="calendar-agenda">
      <div className="calendar-strip">
        <span className="week-selection" aria-hidden="true"
          style={{ transform: 'translateX(calc((100% + 2px) * ' + (selected - monday(selected)) + '))' }} />
        {weekDays.map(offset => {
          const day = monday(selected) + offset;
          return <WeekDate key={day} day={day} selected={day === selected} today={day === today}
            movable={!!onMove} onPick={() => jumpTo(day)} />;
        })}
      </div>
      {undated}
      <div ref={agendaList}>
        {upcoming.slice(0, shown).map(key => {
          const day = Math.floor(Date.parse(key) / dayMs);
          const items = grouped.get(key) ?? [];
          return <section className="agenda-day" key={key} data-date={key}>
            <div className="agenda-heading">
              <time dateTime={key}>{dateFormatter({ weekday: 'long', month: 'long', day: 'numeric',
                ...(dateOf(day).getUTCFullYear() !== dateOf(today).getUTCFullYear() ? { year: 'numeric' } : {}),
                timeZone: 'UTC' }).format(dateOf(day))}</time>
              {onCreate && <Button className="db-square" onClick={() => onCreate(key)}
                aria-label={t("Nowy wpis: {0}", labelOf(day))}><Plus size={16} /></Button>}
            </div>
            {!items.length && <span className="agenda-empty">{t("Brak wpisów")}</span>}
            {items.map(row => <CalendarCard key={row.note.id} agendaDate={property.id} row={row} day={day}
              {...card} movable={!!onMove} />)}
          </section>;
        })}
      </div>
      {upcoming.length > shown && <Button className="db-action" onClick={() => setShown(shown + 14)}>{t("Pokaż więcej")}</Button>}
    </div> : <div className="db-calendar-layout">
      {undated}
      <div ref={viewport} className="db-scroll db-calendar-scroll" role="region" aria-label={t("Kalendarz wpisów")} tabIndex={0} onScroll={scroll}>
        <div className="db-calendar-grid" role="table" aria-label={t("Terminy wpisów")}>
          <div ref={weekdaysRow} className="db-calendar-weekdays" role="row">
            {weekDays.map(index => <span key={index} role="columnheader" data-weekend={index >= 5 || undefined}>
              {dateFormatter({ weekday: 'short', timeZone: 'UTC' }).format(dateOf(monday(0) + index))}
            </span>)}
          </div>
          <div ref={weekList} role="rowgroup">
            {Array.from({ length: (range.to - range.from) / 7 }, (_, index) => {
              const week = range.from + index * 7;
              return <div className="db-calendar-week" key={week} role="row" data-week={week}>
                {weekDays.map(offset => {
                  const day = week + offset;
                  return <CalendarDay key={day} day={day} weekend={offset >= 5} today={day === today} rows={grouped.get(dateKey(day))}
                    {...card} onCreate={onCreate} movable={Boolean(onMove)} />;
                })}
              </div>;
            })}
          </div>
        </div>
      </div>
      <DatabaseScrollbar viewport={viewport}/>
    </div>}
    <DragOverlay dropAnimation={landing.land}>{dragged && <div className="db-card db-drag-preview">
      {card.icon && <NoteIcon value={noteIcon(dragged.note)} size={15} />}{noteTitle(dragged.note)}
    </div>}</DragOverlay>
  </DndContext>;
}

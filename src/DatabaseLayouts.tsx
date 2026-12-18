import { isQuickEntry } from './QuickEntry';
import { DatabaseScrollbar } from './DatabaseScrollbar';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { CellValue } from './DatabaseCells';
import { noteIcon, NoteIcon } from './NoteIcon';
import { todayDateKey } from './DatabaseCalendar';
import { formatValue, readCell, type Property, type Row } from './databaseModel';
import { useEntryMarker } from './EntryActions';
import { dateFormatter, t } from './language';
import { noteTitle } from './noteModel';
import { Button } from './ui';
import './databaseLayouts.css';
export { DatabaseGallery } from './DatabaseGallery';

const dayMs = 86_400_000;
const dayOf = (value: string) => Date.parse(value.slice(0, 10)) / dayMs;
const dateOf = (day: number) => new Date(day * dayMs);
const dayKey = (day: number) => dateOf(day).toISOString().slice(0, 10);
const stamp = (day: number, options: Intl.DateTimeFormatOptions) => dateFormatter({ ...options, timeZone:'UTC' }).format(dateOf(day));
const dayCount = 84;
const dayIndexes = Array.from({ length: dayCount }, (_, i) => i);

function dateIn(row: Row, field?: Property) {
  const value = field && readCell(row, field);
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) && Number.isFinite(dayOf(value)) ? dayOf(value) : undefined;
}

export function DatabaseTimeline({ property, endProperty, fields, rows, filtered, onOpen, onCreate, onEdit }: {
  property: Property; endProperty?: Property; fields: Property[]; rows: Row[]; filtered: boolean; onOpen: (id: string) => void;
  onCreate?: (day: string) => void;
  onEdit: (row: Row, property: Property, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const marker = useEntryMarker();
  const viewport = useRef<HTMLDivElement>(null);
  const today = dayOf(todayDateKey());
  const endField = endProperty?.id === property.id ? undefined : endProperty;
  const showIcon = fields.some(field => field.type === 'icon');
  const items = useMemo(() => {
    const details = fields.filter(f => f.type !== 'icon' && f.id !== property.id && f.id !== endField?.id);
    return rows.map(row => {
      const start = dateIn(row, property), end = dateIn(row, endField);
      const values = details.flatMap(field => {
        const value = readCell(row, field);
        return value == null || value === '' || Array.isArray(value) && !value.length ? [] : [{ field, value }];
      });
      const status = values.find(item => item.field.type === 'status');
      const color = status?.field.options?.find(option => option.id === status.value)?.color;
      return { row, start, end, first: start ?? end, last: end ?? start, values, color };
    });
  }, [rows, property, endField, fields]);
  const [anchor, jump] = useState(() => {
    const nearest = items.reduce<number | undefined>((best, { first, last }) => {
      if (first === undefined || last === undefined) return best;
      const date = Math.max(first, Math.min(today, last));
      return best == null || Math.abs(date - today) < Math.abs(best - today) ? date : best;
    }, undefined);
    return { day: nearest ?? today };
  });
  // Keep the mounted ruler bounded even if two entries are years apart.
  const from = anchor.day - 28;
  const [range, setRange] = useState({ left:anchor.day, right:anchor.day + 7 });
  useLayoutEffect(() => {
    const pane = viewport.current!;
    const day = pane.querySelector<HTMLElement>('.db-timeline-day')!;
    const label = pane.querySelector<HTMLElement>('.db-timeline-label')!;
    let lastLeft = -1;
    let timer: number | undefined;
    function measure() {
      const width = day.offsetWidth;
      if (!width) return;
      lastLeft = pane.scrollLeft;
      const left = from + Math.floor(lastLeft / width);
      const right = from + Math.ceil((lastLeft + pane.clientWidth - label.offsetWidth) / width) - 1;
      setRange(before => before.left === left && before.right === right ? before : {left,right});
    }
    // Date bars stay mounted across the ruler. Only the month and offscreen
    // jump buttons need updating when horizontal movement settles.
    function scrolled() {
      if (pane.scrollLeft === lastLeft) return;
      lastLeft = pane.scrollLeft;
      clearTimeout(timer);
      timer = window.setTimeout(measure, 80);
    }
    pane.scrollLeft = 26 * day.offsetWidth;
    pane.addEventListener('scroll', scrolled, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    measure();
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      pane.removeEventListener('scroll', scrolled);
    };
  }, [anchor]);

  function step(months: number) {
    const date = dateOf(range.left + 2);
    jump({day: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1) / dayMs});
  }
  function editDate(row: Row, field: Property, date?: number) {
    return <button type="button" className="db-timeline-edit" aria-label={t('Edytuj {0}', field.name + ' · ' + noteTitle(row.note))}
      title={field.name + ' · ' + formatValue(readCell(row, field), field)}
      onClick={event => onEdit(row, field, event)}>
      {date === undefined ? field === property ? t('Bez daty') : '+' : stamp(date, {day:'2-digit', month:'2-digit'})}
    </button>;
  }
  const cursor = range.left + 2;
  const todayIndex = today - from;
  return <div className="db-timeline">
    <div className="db-calendar-toolbar">
      <label className="db-calendar-month">{stamp(cursor, {month:'long',year:'numeric'})}
        <input aria-label={t('Przejdź do dnia')} type="date" value={dayKey(cursor)} onChange={event => {
          if (event.currentTarget.value) jump({ day:dayOf(event.currentTarget.value) });
        }}/>
      </label>
      <div className="db-calendar-nav">
        <Button className="db-square" aria-label={t('Poprzedni miesiąc')} onClick={() => step(-1)}><ChevronLeft size={16}/></Button>
        <Button className="db-action db-calendar-today" onClick={() => jump({day:today})}>{t('Dzisiaj')}</Button>
        <Button className="db-square" aria-label={t('Następny miesiąc')} onClick={() => step(1)}><ChevronRight size={16}/></Button>
      </div>
    </div>
    <div className="db-timeline-scroll" tabIndex={0} role="region" aria-label={t('Oś czasu')} ref={viewport}>
      <div className="db-timeline-grid" style={{ '--timeline-days':dayCount } as CSSProperties}>
        <div className="db-timeline-row db-timeline-ruler">
          <div className="db-timeline-label">{property.name}{endField && ' – ' + endField.name}</div>
          {dayIndexes.map(i => {
            const day = from + i;
            const label = stamp(day,{dateStyle:'full'});
            return <button type="button" className="db-timeline-day" disabled={!onCreate} key={day} title={label}
              data-date={dayKey(day)} data-weekend={dateOf(day).getUTCDay() % 6 === 0 || undefined}
              aria-label={t('Nowy wpis: {0}',label)} aria-current={day === today ? 'date' : undefined}
              tabIndex={day === cursor ? 0 : -1}
              onKeyDown={event => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                event.preventDefault();
                const target = event.key === 'ArrowLeft' ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
                if (target instanceof HTMLButtonElement) target.focus();
              }} onClick={() => onCreate?.(dayKey(day))}>
              <small>{dateOf(day).getUTCDate() === 1 ? stamp(day,{month:'short'}) : stamp(day,{weekday:'short'})}</small>
              <span>{dateOf(day).getUTCDate()}</span>
            </button>;
          })}
        </div>
        {items.map(({ row, start, end, first, last, values, color }) => {
          const title = noteTitle(row.note);
          const reversed = start !== undefined && end !== undefined && start > end;
          const min = reversed ? end : first;
          const max = reversed ? start : last;
          const clipped = min !== undefined && max !== undefined && (min > range.right || max < range.left);
          const left = Math.max(0, (min ?? from) - from);
          const right = Math.min(dayCount, (max ?? from) - from + 1);
          if (isQuickEntry(row)) return <div className="db-timeline-row" key={row.note.id}>
            <div className="db-timeline-label">{row.quickTitle}</div>
            {start !== undefined && right > left && <span className="db-timeline-span" style={{ gridColumn: left + 2 }}/>}
          </div>;
          return <div className="db-timeline-row" key={row.note.id} {...marker(row.note.id)}>
            <div className="db-timeline-label">
              <button type="button" className="db-timeline-title" data-note-open-id={row.note.id}
                title={title} aria-label={t("Otwórz: {0}",title)} onClick={() => onOpen(row.note.id)}>
                {showIcon && <NoteIcon value={noteIcon(row.note)} size={14}/>}
                <span>{title}</span>
              </button>
              <div className="db-timeline-range" data-invalid={reversed || undefined}
                title={reversed ? t('Data końcowa poprzedza początek') : undefined}>
                {editDate(row,property,start)}
                {endField && <><span>–</span>{editDate(row,endField,end)}</>}
              </div>
              {values.length > 0 && <div className="db-timeline-values">
                {values.map(({field,value}) => <span className="db-card-property" key={field.id} title={field.name}>
                  <CellValue property={field} value={value} compact/>
                </span>)}
              </div>}
            </div>
            {min !== undefined && clipped &&
              <button className="db-timeline-jump" type="button" aria-label={t('Pokaż na osi czasu: {0}',title)}
                onClick={() => jump({ day:min })}>{min > range.right ? <ChevronRight size={16}/> : <ChevronLeft size={16}/>}</button>}
            {min !== undefined && max !== undefined && right > left &&
              <button className="db-timeline-span" tabIndex={clipped ? -1 : undefined} aria-hidden={clipped || undefined} data-color={color} type="button" aria-label={t("Otwórz: {0}",title)}
                title={title} data-invalid={reversed || undefined}
                style={{ gridRow: 1, gridColumn: (left+2) + ' / span ' + (right-left) }} onClick={() => onOpen(row.note.id)}>
                {right-left > 2 && <span>{title}</span>}
              </button>}
          </div>;
        })}
        {todayIndex >= 0 && todayIndex < dayCount && <span className="db-timeline-today" aria-hidden="true"
          style={{ left: 'calc(var(--name-width) + ' + (todayIndex + .5) + ' * var(--day-width))' }}/>}
      </div>
    </div>
    <DatabaseScrollbar viewport={viewport}/>
    {!rows.length && filtered && <p className="db-list-empty">{t('Brak wpisów pasujących do filtrów.')}</p>}
  </div>;
}

import { CalendarDays, ChartGantt, GalleryHorizontal, Kanban, List, Table2 } from 'lucide-react';
import { calendarDate, makeProperty, makeView, type Database, type View } from './databaseModel';
import { t } from './language';

export const layouts = { table: Table2, list: List, board: Kanban, calendar: CalendarDays, gallery: GalleryHorizontal, timeline: ChartGantt };
export type Layout = Pick<View, 'name' | 'type' | 'groupBy' | 'subGroupBy' | 'dateId' | 'endDateId' | 'checkboxId'>;

// Reuse existing properties first. Switching a layout keeps its filters and column choices.
export function configureView(current: Database, id:string, layout: Layout): Database {
  const options = { ...layout };
  const properties = current.properties.slice();
  const add = (kind:'date'|'status', name:string) => {
    const field = makeProperty(kind,name);
    properties.push(field);
    return field.id;
  };
  if (layout.type === 'list') {
    const fields = properties.filter(p=>p.type==='checkbox');
    options.checkboxId = fields.find(f=>f.id===layout.checkboxId)?.id ?? fields[0]?.id;
  }
  if (layout.type === 'board' && !options.groupBy)
    options.groupBy = properties.find(p=>p.type==='status')?.id ?? add('status',t("Status"));
  if (layout.type === 'calendar' || layout.type === 'timeline') {
    options.dateId = calendarDate(layout,properties)?.id ?? add('date',t("Data"));
    if (layout.type === 'timeline') {
      const remaining = properties.filter(p=>p.type==='date' && p.id!==options.dateId);
      options.endDateId = remaining.find(p=>p.id===layout.endDateId)?.id ?? remaining[0]?.id ?? add('date',t("Data końcowa"));
    }
  }
  const found = current.views.find(v=>v.id===id);
  const updated = { ...(found ?? makeView(layout.type,layout.name)), ...options, id };
  return { ...current, properties, views: found ? current.views.map(v=>v.id===id ? updated : v) : [...current.views,updated] };
}

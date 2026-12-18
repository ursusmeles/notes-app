import { t } from './language';
import { Square, SquareCheck } from 'lucide-react';
import { useMemo, type CSSProperties } from 'react';
import type { SharedView } from '../shared/shareView.mjs';
import { DatabaseCalendar } from './DatabaseCalendar';
import { CellValue, OptionChip, PropertyIcon } from './DatabaseCells';
import { columnSize, columnSizes, columnWidth, propertyLabel, readCell, type Property, type Row } from './databaseModel';
import { HorizontalPane } from './DatabaseScrollbar';
import { KanbanScroll } from './KanbanScroll';
import { NoteIcon } from './NoteIcon';
import { noteTitle } from './noteModel';

function sharedRows(view: SharedView): Row[] {
  return view.rows.map((cells, index) => {
    const values = Object.fromEntries(view.fields.map(({ property }, i) => [property.id, cells[i] ?? null]));
    return {
      note: {
        id: String(index), title: typeof values.title === 'string' ? values.title : '',
        icon: typeof values.icon === 'string' ? values.icon : null, parentId: null,
        position: index, updatedAt: 0, archivedAt: null, font: 'sans', markdown: '',
      },
      values,
    };
  });
}

function FieldValues({ row, properties }: { row: Row; properties: Property[] }) {
  return properties.map(property => {
    const value = readCell(row, property);
    if (value === null || value === '' || Array.isArray(value) && !value.length) return null;
    return <span key={property.id} title={propertyLabel(property)}><CellValue property={property} value={value} readOnly /></span>;
  });
}

export function SharedDatabase({ view }: { view: SharedView }) {
  const rows = useMemo(() => sharedRows(view), [view]);
  const properties = view.fields.map(({ property }) => property);
  const icon = properties.some(property => property.type === 'icon');
  const details = properties.filter(property => property.type !== 'title' && property.type !== 'icon');
  const date = properties.find(property => property.id === view.dateId);
  const checkbox = properties.find(property => property.id === view.checkboxId);
  const group = properties.find(property => property.id === view.groupBy);

  if (view.type === 'calendar' && date) {
    return <section className="database-view" data-view="calendar" aria-label={view.name}>
      <DatabaseCalendar rows={rows} property={date} icon={icon} fields={details.filter(property => property !== date)} />
    </section>;
  }
  if (view.type === 'list') {
    return <section className="database-view" data-view="list" aria-label={view.name}>
      <ul className="db-list">
        {rows.map(row => {
          const Check = checkbox && readCell(row, checkbox) === true ? SquareCheck : Square;
          return <li className="db-list-row shared-list-row" key={row.note.id}>
            {checkbox && <Check size={17} aria-label={Check === SquareCheck ? t("Zaznaczone") : t("Niezaznaczone")} />}
            <strong>{noteTitle(row.note)}</strong>
            <div className="shared-list-values"><FieldValues row={row} properties={details.filter(property => property !== checkbox)} /></div>
          </li>;
        })}
      </ul>
    </section>;
  }
  if (view.type === 'board' && group) {
    const groups = [...(group.options ?? []), { id: null, label: t("Brak statusu") }];
    return <section className="database-view" data-view="board" aria-label={view.name}>
      <KanbanScroll>
        {groups.map(option => {
          const members = rows.filter(row => readCell(row, group) === option.id);
          return option.id || members.length ? <section key={option.id ?? ''} className="db-lane" aria-label={option.label}>
            <header>{'color' in option ? <OptionChip option={option} status /> : option.label}</header>
            <div className="db-cards">
              {members.map(row => <article key={row.note.id} className="db-card shared-card">
                <strong className="db-card-title">{icon && <NoteIcon value={row.note.icon} size={16} />}{noteTitle(row.note)}</strong>
                <div className="db-card-details"><FieldValues row={row} properties={details.filter(property => property !== group)} /></div>
              </article>)}
            </div>
          </section> : null;
        })}
      </KanbanScroll>
    </section>;
  }
  return <section className="database-view" data-view="table" aria-label={view.name}>
    <HorizontalPane className="db-scroll" tabIndex={0} role="region" aria-label={view.name}>
      <table className="db-table shared-table" data-fit-columns={view.fields.some(field => field.mobileMin) || undefined} style={{
        '--table-width': `${view.fields.reduce((sum, field) => sum + columnWidth(field.width), 0)}px`,
        '--table-touch-width': `${view.fields.reduce((sum, field) => sum + columnSizes[columnSize(field.width)], 0)}px`,
      } as CSSProperties}>
        <colgroup>{view.fields.map(({ property, width, mobileMin }) => <col key={property.id} className="db-table-column"
          data-mobile-min={mobileMin || undefined} style={{
            '--column-width': `${columnWidth(width)}px`, '--column-touch-width': `${columnSizes[columnSize(width)]}px`,
          } as CSSProperties} />)}</colgroup>
        <thead><tr>{view.fields.map(({ property, mobileMin }) => <th key={property.id} scope="col" data-mobile-min={mobileMin || undefined}>
          <div className="db-column-heading"><PropertyIcon type={property.type} /><span>{propertyLabel(property)}</span></div>
        </th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.note.id}>{view.fields.map(({ property, mobileMin }) => <td key={property.id} data-mobile-min={mobileMin || undefined}>
          <div className="db-table-cell"><CellValue property={property} value={readCell(row, property)} readOnly /></div>
        </td>)}</tr>)}</tbody>
      </table>
    </HorizontalPane>
  </section>;
}

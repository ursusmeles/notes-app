import { Square, SquareCheck } from 'lucide-react';
import { CellValue, CheckboxCell } from './DatabaseCells';
import { readCell, type Property, type Row } from './databaseModel';
import { t } from './language';
import { noteTitle } from './noteModel';

export type CardToggle = (id: string, property: Property, checked: boolean) => Promise<void>;

// Only fields displayed on this card count towards completion. The public
// calendar has no write handler and keeps its non-interactive check marks.
export function cardProperties(row: Row, fields: Property[], layout: 'board' | 'gallery' | 'calendar',
  onToggle?: CardToggle, agendaDate?: string) {
  const values = fields.flatMap(property => {
    const value = readCell(row, property);
    if (property.id === agendaDate && (typeof value !== 'string' || !value.includes('T'))) return [];
    return value == null || value === '' || Array.isArray(value) && !value.length ? [] : [{ property, value }];
  });
  const checks = values.filter(({ property }) => property.type === 'checkbox');
  const complete = checks.length > 0 && checks.every(({ value }) => value === true);
  const calendar = layout === 'calendar';
  const details = values.length > 0 && <div className={calendar ? 'db-calendar-details' : 'db-card-details'}>
    {values.map(({ property, value }) => <span className={calendar ? 'db-calendar-value' : 'db-card-property'}
      data-type={property.type} key={property.id} title={property.name}>
      {property.id === agendaDate && typeof value === 'string' ? <time dateTime={value}>{value.slice(11, 16)}</time> :
        property.type !== 'checkbox' ? <CellValue property={property} value={value} compact={layout === 'gallery'} readOnly={!onToggle}/> :
        onToggle ? <CheckboxCell label={property.name + ': ' + noteTitle(row.note)} checked={value === true}
          onChange={checked => onToggle(row.note.id, property, checked)}>
          <span className="db-ellipsize">{property.name}</span>
        </CheckboxCell> : <>
          {value === true ? <SquareCheck size={14} aria-label={t('Zaznaczone')}/> : <Square size={14} aria-label={t('Niezaznaczone')}/>}
          <span className="db-ellipsize">{property.name}</span>
        </>}
    </span>)}
  </div>;
  return { complete, details };
}

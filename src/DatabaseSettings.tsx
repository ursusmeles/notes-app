import { layouts, type Layout } from './viewOptions';
import { locale, t } from './language';
import { useRelations } from './DatabaseRelations';
import { RelationFilter, RelationSettings, validRelationSettings } from './RelationSettings';
import { closestCenter, DndContext, DragOverlay } from '@dnd-kit/core';
import { ChevronDown, ChevronUp, Eye, EyeOff, GripVertical, Plus, Sigma, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { maxFormulaDecimalPlaces, validFormulaDecimalPlaces, type Formula } from '../shared/databaseFormula.mjs';
import { ColorPicker, DatabaseDialog, OptionChip, PropertyIcon } from './DatabaseCells';
import {
  boardGroup, calendarDate, columnSize, columnSizes, customTypes, dateFormats, filterOperators, formatDate, listCheckbox, makeFilter, makeProperty, moveItem,
  numberInput, operators, parseNumber,
  columnSizing, propertyLabels, supportsColumnSummary, viewColumns, viewNames, type Column, type ColumnSize, type CustomType, type Database, type FilterOp, type FilterRule,
  type Option, type Property, type Value, type View,
} from './databaseModel';
import { IconPicker } from './NoteIcon';
import { autoFocusOptionalField, Button, ModalTab } from './ui';
import { useReorderableRow, useRowReordering } from './useRowReordering';

const preferredCurrencies = ['PLN', 'USD', 'EUR'];
const allCurrencies = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : ['GBP', 'CHF', 'CZK', 'JPY'];
const currencyNames = {
  'pl-PL': new Intl.DisplayNames('pl-PL', { type: 'currency' }),
  'en-GB': new Intl.DisplayNames('en-GB', { type: 'currency' }),
};
const otherCurrencies = allCurrencies.filter(code => !preferredCurrencies.includes(code));

function OrderButtons({ name, index, length, onMove }: { name: string; index: number; length: number; onMove: (shift: number) => void }) {
  return <span className="db-order">
    <Button className="db-square" aria-label={t("Przesuń wyżej: {0}", name)} disabled={index === 0} onClick={() => onMove(-1)}><ChevronUp size={15} aria-hidden="true" /></Button>
    <Button className="db-square" aria-label={t("Przesuń niżej: {0}", name)} disabled={index === length - 1} onClick={() => onMove(1)}><ChevronDown size={15} aria-hidden="true" /></Button>
  </span>;
}

type OperandDraft = string | { field: string };

function FormulaInput({ label, value, fields, onChange }: {
  label: string; value: OperandDraft; fields: Property[]; onChange: (operand: OperandDraft) => void;
}) {
  const field = typeof value === 'string' ? '' : value.field;
  return <div>
    <label>{label}<select value={field} onChange={event => {
      const field = event.currentTarget.value;
      onChange(field ? { field } : '0');
    }}>
      <option value="">{t("Wpisana liczba")}</option>
      {field && !fields.some(property => property.id === field) ? <option value={field}>{t("Usunięte pole")}</option> : null}
      {fields.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
    </select></label>
    {typeof value === 'string' ? <input aria-label={t("Wartość: {0}", label.toLowerCase())} inputMode="decimal" value={value}
      onChange={event => onChange(event.currentTarget.value)} /> : null}
  </div>;
}

export function PropertyDialog({ property, properties, onClose, onSave, onRemove }: {
  property?: Property; properties: Property[]; onClose: () => void;
  onSave: (property: Property) => Promise<void>; onRemove: (id: string) => Promise<void>;
}) {
  const sources = useRelations();
  const [draft, setDraft] = useState(() => property ?? makeProperty('text', ''));
  const [optionText, setOptionText] = useState('');
  const [activeColor, setActiveColor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [operator, setOperator] = useState<Formula['operator']>(property?.formula?.operator ?? '+');
  const [left, setLeft] = useState<OperandDraft>(() => typeof property?.formula?.left === 'object' ? property.formula.left : numberInput(property?.formula?.left ?? 0));
  const [right, setRight] = useState<OperandDraft>(() => typeof property?.formula?.right === 'object' ? property.formula.right : numberInput(property?.formula?.right ?? 0));
  const [roundUp, setRoundUp] = useState(property?.formula?.roundUp === true);
  const [decimalPlaces, setDecimalPlaces] = useState(String(property?.formula?.decimalPlaces ?? 0));
  const choices = draft.options ?? [];
  const numericFields = properties.filter(property => property.type === 'number' || property.type === 'currency' || property.type === 'progress');

  function changeOption(id: string, changes: Partial<Option>) {
    setDraft(current => ({ ...current, options: current.options?.map(option => option.id === id ? { ...option, ...changes } : option) }));
  }

  function addOption() {
    const label = optionText.trim();
    if (!label || choices.some(option => option.label.toLocaleLowerCase('pl-PL') === label.toLocaleLowerCase('pl-PL'))) return;
    setDraft(current => ({ ...current, options: [...choices, { id: crypto.randomUUID(), label, color: 'neutral' }] }));
    setOptionText('');
  }

  async function commit(remove = false) {
    const options = draft.options?.map(option => ({ ...option, label: option.label.trim() }));
    let formula: Formula | undefined;
    if (!remove && !validRelationSettings(draft, properties, sources)) {
      setError(t("Wybierz dostępną bazę i poprawne pola relacji."));
      return;
    }
    if (!remove && draft.type === 'formula') {
      const first = typeof left === 'string' ? parseNumber(left) : left;
      const second = typeof right === 'string' ? parseNumber(right) : right;
      if (first == null || second == null) {
        setError(t("Wpisz poprawną liczbę lub wybierz pole."));
        return;
      }
      const precision = decimalPlaces === '' ? undefined : Number(decimalPlaces);
      if (roundUp && !validFormulaDecimalPlaces(precision)) {
        setError(t("Wpisz liczbę miejsc po przecinku od 0 do {0}.", maxFormulaDecimalPlaces));
        return;
      }
      formula = { operator, left: first, right: second,
        ...(roundUp ? { roundUp: true, decimalPlaces: precision } : {}) };
    }
    if (!remove && options && (options.some(option => !option.label) ||
        new Set(options.map(option => option.label.toLocaleLowerCase('pl-PL'))).size !== options.length)) {
      setError(t("Opcje muszą mieć różne, niepuste nazwy."));
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (remove) await onRemove(draft.id);
      else await onSave({ ...draft, name: draft.name.trim() || t(propertyLabels[draft.type]), options, formula,
        defaultStatus: draft.type !== 'status' ? undefined : options?.some(option => option.id === draft.defaultStatus) ? draft.defaultStatus : options?.[0]?.id });
      onClose();
    } catch { setBusy(false); setError(t("Nie udało się zapisać właściwości.")); }
  }

  return <DatabaseDialog label={property ? t("Edytuj właściwość") : t("Nowa właściwość")} onClose={onClose}>
    <form className="db-form" onSubmit={event => { event.preventDefault(); void commit(); }}>
      <label>{t("Nazwa")}<input value={draft.name} placeholder={t(propertyLabels[draft.type])} autoFocus={autoFocusOptionalField()} onChange={event => setDraft({ ...draft, name: event.currentTarget.value })} /></label>
      {!property ? <label>{t("Typ")}<select value={draft.type} onChange={event => {
        setDraft({ ...makeProperty(event.currentTarget.value as CustomType, draft.name), id: draft.id });
        setOptionText('');
      }}>{customTypes.map(type => <option value={type} key={type}>{t(propertyLabels[type])}</option>)}</select></label> : null}
      {(draft.type === 'relation' || draft.type === 'rollup') && <RelationSettings draft={draft} properties={properties} onChange={setDraft} />}
      {draft.type === 'progress' && <label>{t("Wygląd postępu")}<select value={draft.display ?? 'bar'}
        onChange={event => setDraft({ ...draft, display: event.currentTarget.value as Property['display'] })}>
        <option value="bar">{t("Pasek")}</option>
        <option value="ring">{t("Pierścień")}</option>
      </select></label>}
      {draft.type === 'formula' ? <div className="db-formula-editor">
        <FormulaInput label={t("Pierwszy składnik")} value={left} fields={numericFields} onChange={setLeft} />
        <label>{t("Działanie")}<select value={operator} onChange={event => setOperator(event.currentTarget.value as Formula['operator'])}>
          <option value="+">{t("+ Dodawanie")}</option><option value="-">{t("− Odejmowanie")}</option>
          <option value="*">{t("× Mnożenie")}</option><option value="/">{t("÷ Dzielenie")}</option>
        </select></label>
        <FormulaInput label={t("Drugi składnik")} value={right} fields={numericFields} onChange={setRight} />
        <label className="db-check-label">
          <input type="checkbox" checked={roundUp} onChange={event => setRoundUp(event.currentTarget.checked)} />
          {t("Zaokrąglij w górę")}
        </label>
        {roundUp && <label>{t("Miejsca po przecinku")}
          <input type="number" inputMode="numeric" min={0} max={maxFormulaDecimalPlaces} step={1} required
            value={decimalPlaces} onChange={event => setDecimalPlaces(event.currentTarget.value)} />
        </label>}
      </div> : null}
      {draft.type === 'currency' ? <label>{t("Waluta")}<select value={draft.currency ?? 'PLN'} onChange={event => setDraft({ ...draft, currency: event.currentTarget.value })}>
        <optgroup label={t("Najczęściej używane")}>{preferredCurrencies.map(code => <option key={code} value={code}>{code} · {currencyNames[locale()].of(code)}</option>)}</optgroup>
        <optgroup label={t("Pozostałe waluty")}>{otherCurrencies.map(code => <option key={code} value={code}>{code} · {currencyNames[locale()].of(code)}</option>)}</optgroup>
      </select></label> : null}
      {draft.type === 'date' ? <label>{t("Format daty")}<select value={draft.dateFormat ?? 'dotted'} onChange={event => setDraft({ ...draft, dateFormat: event.currentTarget.value as Property['dateFormat'] })}>
        {dateFormats.map(format => <option key={format} value={format}>{formatDate('2026-12-31', format)}</option>)}
      </select></label> : null}
      {draft.type === 'status' || draft.type === 'tags' ? <div className="db-config-options">
        <span className="db-section-label">{draft.type === 'status' ? t("Statusy") : t("Etykiety")}</span>
        {choices.map((option, index) => <div className="db-option-config" key={option.id}>
          <div className="db-setting-row">
            <Button className="db-color-button" aria-label={t("Zmień kolor: {0}", option.label)} aria-expanded={activeColor === option.id}
              onClick={() => setActiveColor(activeColor === option.id ? null : option.id)}><OptionChip option={option} status={draft.type === 'status'} /></Button>
            <input aria-label={t("Nazwa opcji {0}", index + 1)} value={option.label} onChange={event => changeOption(option.id, { label: event.currentTarget.value })} />
            <OrderButtons name={option.label} index={index} length={choices.length} onMove={shift => setDraft({ ...draft, options: moveItem(choices, index, shift) })} />
            <Button className="db-square" aria-label={t("Usuń opcję: {0}", option.label)} onClick={() => setDraft({ ...draft, options: choices.filter(choice => choice.id !== option.id) })}><Trash2 size={15} aria-hidden="true" /></Button>
          </div>
          {activeColor === option.id ? <ColorPicker value={option.color} onChange={color => changeOption(option.id, { color })} /> : null}
        </div>)}
        <div className="db-setting-row">
          <input aria-label={t("Nazwa nowej opcji")} placeholder={draft.type === 'status' ? t("Nowy status") : t("Nowa etykieta")} value={optionText}
            onChange={event => setOptionText(event.currentTarget.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addOption(); }
            }} />
          <Button className="db-action" disabled={!optionText.trim()} onClick={addOption}><Plus size={15} aria-hidden="true" /> {t("Dodaj")}</Button>
        </div>
      </div> : null}
      {error ? <p className="db-error" role="alert">{error}</p> : null}
      <footer className="db-dialog-actions">
        {property ? <Button className="db-action db-danger" disabled={busy} onClick={() => void commit(true)}>{t("Usuń właściwość")}</Button> : null}
        <Button className="db-action db-primary" disabled={busy} type="submit">{property ? t("Zapisz") : t("Dodaj właściwość")}</Button>
      </footer>
    </form>
  </DatabaseDialog>;
}

export function ViewDialog({ view, properties, canRemove, onSave, onClose, onRemove, onPatch }: {
  view?: View; properties: Property[]; canRemove: boolean; onSave: (layout: Layout) => Promise<void>;
  onClose: () => void; onRemove: () => Promise<void>; onPatch: PatchView;
}) {
  const [name, setName] = useState(view?.name ?? '');
  const [type, setType] = useState<View['type']>(view?.type ?? 'table');
  const [group, setGroup] = useState(view?.groupBy ?? '');
  const [subGroup, setSubGroup] = useState(view?.subGroupBy ?? '');
  const [end, setEnd] = useState(view?.endDateId ?? '');
  const [checked, setChecked] = useState(view?.checkboxId ?? '');
  const [dateId, setDateId] = useState(view?.dateId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [section, setSection] = useState(view ? 'columns' : 'layout');
  const statuses = properties.filter(property => property.type === 'status');
  const checkboxes = properties.filter(property => property.type === 'checkbox');
  const dates = properties.filter(property => property.type === 'date');
  const chosenCheckbox = checkboxes.find(property => property.id === checked) ?? checkboxes[0];
  const chosenDate = calendarDate({ dateId }, dates);
  const groupOptions = properties.filter(p => p.type !== 'icon');
  const groupId = groupOptions.find(p=>p.id===group)?.id ?? (type === 'board' ? statuses[0]?.id : undefined);
  const endDates = dates.filter(d=>d.id!==chosenDate?.id);
  const endId = endDates.find(d=>d.id===end)?.id ?? endDates[0]?.id;
  const grouped = type==='board' || type==='table' || type==='list';
  const dateLayout = type==='calendar' || type==='timeline';
  const defaultName = t(viewNames[type]);

  async function commit(remove = false) {
    setBusy(true);
    setError(false);
    try {
      if (remove) await onRemove();
      else await onSave({ name: name.trim() || defaultName, type,
        groupBy: grouped ? groupId : undefined, subGroupBy: type==='board' && subGroup && subGroup!==groupId ? subGroup : undefined,
        checkboxId: chosenCheckbox?.id, dateId: chosenDate?.id, endDateId: endId });
      onClose();
    } catch { setBusy(false); setError(true); }
  }

  return <DatabaseDialog label={view ? t("Ustawienia widoku") : t("Nowy widok")} onClose={onClose}>
    {view && <div className="db-view-settings-tabs" role="group" aria-label={t("Ustawienia widoku")}>
      <ModalTab className="db-tab" aria-pressed={section === 'columns'} onClick={() => setSection('columns')}>
        {['gallery','calendar','board','timeline'].includes(view.type) ? t("Właściwości kart") : t("Kolumny widoku")}
      </ModalTab>
      <ModalTab className="db-tab" aria-pressed={section === 'layout'} onClick={() => setSection('layout')}>{t("Układ")}</ModalTab>
    </div>}
    {view && section === 'columns' ? <ColumnSettings view={view} properties={properties} onPatch={onPatch} /> :
    <form className="db-form" onSubmit={event => { event.preventDefault(); void commit(); }}>
      <label>{t("Nazwa")}<input value={name} onChange={event => setName(event.currentTarget.value)} placeholder={defaultName} autoFocus={autoFocusOptionalField()} /></label>
      <div className="db-layout-options" role="group" aria-label={t("Układ")}>
        {(Object.keys(layouts) as View['type'][]).map(kind=>{
          const Icon = layouts[kind];
          return <ModalTab key={kind} aria-pressed={type===kind} onClick={()=>{
            if (name===defaultName) setName('');
            if (type==='board' && kind!=='board') setGroup('');
            setType(kind);
          }}><Icon size={18} strokeWidth={1.6}/>{t(viewNames[kind])}</ModalTab>;
        })}
      </div>
      {grouped && <label>{t("Grupuj według")}<select value={groupId ?? ''} onChange={event => setGroup(event.currentTarget.value)}>
        {type !== 'board' ? <option value="">{t("Brak")}</option> : !statuses.length && <option value="">{t("Nowy status")}</option>}
        {groupOptions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>}
      {type === 'board' && <label>{t("Podgrupy")}<select value={groupId===subGroup ? '' : subGroup} onChange={event=>setSubGroup(event.currentTarget.value)}>
        <option value="">{t("Brak")}</option>
        {groupOptions.filter(p=>p.id!==groupId).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>}
      {type === 'list' && checkboxes.length > 1 ? <label>{t("Pole wyboru")}<select value={chosenCheckbox?.id}
        onChange={event => setChecked(event.currentTarget.value)}>{checkboxes.map(property => (
          <option key={property.id} value={property.id}>{property.name}</option>
        ))}</select></label> : null}
      {type === 'board' && !groupId && <p className="db-muted">{t("Tablica doda właściwość Status.")}</p>}
      {dateLayout && <label>{type==='timeline' ? t("Data początkowa") : t("Pole daty")}
        <select value={chosenDate?.id ?? ''} onChange={event=>setDateId(event.currentTarget.value)}>
          {!dates.length && <option value="">{t("Nowa data")}</option>}
          {dates.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>}
      {type==='timeline' && <label>{t("Data końcowa")}<select value={endId ?? ''} onChange={event=>setEnd(event.currentTarget.value)}>
        {!endDates.length && <option value="">{t("Nowa data")}</option>}
        {endDates.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>}
      {error ? <p className="db-error" role="alert">{t("Nie udało się zapisać widoku.")}</p> : null}
      <footer className="db-dialog-actions">
        {view && canRemove ? <Button className="db-action db-danger" disabled={busy} onClick={() => void commit(true)}>{t("Usuń widok")}</Button> : null}
        <Button className="db-action db-primary" type="submit" disabled={busy}>{view ? t("Zapisz") : t("Dodaj widok")}</Button>
      </footer>
    </form>}
  </DatabaseDialog>;
}

export function PropertiesDialog({ config, onClose, onEdit }: { config: Database; onClose: () => void; onEdit: (id?: string) => void }) {
  return <DatabaseDialog label={t("Właściwości bazy")} onClose={onClose}>
    <div className="db-form">
      {config.properties.map(property => <Button className="db-property-menu" key={property.id} onClick={() => onEdit(property.id)}>
        <PropertyIcon type={property.type} /><span>{property.name}</span><small>{t(propertyLabels[property.type])}</small>
      </Button>)}
      <Button className="db-action" onClick={() => onEdit()}><Plus size={16} aria-hidden="true" /> {t("Dodaj właściwość")}</Button>
    </div>
  </DatabaseDialog>;
}

type PatchView = (edit: (view: View) => View) => void;

function ColumnSetting({ column, property, touch, fixed, cardView, dropEdge, onChange }: {
  column: Column; property: Property; touch: boolean; fixed: boolean; cardView: boolean;
  dropEdge?: 'before' | 'after'; onChange: (change: Partial<Column>) => void;
}) {
  const { row, setActivatorNodeRef, listeners, attributes, isDragging, isOver } = useReorderableRow<HTMLDivElement>(column.id, fixed);
  const Visibility = column.hidden ? EyeOff : Eye;
  const size = columnSize(column.width);
  const sizing = columnSizing(column, fixed && !cardView);
  const custom = !touch && column.width !== columnSizes[size];
  return <div ref={row} className="db-setting-row db-column-setting" data-dragging={isDragging || undefined}
    data-drop={isOver && !isDragging ? dropEdge : undefined}>
    <Button className="db-square db-drag-handle" ref={setActivatorNodeRef} {...attributes} {...listeners}
      disabled={fixed} aria-label={t("Przestaw {0}: {1}", cardView ? t("właściwość") : t("kolumnę"), property.name)}><GripVertical size={17} aria-hidden="true" /></Button>
    <Button className="db-square" disabled={property.type === 'title'} aria-label={`${column.hidden ? t("Pokaż") : t("Ukryj")}: ${property.name}`}
      aria-pressed={!column.hidden} onClick={() => onChange({ hidden: !column.hidden })}><Visibility size={16} aria-hidden="true" /></Button>
    <span className="db-setting-name"><PropertyIcon type={property.type} /><span>{property.name}</span></span>
    {!cardView && supportsColumnSummary(property) && <Button className="db-square db-summary-setting"
      aria-label={t("Suma: {0}", property.name)} title={t("Suma: {0}", property.name)} aria-pressed={column.summary !== false}
      onClick={() => onChange({ summary: column.summary === false })}><Sigma size={16} aria-hidden="true" /></Button>}
    {!cardView && <select className="db-size-select" data-custom={custom || undefined} aria-label={t("Rozmiar: {0}", property.name)}
      value={sizing !== 'fixed' ? sizing : custom ? 'custom' : size}
      onChange={event => {
        const value = event.currentTarget.value;
        if (value === 'auto' || value === 'min') onChange({ auto: value === 'auto', mobileMin: value === 'min' });
        else onChange({ width: columnSizes[value as ColumnSize], auto: false, mobileMin: false });
      }}>
      <option value="auto">Auto</option>
      <option value="min">Min</option>
      {(Object.keys(columnSizes) as ColumnSize[]).map(option => <option key={option} value={option}>{option.toUpperCase()}</option>)}
      {custom ? <option value="custom" disabled>{column.width} px</option> : null}
    </select>}
  </div>;
}

function ColumnSettings({ view, properties, onPatch }: {
  view: View; properties: Property[]; onPatch: PatchView;
}) {
  const [draggedId, setDraggedId] = useState<string>();
  const list = view.type === 'list';
  const cardView = ['gallery','calendar','board','timeline'].includes(view.type);
  const fixedColumn = list ? 'title' : cardView ? 'icon' : undefined;
  const structuralField = list ? listCheckbox(view, properties) : view.type === 'board' ? boardGroup(view, properties) : undefined;
  const columns = viewColumns(view, properties).filter(column => column.id !== structuralField?.id && (!cardView || column.id !== 'title'));
  if (fixedColumn) columns.sort((a, b) => Number(b.id === fixedColumn) - Number(a.id === fixedColumn));
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const draggedIndex = columns.findIndex(column => column.id === draggedId);
  const dragged = properties.find(property => property.id === draggedId);
  const sensors = useRowReordering(columns.filter(column => column.id !== fixedColumn).map(column => column.id));

  return <DndContext sensors={sensors} collisionDetection={closestCenter}
      onDragStart={({ active }) => setDraggedId(String(active.id))} onDragCancel={() => setDraggedId(undefined)}
      onDragEnd={({ active, over }) => {
        setDraggedId(undefined);
        if (!over || active.id === over.id) return;
        onPatch(current => {
          const ordered = viewColumns(current, properties);
          const from = ordered.findIndex(column => column.id === active.id);
          const to = ordered.findIndex(column => column.id === over.id);
          return from < 0 || to < 0 ? current : { ...current, columns: moveItem(ordered, from, to - from) };
        });
      }}
      accessibility={{ screenReaderInstructions: { draggable: t("Spacja podnosi lub odkłada element. Użyj strzałek w górę i w dół, żeby zmienić kolejność.") },
        announcements: { onDragStart: () => t("Podniesiono element."), onDragOver: ({ over }) => over ? properties.find(entry => entry.id === over.id)?.name : undefined,
          onDragEnd: () => t("Zakończono zmianę kolejności."), onDragCancel: () => t("Anulowano przenoszenie.") } }}>
      <div className="db-form db-column-list">
        {columns.map((column, index) => <ColumnSetting key={column.id} column={column} property={properties.find(entry => entry.id === column.id)!}
          touch={touch} cardView={cardView}
          fixed={column.id === fixedColumn} dropEdge={draggedIndex < 0 ? undefined : index < draggedIndex ? 'before' : 'after'} onChange={change => onPatch(current => ({
            ...current, columns: viewColumns(current, properties).map(entry => entry.id === column.id ? { ...entry, ...change } : entry),
          }))} />)}
      </div>
      <DragOverlay dropAnimation={null}>{dragged ? <div className="db-column-preview"><GripVertical size={16} aria-hidden="true" />
        <PropertyIcon type={dragged.type} /> {dragged.name}</div> : null}</DragOverlay>
    </DndContext>;
}

function PropertySelect({ value, properties, onChange }: { value: string; properties: Property[]; onChange: (id: string) => void }) {
  return <select aria-label={t("Właściwość")} value={value} onChange={event => onChange(event.currentTarget.value)}>
    {properties.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
  </select>;
}

function FilterValue({ rule, property, onChange }: { rule: FilterRule; property: Property; onChange: (value: Value) => void }) {
  const [iconOpen, setIconOpen] = useState(false);
  if (rule.op === 'empty' || rule.op === 'filled') return null;
  if (property.type === 'relation') return <RelationFilter property={property} value={rule.value} onChange={onChange} />;
  if (property.type === 'checkbox') return <select aria-label={t("Wartość filtra")} value={rule.value ? 'true' : 'false'} onChange={event => onChange(event.currentTarget.value === 'true')}>
    <option value="true">{t("Zaznaczone")}</option><option value="false">{t("Niezaznaczone")}</option>
  </select>;
  if (property.type === 'status' || property.type === 'tags') return <select aria-label={t("Wartość filtra")} value={String(rule.value ?? '')} onChange={event => onChange(event.currentTarget.value || null)}>
    <option value="">{t("Wybierz opcję")}</option>{property.options?.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
  </select>;
  if (property.type === 'icon') return <>
    <Button className="db-action" onClick={() => setIconOpen(true)}>{rule.value ? t("Zmień ikonę") : t("Wybierz ikonę")}</Button>
    {iconOpen ? <IconPicker value={typeof rule.value === 'string' ? rule.value : null} onClose={() => setIconOpen(false)}
      onSelect={value => { onChange(value); setIconOpen(false); }} /> : null}
  </>;
  if (property.type === 'date') return <input aria-label={t("Wartość filtra")} type="date" lang={locale()} value={String(rule.value ?? '')}
    onChange={event => onChange(event.currentTarget.value || null)} />;
  const numeric = ['number', 'currency', 'formula', 'progress', 'rollup'].includes(property.type);
  const display = typeof rule.value === 'number' ? numberInput(rule.value) : String(rule.value ?? '');
  return <input aria-label={t("Wartość filtra")} inputMode={numeric ? 'decimal' : undefined} defaultValue={display}
    placeholder={t("Wartość")} onBlur={event => {
      const current = event.currentTarget.value;
      const next = numeric ? parseNumber(current) : current || null;
      if (next === undefined) { event.currentTarget.value = display; return; }
      if (next !== rule.value) onChange(next);
    }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}

export function RulesDialog({ kind, view, properties, onPatch, onClose }: {
  kind: 'filters' | 'sorts'; view: View; properties: Property[]; onPatch: PatchView; onClose: () => void;
}) {
  const first = properties.find(property => property.type === 'title')!;
  const label = kind === 'filters' ? t("Filtry") : t("Sortowanie");
  return <DatabaseDialog label={label} onClose={onClose}>
    <div className="db-form">
      {kind === 'filters' ? <>
        {view.filters.length > 1 ? <label>{t("Uwzględnij")}<select value={view.filterJoin} onChange={event => {
          const filterJoin = event.currentTarget.value === 'any' ? 'any' : 'all';
          onPatch(current => ({ ...current, filterJoin }));
        }}><option value="all">{t("Wszystkie warunki")}</option><option value="any">{t("Dowolny warunek")}</option></select></label> : null}
        {view.filters.map((rule, index) => {
          const property = properties.find(entry => entry.id === rule.property) ?? first;
          function patch(changes: Partial<FilterRule>) {
            onPatch(current => ({ ...current, filters: current.filters.map(filter => filter.id === rule.id ? { ...filter, ...changes } : filter) }));
          }
          return <div className="db-rule" key={rule.id}>
            <div className="db-setting-row">
              <PropertySelect value={property.id} properties={properties} onChange={id => patch(makeFilter(properties.find(entry => entry.id === id) ?? first, rule.id))} />
              <OrderButtons name={t("Filtr {0}", index + 1)} index={index} length={view.filters.length} onMove={shift => onPatch(current => ({ ...current,
                filters: moveItem(current.filters, current.filters.findIndex(filter => filter.id === rule.id), shift) }))} />
              <Button className="db-square" aria-label={t("Usuń filtr {0}", index + 1)} onClick={() => onPatch(current => ({ ...current,
                filters: current.filters.filter(filter => filter.id !== rule.id) }))}><Trash2 size={15} aria-hidden="true" /></Button>
            </div>
            <div className="db-setting-row db-rule-comparison">
              <select aria-label={t("Warunek")} value={rule.op} onChange={event => patch({ op: event.currentTarget.value as FilterOp })}>
                {filterOperators(property.type).map(op => <option key={op} value={op}>{t(operators[op])}</option>)}
              </select>
              <FilterValue key={rule.property} rule={rule} property={property} onChange={value => patch({ value })} />
            </div>
          </div>;
        })}
        <Button className="db-action" onClick={() => onPatch(current => ({ ...current, filters: [...current.filters, makeFilter(first)] }))}><Plus size={16} aria-hidden="true" /> {t("Dodaj filtr")}</Button>
      </> : <>
        {view.sorts.map((rule, index) => <div className="db-setting-row" key={rule.id}>
          <PropertySelect value={rule.property} properties={properties} onChange={property => onPatch(current => ({ ...current,
            sorts: current.sorts.map(entry => entry.id === rule.id ? { ...entry, property } : entry) }))} />
          <select aria-label={t("Kierunek")} value={rule.direction} onChange={event => {
            const direction = event.currentTarget.value === 'desc' ? 'desc' : 'asc';
            onPatch(current => ({ ...current, sorts: current.sorts.map(entry => entry.id === rule.id ? { ...entry, direction } : entry) }));
          }}><option value="asc">{t("Rosnąco")}</option><option value="desc">{t("Malejąco")}</option></select>
          <OrderButtons name={t("Sortowanie {0}", index + 1)} index={index} length={view.sorts.length} onMove={shift => onPatch(current => ({ ...current,
            sorts: moveItem(current.sorts, current.sorts.findIndex(sort => sort.id === rule.id), shift) }))} />
          <Button className="db-square" aria-label={t("Usuń sortowanie {0}", index + 1)} onClick={() => onPatch(current => ({ ...current,
            sorts: current.sorts.filter(sort => sort.id !== rule.id) }))}><Trash2 size={15} aria-hidden="true" /></Button>
        </div>)}
        <Button className="db-action" onClick={() => onPatch(current => ({ ...current,
          sorts: [...current.sorts, { id: crypto.randomUUID(), property: first.id, direction: 'asc' }] }))}><Plus size={16} aria-hidden="true" /> {t("Dodaj sortowanie")}</Button>
      </>}
    </div>
  </DatabaseDialog>;
}

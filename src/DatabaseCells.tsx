import { dateFormatter, locale, t } from './language';
import { ProgressValue, RelationPicker, RelationValue } from './DatabaseRelations';
import {
  ArrowUpRight, CalendarDays, CheckSquare, CircleDot, CircleGauge, Coins, Globe, ListTree, Workflow, Hash, Image, Link2, Sigma, Tags, TextCursorInput, Type, X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { colors, formatValue, numberInput, parseNumber, type Option, type Property, type PropertyType, type Value } from './databaseModel';
import { NoteIcon } from './NoteIcon';
import { Button, closeOnBackdrop, dismissModal, useModal } from './ui';
import { linkMetadata, openWebLink, webUrl } from './webLinks';

export function CheckboxCell({ label, checked, onChange, children }: {
  label: string; checked: boolean; onChange: (value: boolean) => Promise<void>; children?: ReactNode;
}) {
  const [pending, setPending] = useState<boolean | null>(null);
  return <label className="db-checkbox-cell">
    <input type="checkbox" aria-label={label} checked={pending ?? checked}
      disabled={pending !== null} onChange={event => {
        const next = event.currentTarget.checked;
        setPending(next);
        void onChange(next).catch(() => {}).finally(() => setPending(null));
      }} />
    {children}
  </label>;
}

const icons: Record<PropertyType, LucideIcon> = {
  title: Type, icon: Image, text: TextCursorInput, number: Hash, currency: Coins, tags: Tags,
  date: CalendarDays, url: Link2, checkbox: CheckSquare, status: CircleDot, formula: Sigma,
  relation: Workflow, rollup: ListTree, progress: CircleGauge,
};

export function PropertyIcon({ type }: { type: PropertyType }) {
  const Icon = icons[type];
  return <Icon size={15} strokeWidth={1.7} aria-hidden="true" />;
}

export function OptionChip({ option, status }: { option: Option; status?: boolean }) {
  return <span className="db-chip" data-color={option.color} data-status={status || undefined} title={option.label}>
    {status ? <span className="db-status-dot" aria-hidden="true" /> : null}<span>{option.label}</span>
  </span>;
}

export function DatabaseDialog({ label, onClose, anchor, children, className, caption, focusHeading }: {
  label: string; onClose: () => void; anchor?: DOMRect; children: ReactNode; className?: string; caption?: ReactNode; focusHeading?: boolean;
}) {
  const dialog = useModal(true);
  const dismiss = () => dismissModal(dialog.current, onClose);
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (focusHeading) heading.current?.focus({ preventScroll: true });
  }, [focusHeading]);
  const content = <>
    <header className="db-dialog-header">
      <h2 id={id} ref={heading} tabIndex={focusHeading ? -1 : undefined}>{label}</h2>
      <Button className="db-square" aria-label={t("Zamknij")} onClick={dismiss}><X size={17} aria-hidden="true" /></Button>
    </header>
    {children}
  </>;
  return <dialog ref={dialog} className={className ? 'db-dialog ' + className : 'db-dialog'} data-anchored={!!anchor} aria-labelledby={id}
    data-captioned={caption !== undefined || undefined}
    style={anchor ? { '--popup-x': `${anchor.left}px`, '--popup-y': `${anchor.bottom + 5}px` } as CSSProperties : undefined}
    onCancel={event => { event.preventDefault(); dismiss(); }} onClick={event => closeOnBackdrop(event, dismiss)}>
    {caption !== undefined ? <><div className="db-dialog-card">{content}</div>{caption}</> : content}
  </dialog>;
}

function RichAddress({ value }: { value: string }) {
  const host = useRef<HTMLAnchorElement>(null);
  const [detail, setDetail] = useState<{ value: string; title: string; icon: string | null } | null>(null);
  const [failedIcon, setFailedIcon] = useState<string>();
  const url = webUrl(value);
  useEffect(() => {
    const node = host.current;
    const target = webUrl(value);
    if (!node || !target) return;
    let active = true;
    function load() {
      if (target) void linkMetadata(target).then(info => { if (active && info) setDetail({ value, ...info }); });
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      load();
    });
    observer.observe(node);
    return () => { active = false; observer.disconnect(); };
  }, [value]);
  if (!url) return <span className="db-ellipsize">{value}</span>;
  const preview = detail?.value === value ? detail : null;
  return <a ref={host} className="db-rich-link" href={url.href} title={url.href}
    onClick={event => { event.preventDefault(); void openWebLink(url).catch(console.error); }}>
    {preview?.icon && preview.icon !== failedIcon ?
      <img src={preview.icon} alt="" draggable={false} width="14" height="14" referrerPolicy="no-referrer"
        onError={() => setFailedIcon(preview.icon ?? undefined)} /> : <Globe size={14} strokeWidth={1.8} aria-hidden="true" />}
    <span>{preview?.title || `${url.host}${url.pathname === '/' ? '' : url.pathname}`}</span><ArrowUpRight size={13} aria-hidden="true" />
  </a>;
}

export function CellValue({ property, value, readOnly, compact }: { compact?: boolean; property: Property; value: Value; readOnly?: boolean }) {
  if (property.type === 'progress' && typeof value === 'number') return <ProgressValue property={property} value={value} />;
  if (property.type === 'relation') return <RelationValue property={property} value={value} />;
  if (property.type === 'icon') return <NoteIcon value={typeof value === 'string' ? value : null} size={17} />;
  if (property.type === 'status' || property.type === 'tags') {
    const choices = property.options?.filter(option => Array.isArray(value) ? value.includes(option.id) : option.id === value);
    if (choices?.length) return <span className="db-chips">{choices.map(option => <OptionChip key={option.id} option={option} status={property.type === 'status'} />)}</span>;
  }
  if (property.type === 'url' && typeof value === 'string' && value) {
    if (!readOnly) return <RichAddress value={value} />;
    const url = webUrl(value);
    if (url) return <a className="db-ellipsize" href={url.href} target="_blank" rel="noopener noreferrer">{value}</a>;
  }
  if (property.type === 'checkbox') return <span className="db-ellipsize">{value ? t("Zaznaczone") : t("Niezaznaczone")}</span>;
  if (compact && property.type === 'date' && property.dateFormat === 'short' && typeof value === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0,4)) === new Date().getFullYear() && Number.isFinite(Date.parse(value))) {
    return <time dateTime={value} title={formatValue(value, property)}>
      {dateFormatter({ day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(value))}
    </time>;
  }
  return <span className="db-ellipsize">{formatValue(value, property)}</span>;
}

export function EditCellDialog({ property, value, anchor, onClose, onSave }: {
  property: Property; value: Value; anchor?: DOMRect; onClose: () => void; onSave: (value: Value) => Promise<void>;
}) {
  const [text, setText] = useState(typeof value === 'number' ? numberInput(value) : typeof value === 'string' ? value : '');
  const [date, setDate] = useState(typeof value === 'string' ? value.split('T')[0] ?? '' : '');
  const [time, setTime] = useState(typeof value === 'string' ? value.split('T')[1] ?? '' : '');
  const [withTime, setWithTime] = useState(Boolean(time));
  const [selected, setSelected] = useState(Array.isArray(value) ? value : []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(next: Value) {
    setSaving(true);
    setError('');
    try { await onSave(next); onClose(); }
    catch { setSaving(false); setError(t("Nie udało się zapisać wartości.")); }
  }

  function submit() {
    let next: Value = text.trim() || null;
    if (property.type === 'title' || property.type === 'text') next = text || null;
    if (property.type === 'tags' || property.type === 'relation') next = selected.length ? selected : null;
    if (property.type === 'date') next = date ? `${date}${withTime && time ? `T${time}` : ''}` : null;
    if (property.type === 'number' || property.type === 'currency' || property.type === 'progress') {
      const number = parseNumber(text);
      if (number === undefined) { setError(t("Wpisz poprawną liczbę, np. 1 000,50.")); return; }
      if (property.type === 'progress' && number !== null && (number < 0 || number > 100)) {
        setError(t("Wpisz wartość od 0 do 100%."));
        return;
      }
      next = number;
    }
    if (property.type === 'url' && typeof next === 'string') {
      const address = webUrl(/^[a-z][a-z\d+.-]*:\/\//i.test(next) ? next : `https://${next}`);
      if (!address || /\s/.test(next)) { setError(t("Wpisz poprawny adres HTTP lub HTTPS.")); return; }
      next = address.href;
    }
    void save(next);
  }

  return <DatabaseDialog label={property.name} onClose={onClose} anchor={anchor}>
    <form className="db-form" onSubmit={event => { event.preventDefault(); submit(); }}>
      {property.type === 'relation' ? <RelationPicker property={property} selected={selected} onChange={setSelected} onClose={onClose} />
        : property.type === 'progress' ? <div className="db-progress-editor">
          <input type="range" min="0" max="100" step="1" value={parseNumber(text) ?? 0}
            aria-label={t("Poziom postępu")} onChange={event => setText(event.currentTarget.value)} />
          <input type="text" inputMode="decimal" aria-label={property.name} value={text}
            onChange={event => setText(event.currentTarget.value)} autoFocus />
          <span>%</span>
        </div> : property.type === 'date' ? <>
        <label>{t("Data")}<input aria-label={t("Data")} type="date" lang={locale()} value={date} onChange={event => setDate(event.currentTarget.value)} autoFocus /></label>
        <label className="db-check-label"><input type="checkbox" checked={withTime} onChange={event => setWithTime(event.currentTarget.checked)} /> {t("Uwzględnij godzinę")}</label>
        {withTime ? <label>{t("Godzina")}<input type="time" lang={locale()} required={Boolean(date)} value={time} onChange={event => setTime(event.currentTarget.value)} /></label> : null}
      </> : property.type === 'tags' || property.type === 'status' ? <fieldset className="db-option-list">
        <legend className="visually-hidden">{property.name}</legend>
        {property.type === 'status' ? <label className="db-option-choice"><input type="radio" name="status" checked={!text} onChange={() => setText('')} /><span>{t("Brak statusu")}</span></label> : null}
        {(property.options ?? []).map(option => <label className="db-option-choice" key={option.id}>
          {property.type === 'status'
            ? <input type="radio" name="status" checked={text === option.id} onChange={() => setText(option.id)} />
            : <input type="checkbox" checked={selected.includes(option.id)} onChange={event => setSelected(event.currentTarget.checked
              ? [...selected, option.id] : selected.filter(id => id !== option.id))} />}
          <OptionChip option={option} status={property.type === 'status'} />
        </label>)}
        {!property.options?.length && property.type === 'tags' ? <p className="db-muted">{t("Dodaj etykiety w ustawieniach właściwości.")}</p> : null}
      </fieldset> : property.type === 'text' ? <textarea aria-label={property.name} autoCorrect="off" rows={3} value={text} autoFocus onChange={event => setText(event.currentTarget.value)} /> :
        <input aria-label={property.name} inputMode={property.type === 'number' || property.type === 'currency' ? 'decimal' : property.type === 'url' ? 'url' : undefined}
          value={text} onChange={event => setText(event.currentTarget.value)} autoFocus />}
      {error ? <p className="db-error" role="alert">{error}</p> : null}
      <footer className="db-dialog-actions">
        <Button className="db-action" disabled={saving} onClick={() => void save(null)}>{t("Wyczyść")}</Button>
        <Button className="db-action db-primary" type="submit" disabled={saving}>{t("Zapisz")}</Button>
      </footer>
    </form>
  </DatabaseDialog>;
}

export function ColorPicker({ value, onChange }: { value: Option['color']; onChange: (color: Option['color']) => void }) {
  return <div className="db-palette" role="group" aria-label={t("Kolor")}>
    {(Object.keys(colors) as Option['color'][]).map(color => <button key={color} type="button" className="db-swatch" data-color={color}
      title={t(colors[color])} aria-label={t(colors[color])} aria-pressed={value === color} onClick={() => onChange(color)} />)}
  </div>;
}

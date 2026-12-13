import { ArrowLeft, ArrowRight, ImagePlus, Pencil, Plus, Replace, Trash2, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { embedImage, imageFileTypes, type ImageItem } from './embeddedImages';
import { t, useLanguage } from './language';
import { ImageStrip, MediaLightbox } from './MediaLightbox';
import { Button, closeOnBackdrop, dismissModal, useModal } from './ui';

type MediaProps = {
  gallery: boolean; editable: boolean; items: ImageItem[]; onChange: (items: ImageItem[]) => void;
};

function useImagePicker(onSelect: (additions: ImageItem[]) => void, multiple: boolean) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!files.length) return;
    setError('');
    setBusy(true);
    try {
      const additions: ImageItem[] = [];
      // Decode serially so even a large phone photo selection only needs one
      // full-resolution bitmap in memory at a time.
      for (const file of files) {
        const src = await embedImage(file);
        if (!input.current) return;
        additions.push({ src, alt: '', caption: '', ratio: 1 });
      }
      onSelect(additions);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : t("Nie udało się dodać obrazu."));
    } finally { setBusy(false); }
  }
  return {
    busy,
    pick: () => input.current?.click(),
    field: <>
      <input ref={input} type="file" hidden accept={imageFileTypes} multiple={multiple} onChange={load} disabled={busy} />
      {error && <output className="attachment-error" role="alert">{error}</output>}
      {busy && <output className="attachment-status" role="status">{t("Dodawanie załączników…")}</output>}
    </>,
  };
}

function ImageOptions({ gallery, items, onChange, onClose }: Omit<MediaProps, 'editable'> & {onClose: () => void}) {
  const dialog = useModal(true);
  const close = () => dismissModal(dialog.current, onClose);
  const [draft, setDraft] = useState(items);
  const [index, setIndex] = useState(0);
  const current = draft[index]!;
  const update = (patch: Partial<ImageItem>) => setDraft(previous =>
    previous.map((item, i) => i === index ? { ...item, ...patch } : item));
  const picker = useImagePicker(added => update({ src: added[0]!.src }), false);
  const title = gallery ? t("Edytuj galerię") : t("Edytuj obraz");

  function move(delta: number) {
    const next = [...draft];
    next.splice(index, 1);
    next.splice(index + delta, 0, current);
    setDraft(next);
    setIndex(index + delta);
  }

  function remove() {
    if (draft.length === 1) { onChange([]); return; }
    setDraft(draft.filter((_, i) => i !== index));
    setIndex(Math.min(index, draft.length - 2));
  }

  return createPortal(<dialog ref={dialog} className="db-dialog media-options" aria-label={title}
    onClick={event => closeOnBackdrop(event, close)} onCancel={event => { event.preventDefault(); close(); }}>
    <header className="db-dialog-header">
      <h2>{title}</h2>
      <Button className="icon-button" aria-label={t("Zamknij")} onClick={close}><X size={18} /></Button>
    </header>
    <form className="db-form" onSubmit={event => { event.preventDefault(); onChange(draft); close(); }}>
      <img className="media-option-preview" src={current.src} alt={current.alt ?? ''} referrerPolicy="no-referrer"
        style={{ width: gallery ? '100%' : current.ratio * 100 + '%' }} />
      {draft.length > 1 && <ImageStrip items={draft} index={index} onSelect={setIndex} />}
      {!gallery && <label className="media-width">{t("Szerokość obrazu")}
        <output>{Math.round(current.ratio * 100)}%</output>
        <input type="range" min="15" max="100" step="1" value={Math.round(current.ratio * 100)}
          aria-label={t("Szerokość obrazu")} onChange={event => update({ ratio: Number(event.target.value) / 100 })} />
      </label>}
      <label>{t("Podpis obrazu")}
        <input value={current.caption} onChange={event => update({ caption: event.target.value })} />
      </label>
      <label>{t("Tekst alternatywny")}
        <input value={current.alt ?? ''} onChange={event => update({ alt: event.target.value })} />
      </label>
      {picker.field}
      <div className="db-dialog-actions">
        <Button className="icon-button note-action-delete" title={t("Usuń obraz")} aria-label={t("Usuń obraz")}
          onClick={remove} disabled={picker.busy}><Trash2 size={16} /></Button>
        <Button className="icon-button" title={t("Zmień obraz")} aria-label={t("Zmień obraz")}
          onClick={picker.pick} disabled={picker.busy}><Replace size={16} /></Button>
        {draft.length > 1 && <>
          <Button className="icon-button" aria-label={t("Przesuń obraz w lewo")} title={t("Przesuń obraz w lewo")}
            disabled={index === 0 || picker.busy} onClick={() => move(-1)}><ArrowLeft size={16} /></Button>
          <Button className="icon-button" aria-label={t("Przesuń obraz w prawo")} title={t("Przesuń obraz w prawo")}
            disabled={index === draft.length - 1 || picker.busy} onClick={() => move(1)}><ArrowRight size={16} /></Button>
        </>}
        <Button type="submit" className="primary-button" disabled={picker.busy}>{t("Zapisz")}</Button>
      </div>
    </form>
  </dialog>, document.body);
}

function ImageResize({ ratio, onChange }: { ratio: number; onChange: (ratio: number) => void }) {
  const drag = useRef<{ start: number; size: number; ratio: number } | null>(null);
  function resize(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active) return;
    const value = ratio + 2 * (event.clientX - active.start) / active.size;
    active.ratio = Math.max(.15, Math.min(1, Math.round(value * 100) / 100));
    event.currentTarget.parentElement!.style.width = active.ratio * 100 + '%';
  }
  return <button className="media-resize" type="button" aria-label={t("Szerokość obrazu")}
    role="slider" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={15} aria-valuemax={100}
    onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      onChange(Math.max(.15, Math.min(1, ratio + (event.key === 'ArrowLeft' ? -.05 : .05))));
    }}
    onPointerDown={event => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { start: event.clientX, size: event.currentTarget.parentElement!.parentElement!.clientWidth, ratio };
    }}
    onPointerMove={resize}
    onPointerUp={event => {
      resize(event);
      if (drag.current && drag.current.ratio !== ratio) onChange(drag.current.ratio);
      drag.current = null;
    }}
    onPointerCancel={event => { drag.current = null; event.currentTarget.parentElement!.style.width = ratio * 100 + '%'; }} />;
}

export function MediaImages({ items, gallery, editable, onChange }: MediaProps) {
  useLanguage();
  const [preview, setPreview] = useState<number>();
  const [editing, setEditing] = useState(false);
  const picker = useImagePicker(added => onChange([...items, ...added]), gallery);
  if (!items.length) return editable ? <div className="image-block-picker">
    <Button onClick={picker.pick} disabled={picker.busy}><ImagePlus size={16} />
      {gallery ? t("Wybierz obrazy") : t("Wybierz obraz")}
    </Button>
    {picker.field}
  </div> : null;

  const first = items[0]!;
  const edit = gallery ? t("Edytuj galerię") : t("Edytuj obraz");
  return <>
    <figure className="media-figure" style={gallery ? undefined : { width: Math.min(1, first.ratio || 1) * 100 + '%' }}>
      <div className={gallery ? 'media-grid' : 'media-single'}>
        {items.map((item, i) => <button key={i} type="button" className="media-tile" draggable={false}
          aria-label={gallery ? t("Obraz {0} z {1}", i + 1, items.length) : t("Otwórz obraz")}
          title={item.caption || item.alt || undefined} onClick={() => setPreview(i)}>
          <img src={item.src} alt={item.alt ?? ''} decoding="async" loading="lazy" referrerPolicy="no-referrer" draggable={false} />
        </button>)}
      </div>
      {!gallery && first.caption && <figcaption>{first.caption}</figcaption>}
      {editable && <div className="media-tools">
        {gallery && <Button className="icon-button" title={t("Dodaj obrazy")} aria-label={t("Dodaj obrazy")}
          onClick={picker.pick} disabled={picker.busy}><Plus size={16} /></Button>}
        <Button className="icon-button" title={edit} aria-label={edit} disabled={picker.busy}
          onClick={() => setEditing(true)}><Pencil size={14} /></Button>
      </div>}
      {editable && !gallery && <ImageResize ratio={first.ratio} onChange={ratio => onChange([{ ...first, ratio }])} />}
    </figure>
    {editable && picker.field}
    {editing && editable && <ImageOptions gallery={gallery} items={items} onChange={onChange} onClose={() => setEditing(false)} />}
    {preview !== undefined && <MediaLightbox items={items} start={preview} onClose={() => setPreview(undefined)} />}
  </>;
}

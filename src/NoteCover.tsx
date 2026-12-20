import { t } from './language';
import { Crop, ImagePlus, Search } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { DatabaseDialog } from './DatabaseCells';
import { embedImage, imageDataUrl, imageFileTypes } from './embeddedImages';
import { centeredCover, registerCoverSelection, searchCovers, type Cover, type CoverPhoto, type CoverPosition } from './coverModel';
import type { Connection } from './notebooks';
import { Button, ModalTab } from './ui';
import { openWebLink, webUrl } from './webLinks';
import './cover.css';

// Optional vertical focal point for the shallow note header.
const illustrations = ([
  ['tatras', 'Światło w Tatrach'],
  ['baltic', 'Latarnia nad Bałtykiem'], ['dunes', 'Wydmy'], ['river', 'Zakole rzeki'],
  ['meadow', 'Wzgórza Toskanii'], ['capes', 'Archipelag'], ['winter', 'Zima w Karpatach'],
  ['peaks', 'Czerwone Wierchy'], ['lake', 'Morskie Oko'], ['forest', 'Dolina Roztoki'],
  ['twilight', 'Czarny Staw'], ['valley', 'Hala Gąsienicowa'], ['ponds', 'Dolina Pięciu Stawów'],
  ['village', 'Poranek w Beskidach', 55], ['moonlake', 'Jezioro w świetle księżyca'],
  ['ridge', 'Ostatnie światło na grani', 29], ['snowfall', 'Śnieg nad potokiem', 66],
] as const).map(([id, name, y = centeredCover.y]) => ({ id, name, y, src: new URL(`./assets/covers/${id}.webp`, import.meta.url).href }));

const unsplashLink = 'https://unsplash.com/?utm_source=notes&utm_medium=referral';
const clamp = (value: number) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
const errorMessage = (error: unknown) => error instanceof Error && !(error instanceof TypeError) && error.name !== 'TimeoutError'
  ? error.message : t("Brak połączenia z Unsplash.");

function openCredit(event: MouseEvent<HTMLAnchorElement>) {
  const url = webUrl(event.currentTarget.href);
  if (!url || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  void openWebLink(url).catch(console.error);
}

function Credit({ author, authorUrl }: { author: string; authorUrl: string }) {
  return <figcaption className="cover-credit">
    <a target="_blank" rel="noopener noreferrer" href={authorUrl} onClick={openCredit}>{author}</a>
    {' / '}
    <a target="_blank" rel="noopener noreferrer" href={unsplashLink} onClick={openCredit}>Unsplash</a>
  </figcaption>;
}

export function EditableCover({ cover, desktop, onOpen, onSave }: {
  cover: Cover; desktop?: boolean; onOpen: () => void; onSave: (cover: Cover) => Promise<boolean>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [position, setPosition] = useState<CoverPosition>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cropping = !!position;

  useEffect(() => {
    if (cropping) frame.current?.focus({ preventScroll: true });
  }, [cropping]);

  useEffect(() => {
    if (!expanded) return;
    const figure = frame.current?.closest('.note-cover');
    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !figure?.contains(event.target)) setExpanded(false);
    }
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside, true);
    };
  }, [expanded]);

  function finish() {
    setExpanded(false);
    setPosition(undefined);
    setFailed(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  async function save() {
    if (!position || saving) return;
    if (position.x === cover.x && position.y === cover.y) { finish(); return; }
    setSaving(true);
    setFailed(false);
    try {
      if (await onSave({ ...cover, ...position })) finish();
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  return <NoteCover cover={position ? { ...cover, ...position } : cover} frameRef={frame}
    onCrop={cropping && !saving ? setPosition : undefined}
    onCancel={cropping || expanded ? () => { if (!saving) finish(); } : undefined}>
    {!cropping && <button type="button" className="cover-open" ref={desktop ? undefined : trigger}
      aria-label={desktop ? t("Zmień okładkę") : t("Opcje okładki")} aria-expanded={desktop ? undefined : expanded}
      onClick={desktop ? onOpen : () => setExpanded(open => !open)} />}
    {(desktop || expanded || cropping) && <div className="cover-actions" data-cropping={cropping || undefined}>
      {cropping ? <>
        <Button className="db-action" disabled={saving} onClick={finish}>{t("Anuluj")}</Button>
        <Button className="db-action db-primary" disabled={saving} onClick={() => void save()}>{t("Zapisz")}</Button>
      </> : <>
        {!desktop && <Button className="db-action" aria-label={t("Zmień okładkę")} onClick={onOpen}>
          <ImagePlus size={17} aria-hidden="true" />
        </Button>}
        <Button ref={desktop ? trigger : undefined} className="db-action" aria-label={t("Zmień kadr")}
          onClick={() => { setExpanded(false); setPosition({ x: cover.x, y: cover.y }); }}>
          <Crop size={desktop ? 14 : 17} aria-hidden="true" />{desktop && <span>{t("Zmień kadr")}</span>}
        </Button>
      </>}
    </div>}
    {failed && <span className="cover-error" role="alert">{t("Nie udało się zapisać okładki. Spróbuj ponownie.")}</span>}
  </NoteCover>;
}

export function NoteCover({ cover, onCrop, frameRef, onCancel, children }: {
  cover: Cover; onCrop?: (position: CoverPosition) => void; frameRef?: Ref<HTMLDivElement>;
  onCancel?: () => void; children?: ReactNode;
}) {
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ id: number; origin: CoverPosition; pointer: CoverPosition; overflow: CoverPosition } | null>(null);
  const [unavailable, setUnavailable] = useState('');
  const credit = cover.kind === 'unsplash' ? cover : null;

  function start(event: PointerEvent<HTMLDivElement>) {
    const photo = image.current;
    if (!onCrop || !photo?.naturalWidth || !photo.naturalHeight || event.button !== 0 || drag.current) return;
    const { width, height } = event.currentTarget.getBoundingClientRect();
    const scale = Math.max(width / photo.naturalWidth, height / photo.naturalHeight);
    drag.current = {
      id: event.pointerId, origin: { x: cover.x, y: cover.y }, pointer: { x: event.clientX, y: event.clientY },
      overflow: { x: photo.naturalWidth * scale - width, y: photo.naturalHeight * scale - height },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId || !onCrop) return;
    onCrop({
      x: active.overflow.x > 1 ? clamp(active.origin.x + (active.pointer.x - event.clientX) / active.overflow.x * 100) : active.origin.x,
      y: active.overflow.y > 1 ? clamp(active.origin.y + (active.pointer.y - event.clientY) / active.overflow.y * 100) : active.origin.y,
    });
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }

  return <figure className="note-cover" style={credit?.color ? { backgroundColor: credit.color } : undefined}
    onKeyDown={event => {
      if (onCancel && event.key === 'Escape') { event.preventDefault(); onCancel(); }
    }}>
    <div ref={frameRef} className="cover-frame" data-crop={onCrop ? '' : undefined}
      tabIndex={onCrop ? 0 : undefined} aria-label={onCrop ? t("Kadruj okładkę strzałkami lub przeciągając obraz") : undefined}
      onPointerDown={start} onPointerMove={move} onLostPointerCapture={stop}
      onKeyDown={event => {
        if (!onCrop) return;
        const offsets: Record<string, CoverPosition> = {
          ArrowLeft: { x: 5, y: 0 }, ArrowRight: { x: -5, y: 0 },
          ArrowUp: { x: 0, y: 5 }, ArrowDown: { x: 0, y: -5 },
        };
        const offset = offsets[event.key];
        if (!offset) return;
        event.preventDefault();
        onCrop({ x: clamp(cover.x + offset.x), y: clamp(cover.y + offset.y) });
      }}>
      <img ref={image} src={cover.image} alt={credit?.alt ?? ''} draggable={false} referrerPolicy="no-referrer"
        hidden={unavailable === cover.image} onError={() => setUnavailable(cover.image)}
        style={{ objectPosition: `${cover.x}% ${cover.y}%` }} />
    </div>
    {children}
    {credit && <Credit author={credit.author} authorUrl={credit.authorUrl} />}
  </figure>;
}

export function CoverDialog({ current, connection, onClose, onSave }: {
  current?: Cover; connection?: Connection; onClose: () => void; onSave: (cover?: Cover) => Promise<boolean>;
}) {
  const [tab, setTab] = useState<'gallery' | 'upload' | 'unsplash'>(
    current?.kind === 'unsplash' ? 'unsplash' : current && !current.illustration ? 'upload' : 'gallery',
  );
  const [cover, setCover] = useState(current);
  const [download, setDownload] = useState<string>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; page: number; photos: CoverPhoto[]; hasMore: boolean }>();
  const [searching, setSearching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const search = useRef<AbortController | null>(null);
  const changed = cover?.image !== current?.image;

  useEffect(() => () => search.current?.abort(), []);

  function switchTab(next: typeof tab) {
    search.current?.abort();
    setError('');
    setTab(next);
  }

  async function chooseIllustration({ id, src, y }: typeof illustrations[number]) {
    if (cover?.kind === 'upload' && cover.illustration === id) return;
    setUploading(true);
    setError('');
    try {
      // Save the bundled WebP just like a local photo. Older clients, shares
      // and exports can render it without the original app build.
      const response = await fetch(src);
      if (!response.ok) throw new Error();
      const image = await imageDataUrl(new Blob([await response.arrayBuffer()], { type: 'image/webp' }));
      setCover(current?.kind === 'upload' && current.image === image ? current
        : { kind: 'upload', image, illustration: id, x: centeredCover.x, y });
      setDownload(undefined);
    } catch { setError(t("Nie udało się wczytać obrazu.")); }
    finally { setUploading(false); }
  }

  async function upload(file?: File) {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const image = await embedImage(file, 160 * 1024, [1280, 900, 600]);
      setCover({ kind: 'upload', image, ...centeredCover });
      setDownload(undefined);
    } catch (error) {
      setError(error instanceof Error ? error.message : t("Nie udało się wczytać obrazu."));
    } finally { setUploading(false); }
  }

  async function find(name: string, page: number) {
    if (!connection || !name.trim()) return;
    search.current?.abort();
    const controller = new AbortController();
    search.current = controller;
    setSearching(true);
    setError('');
    try {
      const next = await searchCovers(connection, name.trim(), page, AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]));
      if (!controller.signal.aborted) setResults({ ...next, query: name.trim(), page });
    } catch (error) {
      if (!controller.signal.aborted) setError(errorMessage(error));
    } finally {
      if (search.current === controller) setSearching(false);
    }
  }

  function choose(photo: CoverPhoto) {
    if (cover?.kind === 'unsplash' && cover.id === photo.id) return;
    const { id, image, alt, color, author, authorUrl } = photo;
    setError('');
    setCover(current?.kind === 'unsplash' && current.id === id
      ? current : { kind: 'unsplash', id, image, alt, color, author, authorUrl, ...centeredCover });
    setDownload(current?.kind === 'unsplash' && current.id === id ? undefined : photo.download);
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      if (download && connection) {
        await registerCoverSelection(connection, download);
        setDownload(undefined);
      }
      if (await onSave(cover)) onClose();
      else setError(t("Nie udało się zapisać okładki. Spróbuj ponownie."));
    } catch (error) { setError(errorMessage(error)); }
    finally { setSaving(false); }
  }

  return <DatabaseDialog label={current ? t("Zmień okładkę") : t("Dodaj okładkę")}
    className="cover-dialog" onClose={() => { if (!saving) onClose(); }}>
    <div className="db-form">
      {cover && <NoteCover cover={cover} />}
      <div className="cover-sources" role="group" aria-label={t("Źródło okładki")}>
        <ModalTab className="db-action" aria-pressed={tab === 'gallery'} disabled={saving || uploading} onClick={() => switchTab('gallery')}>{t("Ilustracje")}</ModalTab>
        <ModalTab className="db-action" aria-pressed={tab === 'upload'} disabled={saving || uploading} onClick={() => switchTab('upload')}>{t("Plik")}</ModalTab>
        {import.meta.env.MODE !== 'demo' && <ModalTab className="db-action" aria-pressed={tab === 'unsplash'} disabled={saving || uploading} onClick={() => switchTab('unsplash')}>Unsplash</ModalTab>}
      </div>
      {tab === 'gallery' ? <ul className="cover-results cover-illustrations" aria-label={t("Ilustracje")}>
        {illustrations.map(item => <li key={item.id}>
          <button type="button" aria-label={t(item.name)} title={t(item.name)} disabled={saving || uploading}
            aria-pressed={cover?.kind === 'upload' && cover.illustration === item.id}
            onClick={() => void chooseIllustration(item)}>
            <img src={item.src} alt="" draggable={false} decoding="async" style={{ objectPosition: `50% ${item.y}%` }} />
          </button>
        </li>)}
      </ul> : tab === 'upload' ? <>
        <input ref={fileInput} type="file" accept={imageFileTypes} hidden onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          void upload(file);
        }} />
        <Button className="db-action cover-upload" disabled={uploading || saving} onClick={() => fileInput.current?.click()}>
          <ImagePlus size={17} aria-hidden="true" /> {uploading ? t("Wczytywanie…") : t("Wybierz zdjęcie")}
        </Button>
      </> : !connection ? <p className="cover-status">{t("Połącz notes z serwerem, aby korzystać z Unsplash.")}</p> : <>
        <form className="cover-search" onSubmit={event => { event.preventDefault(); void find(query, 1); }}>
          <input type="search" aria-label={t("Szukaj w Unsplash")} placeholder={t("Szukaj zdjęć")} value={query} maxLength={100}
            required disabled={saving} onChange={event => setQuery(event.target.value)} />
          <Button type="submit" className="db-square" aria-label={t("Szukaj")} disabled={saving || searching}><Search size={17} aria-hidden="true" /></Button>
        </form>
        {searching && <p className="cover-status" role="status">{t("Wyszukiwanie…")}</p>}
        {results && <>
          {results.photos.length ? <ul className="cover-results" aria-label={t("Zdjęcia z Unsplash")}>
            {results.photos.map(photo => <li key={photo.id}><figure>
              <button type="button" aria-label={photo.alt ? t("Wybierz zdjęcie: {0}", photo.alt) : t("Wybierz zdjęcie autorstwa {0}", photo.author)}
                aria-pressed={cover?.kind === 'unsplash' && cover.id === photo.id} disabled={saving} onClick={() => choose(photo)}>
                <img alt="" src={photo.thumb} loading="lazy" referrerPolicy="no-referrer" draggable={false} />
              </button>
              <Credit author={photo.author} authorUrl={photo.authorUrl} />
            </figure></li>)}
          </ul> : <p className="cover-status" role="status">{t("Brak wyników.")}</p>}
          {(results.page > 1 || results.hasMore) && <div className="cover-pages">
            <Button className="db-action" disabled={saving || searching || results.page === 1}
              onClick={() => void find(results.query, results.page - 1)}>{t("Wstecz")}</Button>
            <Button className="db-action" disabled={saving || searching || !results.hasMore}
              onClick={() => void find(results.query, results.page + 1)}>{t("Dalej")}</Button>
          </div>}
        </>}
      </>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <footer className="db-dialog-actions">
        {cover && <Button className="db-action db-danger" disabled={saving || uploading} onClick={() => {
          setCover(undefined);
          setDownload(undefined);
        }}>{t("Usuń okładkę")}</Button>}
        <Button className="db-action" disabled={saving} onClick={onClose}>{t("Anuluj")}</Button>
        <Button className="db-action db-primary" disabled={saving || uploading || !changed} onClick={() => void save()}>{t("Zapisz")}</Button>
      </footer>
    </div>
  </DatabaseDialog>;
}

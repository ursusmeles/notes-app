import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ImageItem } from './embeddedImages';
import { t } from './language';
import { Button, dismissModal, useModal } from './ui';

type StripProps = { items: ImageItem[]; index: number; onSelect: (index: number) => void };

export function ImageStrip({ items, index, onSelect }: StripProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = ref.current;
    const active = strip?.children[index] as HTMLElement | undefined;
    if (!strip || !active) return;
    const left = active.offsetLeft - (strip.clientWidth - active.clientWidth) / 2;
    strip.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [index]);
  return <div className="media-strip" ref={ref}>
    {items.map((item, i) => <button key={i} type="button" aria-current={index === i ? 'true' : undefined}
      aria-label={t("Obraz {0} z {1}", i + 1, items.length)} onClick={() => onSelect(i)}>
      <img src={item.src} alt="" draggable={false} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    </button>)}
  </div>;
}

type Point = { x: number; y: number };
const identity = { scale: 1, x: 0, y: 0 };
const clamp = (n: number, max: number) => Math.min(max, Math.max(-max, n));

export function MediaLightbox({ items, start, onClose }: {
  items: ImageItem[]; start: number; onClose: () => void;
}) {
  const dialog = useModal(true);
  const close = () => dismissModal(dialog.current, onClose);
  const [index, setIndex] = useState(start);
  const active = Math.min(index, items.length - 1);
  const [zoomed, setZoomed] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const transform = useRef(identity);
  const gesture = useRef({ ...identity, origin: { x: 0, y: 0 }, distance: 0, swipe: 0, canSwipe: false });
  const item = items[active]!;
  const multiple = items.length > 1;

  // Keep the frame-by-frame path out of React. Only slide and toolbar changes
  // rerender the gallery, even during two-finger pinch and pan.
  function paint(value: typeof identity, swipe = 0) {
    transform.current = value;
    if (image.current) image.current.style.transform =
      `translate3d(${value.x + swipe}px,${value.y}px,0) scale(${value.scale})`;
  }

  function zoom(scale: number) {
    paint({ ...identity, scale });
    setZoomed(scale > 1);
  }

  function select(index: number) {
    pointers.current.clear();
    zoom(1);
    setIndex((index + items.length) % items.length);
  }

  function point() {
    const [a, b] = Array.from(pointers.current.values());
    if (!a || !b) return { x: a?.x ?? 0, y: a?.y ?? 0, distance: 0 };
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  function begin(canSwipe: boolean) {
    const origin = point();
    gesture.current = { ...transform.current, origin, distance: origin.distance, swipe: 0,
      canSwipe: canSwipe && pointers.current.size === 1 && transform.current.scale === 1 };
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.tracking = '';
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    begin(multiple);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pos = point();
    const start = gesture.current;
    const dx = pos.x - start.origin.x;
    const dy = pos.y - start.origin.y;
    if (start.canSwipe) {
      start.swipe = Math.abs(dx) > Math.abs(dy) ? dx : 0;
      paint(identity, start.swipe * .4);
      return;
    }
    const scale = start.distance ? Math.min(5, Math.max(1, start.scale * pos.distance / start.distance)) : start.scale;
    const { clientWidth, clientHeight } = event.currentTarget;
    const x = clamp(start.x + dx, (scale - 1) * clientWidth / 2);
    const y = clamp(start.y + dy, (scale - 1) * clientHeight / 2);
    paint({ scale, x, y });
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    if (pointers.current.size) return begin(false);
    delete event.currentTarget.dataset.tracking;
    const { swipe } = gesture.current;
    if (event.type === 'pointerup' && Math.abs(swipe) > 42) return select(active - Math.sign(swipe));
    paint(transform.current);
    setZoomed(transform.current.scale > 1);
  }

  const toggleZoom = () => zoom(zoomed ? 1 : 2);
  return createPortal(<dialog ref={dialog} className="db-dialog media-lightbox" aria-label={t("Galeria")}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (!multiple || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      select(active + (event.key === 'ArrowLeft' ? -1 : 1));
    }}>
    <div className="media-lightbox-bar">
      <span aria-live="polite">{active + 1} / {items.length}</span>
      <Button className="icon-button" aria-label={zoomed ? t("Pomniejsz obraz") : t("Powiększ obraz")} onClick={toggleZoom}>
        {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
      </Button>
      <Button className="icon-button" aria-label={t("Zamknij")} onClick={close}><X size={20} /></Button>
    </div>
    <div className="media-stage" onPointerDown={down} onPointerMove={move} onPointerUp={end}
      onPointerCancel={end} onLostPointerCapture={end} onDoubleClick={toggleZoom}>
      <img key={active} ref={image} src={item.src} alt={item.alt ?? ''} draggable={false} referrerPolicy="no-referrer" />
    </div>
    {multiple && <>
      <Button className="icon-button media-previous" aria-label={t("Poprzedni obraz")} onClick={() => select(active - 1)}>
        <ChevronLeft size={23} />
      </Button>
      <Button className="icon-button media-next" aria-label={t("Następny obraz")} onClick={() => select(active + 1)}>
        <ChevronRight size={23} />
      </Button>
    </>}
    {item.caption && <div className="media-caption">{item.caption}</div>}
    {multiple && <ImageStrip items={items} index={active} onSelect={select} />}
  </dialog>, document.body);
}

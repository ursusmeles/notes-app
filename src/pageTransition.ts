import { useLayoutEffect, useRef } from 'react';

// Only the glyph moves. Live text and its hit targets stay at their final coordinates.
export function usePageTransition(id: string | undefined, partial?: boolean) {
  const origin = useRef<{ id: string; rect: DOMRect; time: number } | null>(null);
  const playing = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    const source = origin.current;
    if (!source || id !== source.id || partial) return;
    origin.current = null;
    // Measure against the real, laid-out page, not the temporary title.
    const frame = requestAnimationFrame(() => {
      const glyph = document.querySelector<HTMLElement>('.page-icon-button :is(svg,.page-emoji)');
      if (!glyph || performance.now() - source.time > 600) return;
      const rect = glyph.getBoundingClientRect();
      if (!rect.width || rect.top < 0 || rect.top > innerHeight) return;
      const x = source.rect.left - rect.left + (source.rect.width - rect.width) / 2;
      const y = source.rect.top - rect.top + (source.rect.height - rect.height) / 2;
      const ghost = glyph.cloneNode(true) as HTMLElement;
      Object.assign(ghost.style, { position:'fixed', top:rect.top+'px', left:rect.left+'px',
        color:getComputedStyle(glyph).color, fontSize:getComputedStyle(glyph).fontSize, pointerEvents:'none', zIndex:'5' });
      document.body.append(ghost);
      const flight = ghost.animate([
        { transform: `translate(${x}px,${y}px) scale(${source.rect.width/rect.width})` },
        { transform: 'none', opacity: 1, offset: .8 }, { opacity: 0 },
      ], { duration: 205, easing: 'cubic-bezier(.22,.72,.2,1)' });
      playing.current = flight;
      glyph.animate([{opacity:0},{opacity:1}], {delay:88, duration:65, fill:'backwards'});
      void flight.finished.catch(() => {}).then(() => ghost.remove());
    });
    return () => cancelAnimationFrame(frame);
  }, [id, partial]);
  useLayoutEffect(() => () => playing.current?.cancel(), [id]);
  return (element: Element, id: string) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = element.querySelector('svg,.page-emoji')?.getBoundingClientRect();
    if (rect?.width && rect.top >= 0 && rect.bottom <= innerHeight)
      origin.current = { id, rect, time: performance.now() };
  };
}

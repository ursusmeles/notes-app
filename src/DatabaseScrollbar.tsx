import { useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react';
import { t } from './language';

export function HorizontalPane({ scrollbar = true, ...props }: ComponentProps<'div'> & { scrollbar?: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  return <div className="db-horizontal">
    <div {...props} ref={viewport}/>
    {scrollbar && <DatabaseScrollbar viewport={viewport}/>}
  </div>;
}

// The pane owns scrolling. Reflecting its offset in a range control never fires
// an input event, so a delayed scrollbar update cannot interrupt a fling.
export function DatabaseScrollbar({ viewport, label }: {
  viewport: RefObject<HTMLElement | null>; label?: string;
}) {
  const bar = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const pane = viewport.current!;
    const control = bar.current!;
    function sync() {
      const left = Math.round(pane.scrollLeft);
      if (left !== control.valueAsNumber) control.valueAsNumber = left;
    }
    function measure() {
      const width = pane.clientWidth;
      const total = pane.scrollWidth;
      control.hidden = !width || total <= width;
      if (control.hidden) return;
      control.max = String(total - width);
      control.style.setProperty('--thumb-width', Math.round(width * width / total) + 'px');
      sync();
    }
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    if (pane.firstElementChild) observer.observe(pane.firstElementChild);
    measure();
    pane.addEventListener('scroll', sync, { passive: true });
    return () => {
      observer.disconnect();
      pane.removeEventListener('scroll', sync);
    };
  }, [viewport]);

  return <input ref={bar} className="db-scrollbar" type="range" min={0} defaultValue={0} hidden
    aria-label={label ?? t('Przewijanie w poziomie')}
    onInput={event => { viewport.current!.scrollLeft = event.currentTarget.valueAsNumber; }}
    onKeyDown={event => {
      const pane = viewport.current!;
      const step = { ArrowLeft: -40, ArrowRight: 40, PageDown: pane.clientWidth, PageUp: -pane.clientWidth }[event.key];
      if (step) {
        event.preventDefault();
        pane.scrollLeft += step;
      }
    }}/>;
}

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from './language';

export function KanbanScroll({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const scrollbar = useRef<HTMLDivElement>(null);
  const [overflowWidth, setOverflowWidth] = useState(0);

  useLayoutEffect(() => {
    const scroll = viewport.current!;
    const content = board.current!;
    const measure = () => setOverflowWidth(scroll.scrollWidth > scroll.clientWidth ? scroll.scrollWidth : 0);
    const resize = new ResizeObserver(measure);
    resize.observe(scroll);
    resize.observe(content);
    measure();
    return () => resize.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (scrollbar.current && viewport.current) scrollbar.current.scrollLeft = viewport.current.scrollLeft;
  }, [overflowWidth]);

  return <div className="db-board-frame">
    <div className="db-board-viewport" ref={viewport} tabIndex={0} role="region" aria-label={t("Tablica Kanban")}
      onScroll={event => {
        if (scrollbar.current) scrollbar.current.scrollLeft = event.currentTarget.scrollLeft;
      }}>
      <div className="db-board" ref={board}>{children}</div>
    </div>
    {overflowWidth > 0 && <div className="db-board-scrollbar" ref={scrollbar} tabIndex={0} role="region"
      aria-label={t("Przewijanie tablicy w poziomie")} onScroll={event => {
        if (viewport.current) viewport.current.scrollLeft = event.currentTarget.scrollLeft;
      }}>
      <div style={{ inlineSize: overflowWidth }} />
    </div>}
  </div>;
}

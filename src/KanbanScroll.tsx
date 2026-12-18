import { useRef, type ReactNode } from 'react';
import { DatabaseScrollbar } from './DatabaseScrollbar';
import { t } from './language';

export function KanbanScroll({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  return <div className="db-board-frame">
    <div className="db-board-viewport" ref={viewport} tabIndex={0} role="region" aria-label={t("Tablica Kanban")}>
      <div className="db-board">{children}</div>
    </div>
    <DatabaseScrollbar viewport={viewport} label={t('Przewijanie tablicy w poziomie')}/>
  </div>;
}

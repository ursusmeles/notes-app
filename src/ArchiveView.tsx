import { t } from './language';
import { Archive, Files } from 'lucide-react';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { OpenNoteMenu } from './NoteContextMenu';
import { noteListTree, visibleNoteRows } from './noteListModel';
import { NoteListRow, type RowSide } from './NoteRow';
import type { Note } from './noteModel';
import type { LibrarySection } from './tabSession';
import { Button, SidebarButton } from './ui';

export function ArchiveView({ notes, busy, error, sidebarExpanded, onOpen, onOpenNotes, onRestore, onDelete, onMenu, templates, tabs,
  section, onSection }: {
  notes: Note[];
  busy: boolean;
  error: string;
  sidebarExpanded?: boolean;
  onOpen: (note: Note) => void;
  onOpenNotes: () => void;
  onRestore: (note: Note) => void;
  onDelete: (note: Note) => void;
  onMenu?: OpenNoteMenu;
  templates: ReactNode;
  tabs?: ReactNode;
  section: LibrarySection;
  onSection: (section: LibrarySection) => void;
}) {
  const [revealed, setRevealed] = useState<{ id: string; side: RowSide } | null>(null);
  const [expanded, setExpanded] = useState(() => new Set<string>());
  const showTemplates = section === 'templates';
  const { ordered, databases, parents } = useMemo(() => noteListTree(notes), [notes]);
  const rows = useMemo(() => visibleNoteRows(ordered, id => expanded.has(id)), [ordered, expanded]);

  function toggleBranch(id: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setRevealed(null);
  }

  return (
    <main className="screen library-screen">
      {tabs}
      <header className="editor-nav">
        <div className="editor-nav-inner">
          <nav className="editor-location" aria-label={t("Ścieżka notatki")}>
            <SidebarButton expanded={sidebarExpanded} onClick={() => { setRevealed(null); onOpenNotes(); }} />
            <div className="note-breadcrumbs">
              <ol><li>
                <span className="crumb-separator" aria-hidden="true">/</span>
                <span className="note-location-current" aria-current="page">{t("Archiwum i szablony")}</span>
              </li></ol>
            </div>
          </nav>
        </div>
      </header>
      <section className="paper" aria-labelledby="archive-title">
        <h1 className="archive-heading" id="archive-title">
          <Button className="library-view-tab" aria-pressed={!showTemplates} onClick={() => onSection('archive')}>
            <Archive size={24} aria-hidden="true" /> {t("Archiwum")}
          </Button>
          <Button className="library-view-tab" aria-pressed={showTemplates} onClick={() => onSection('templates')}>
            <Files size={24} aria-hidden="true" /> {t("Szablony")}
          </Button>
        </h1>
        {error ? <p className="archive-error" role="alert">{error}</p> : null}
        {showTemplates ? templates : <ul className="note-list archived-list" aria-label={t("Zarchiwizowane notatki")}>
          {rows.map(({ note, depth }) => {
            const database = databases.has(note.id);
            return <li key={note.id} style={{ '--depth': depth } as CSSProperties}>
              <NoteListRow note={note} side={revealed?.id === note.id ? revealed.side : null} mode="restore" onMenu={onMenu}
                database={database} branch={parents.has(note.id) && !database ? { expanded: expanded.has(note.id), toggle: () => toggleBranch(note.id) } : undefined}
                disabled={busy} onOpen={() => onOpen(note)} onReveal={(side) => setRevealed(side ? { id: note.id, side } : null)}
                onPrimaryAction={() => { setRevealed(null); onRestore(note); }}
                onDelete={() => { setRevealed(null); onDelete(note); }} />
            </li>;
          })}
        </ul>}
      </section>
    </main>
  );
}

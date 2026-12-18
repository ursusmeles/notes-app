import { isQuickEntry } from './QuickEntry';
import type { Root, RootContent } from 'mdast';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { readCover, type Cover } from './coverModel';
import { CellValue } from './DatabaseCells';
import { readCell, type Property, type Row } from './databaseModel';
import { useEntryMarker } from './EntryActions';
import { t } from './language';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { listNotes } from './notes';
import { Button } from './ui';
import { openWebLink, webUrl } from './webLinks';

const parser = unified().use(remarkParse).freeze();
const imageData = /data:image\/(?:jpeg|png|gif|webp|avif);base64,[a-z0-9+_/=-]+/gi;

function firstImage(markdown: string) {
  if (!markdown.includes('![')) return;
  // Skip large image payloads in the Markdown parser. Parsing also keeps
  // examples inside code fences and escaped image syntax out of previews.
  const images: string[] = [];
  const source = markdown.replace(imageData, data => 'preview:' + (images.push(data) - 1));
  function find(node: Root | RootContent): string | undefined {
    if (node.type === 'image') {
      if (node.url.startsWith('preview:')) return images[Number(node.url.slice(8))];
      return webUrl(node.url)?.href;
    }
    if ('children' in node) {
      for (const child of node.children) {
        const image = find(child);
        if (image) return image;
      }
    }
  }
  return find(parser.parse(source));
}

type Preview = { cover?: Cover; image?: string; version: number };
function preview(note: Note): Preview {
  const cover = readCover(note.coverData);
  return { version: note.updatedAt, cover, image: cover?.kind === 'upload' ? undefined : firstImage(note.markdown) };
}

// Headers initially contain neither Markdown nor cover data. Load only cards
// near the viewport and discard offscreen photo bytes when scrolling.
function usePreviews(notebookId: string, rows: Row[]) {
  const grid = useRef<HTMLDivElement>(null);
  const [pictures, setPictures] = useState(new Map<string, Preview>());
  useEffect(() => {
    if (!grid.current) return;
    let active = true;
    const notes = new Map(rows.map(row => [row.note.id, row.note]));
    const visible = new Set<string>();
    const observer = new IntersectionObserver(changes => {
      const pending: Note[] = [];
      for (const entry of changes) {
        const id = (entry.target as HTMLElement).dataset.dbEntry!;
        const note = notes.get(id);
        if (!entry.isIntersecting) visible.delete(id);
        else if (note) {
          visible.add(id);
          pending.push(note);
        }
      }
      setPictures(before => new Map([...before].filter(([id]) => visible.has(id))));
      async function load() {
        for (let i = 0; active && i < pending.length; i += 6) {
          const batch = pending.slice(i, i + 6).filter(n => visible.has(n.id));
          const ids = batch.filter(n => n.partial).map(n => n.id);
          const full = ids.length ? await listNotes(notebookId, ids) : [];
          if (!active) return;
          const ready = [...full, ...batch.filter(n => !n.partial)]
            .filter(n => visible.has(n.id))
            .map(n => [n.id, preview(n)] as const);
          setPictures(before => new Map([...before, ...ready]));
        }
      }
      void load().catch(console.error);
    }, { rootMargin: '360px' });
    for (const child of grid.current.children) observer.observe(child);
    return () => { active = false; observer.disconnect(); };
  }, [rows, notebookId]);
  return { pictures, grid };
}

function GalleryImage({ note, preview, icon }: { note: Note; preview?: Preview; icon: boolean }) {
  const [failed, setFailed] = useState<string[]>([]);
  const cover = preview?.cover;
  const source = [cover?.image, preview?.image].find(url => url && !failed.includes(url));
  const credit = cover?.kind === 'unsplash' && source === cover.image ? cover : null;
  return <div className="db-gallery-media" style={credit?.color ? { backgroundColor: credit.color } : undefined}>
    {source
      ? <img src={source} alt={credit?.alt ?? ''} draggable={false} referrerPolicy="no-referrer"
          decoding="async" loading="lazy" onError={() => setFailed(before => [...before,source])}
          style={{ objectPosition: cover && source === cover.image ? cover.x + '% ' + cover.y + '%' : undefined }}/>
      : icon ? <NoteIcon value={noteIcon(note)} size={28}/> : <span aria-hidden="true">{Array.from(noteTitle(note))[0]}</span>}
    {credit && <a className="cover-credit" href={credit.authorUrl} rel="noreferrer" target="_blank" onClick={event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      const link = webUrl(credit.authorUrl);
      if (link) { event.preventDefault(); void openWebLink(link).catch(console.error); }
    }}>{credit.author} / Unsplash</a>}
  </div>;
}

// A newly visible photo should not re-render unrelated card properties.
const GalleryCard = memo(function GalleryCard({ row, picture, icon, details, onOpen }: {
  row: Row; picture?: Preview; icon: boolean; details: Property[]; onOpen: (id: string) => void;
}) {
  const marker = useEntryMarker();
  if (isQuickEntry(row)) return <article className="db-gallery-card">
    <div className="db-gallery-media"><NoteIcon value={noteIcon(row.note)} size={28}/></div>
    {row.quickTitle}
  </article>;
  const { note } = row;
  const preview = picture?.version === note.updatedAt ? picture : undefined;
  const values = details.flatMap(property => {
    const value = readCell(row, property);
    return value == null || value === '' || Array.isArray(value) && !value.length ? [] : [{ property, value }];
  });
  return <article className="db-gallery-card" {...marker(note.id)}
    onClick={event => { if (!(event.target as Element).closest('a,button')) onOpen(note.id); }}>
    <GalleryImage key={note.updatedAt} note={note} preview={preview} icon={icon}/>
    <Button className="db-gallery-title" data-note-open-id={note.id} aria-label={t('Otwórz: {0}', noteTitle(note))}
      onClick={() => onOpen(note.id)}>
      {icon && (preview?.image || preview?.cover) && <NoteIcon value={noteIcon(note)} size={16}/>}
      <span>{noteTitle(note)}</span>
    </Button>
    {values.length > 0 && <div className="db-card-details">
      {values.map(({property, value}) => <span className="db-card-property" key={property.id} title={property.name}>
        <CellValue property={property} value={value} compact/>
      </span>)}
    </div>}
  </article>;
});

export function DatabaseGallery({ notebookId, fields, rows, filtered, onOpen }: {
  notebookId: string; fields: Property[]; rows: Row[]; filtered: boolean; onOpen: (id: string) => void;
}) {
  const { grid, pictures } = usePreviews(notebookId, rows);
  const icon = fields.some(field => field.type === 'icon');
  const details = useMemo(() => fields.filter(field => field.type !== 'icon' && field.type !== 'title'), [fields]);
  if (!rows.length && filtered) return <p className="db-list-empty">{t('Brak wpisów pasujących do filtrów.')}</p>;
  return <div ref={grid} className="db-gallery" role="group" aria-label={t('Galeria')}>
    {rows.map(row => <GalleryCard key={row.note.id} row={row} picture={pictures.get(row.note.id)}
      icon={icon} details={details} onOpen={onOpen}/>)}
  </div>;
}

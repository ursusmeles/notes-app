import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { EditorView } from '@milkdown/kit/prose/view';
import { Clipboard } from '@capacitor/clipboard';
import { ChevronRight, Link2 } from 'lucide-react';
import { DatabaseDialog } from './DatabaseCells';
import { Button } from './ui';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { headingAnchor, headingTarget, hrefFor } from './noteReferences';
import { jump, writingStats, type Section } from './noteNavigation';
import type { Entry } from './searchCache';
import { t } from './language';

type Dismiss = { close: () => void };
export function StatsDialog({view,close}: Dismiss & {view: EditorView}) {
  const stats = writingStats(view.state.doc);
  return <DatabaseDialog label={t("Statystyki")} onClose={close} className="writing-stats">
    <dl>{[[t("Słowa"),stats.words], [t("Znaki"),stats.characters], [t("Znaki bez spacji"),stats.tight],
      [t("Akapity"),stats.paragraphs], ...(stats.tasks ? [[t("Zrobione"), stats.checked + ' / ' + stats.tasks]] : []),
      [t("Czas czytania"),stats.minutes + ' min']].map(([label, count]) =>
        <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
  </DatabaseDialog>;
}

export function NoteOutline({view, headings, noteId, modal, close, report}: Dismiss & {
  view: EditorView; headings: Section[]; noteId:string; modal:boolean; report:(s:string)=>void;
}) {
  const [active, setActive] = useState(-1);
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!headings.length) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (view.isDestroyed) return;
      const line = window.innerHeight * .35;
      let current = 0;
      for (const [i,h] of headings.entries()) {
        const node = view.nodeDOM(h.at);
        if (!(node instanceof HTMLElement) || !node.getClientRects().length) continue;
        if (node.getBoundingClientRect().top > line) break;
        current = i;
      }
      setActive(current);
    };
    const update = () => { if (!frame) frame = requestAnimationFrame(measure); };
    update();
    window.addEventListener('scroll', update, true);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', update, true); };
  },[headings,view]);
  // Positions shift on every edit above a heading. Keep these stateless
  // slots mounted so typing doesn't replace the entire rail and its SVGs.
  const list = <div className="sections-list">{headings.map((h,i) =>
    <div key={i} className="section-item" data-active={active === i || undefined}>
      <Button onClick={() => { close(); rail.current?.querySelector<HTMLElement>(':focus')?.blur(); jump(view,h.at); }}
        style={{paddingInlineStart: Math.max(0,h.level-1)*12}} title={h.title}>{h.title}</Button>
      <Button aria-label={t("Kopiuj link do nagłówka")} title={t("Kopiuj link do nagłówka")}
        onClick={() => void Clipboard.write({string:hrefFor(noteId,headingAnchor(h,i))})
          .then(() => report(t("Skopiowano link.")), () => report(t("Nie udało się skopiować linku.")))}>
        <Link2 size={14}/></Button>
    </div>)}</div>;
  if (modal) return <DatabaseDialog label={t("Spis treści")} onClose={close} className="outline-dialog">{list}</DatabaseDialog>;
  if (headings.length < 2) return null;
  return <nav className="section-rail" aria-label={t("Spis treści")} ref={rail}>
    <div className="section-ticks" aria-hidden="true">{headings.slice(0,32).map((h,i) =>
      <i key={i} data-active={active===i || undefined} style={{width:Math.max(6,23-h.level*5)}} />)}</div>
    {list}
  </nav>;
}

export function Backlinks({links, open}: {links: {note:Note;excerpt:string}[];open:(id:string)=>void}) {
  if (!links.length) return null;
  return <details className="backlinks">
    <summary><ChevronRight size={14}/>{t("Odnośniki zwrotne")} · {links.length}</summary>
    {links.map(({note,excerpt}) => <Button key={note.id} onClick={() => open(note.id)}>
      <NoteIcon value={noteIcon(note)} size={15}/><span>{noteTitle(note)}</span><small>{excerpt}</small>
    </Button>)}
  </details>;
}
export function ReferenceLabel({note,element,entry,children}: {
  note?:Note; element:HTMLElement; entry?:Entry; children:ReactNode;
}) {
  useLayoutEffect(() => {
    const link = element.parentElement;
    const label = link?.querySelector('.note-page-link-label');
    if (!link || !label) return;
    const anchor = link.dataset.anchor;
    const heading = anchor && entry?.headings ? headingTarget(entry.headings,anchor) : undefined;
    link.toggleAttribute('data-missing', !note || !!(anchor && entry?.headings && !heading));
    link.title = note ? noteTitle(note) : t("Brak notatki");
    if (note && link.dataset.auto === 'true' && (!anchor || heading))
      label.textContent = noteTitle(note) + (heading ? ' › ' + heading.title : '');
  },[note,entry,element]);
  return children;
}

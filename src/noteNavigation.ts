import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { headingTarget, type NoteMatch } from './noteReferences';
import { searchQuery } from './searchText';
import type { Heading } from './searchCache';

export type Section = Heading & { at:number };
export function structure(doc?: ProseNode) {
  const headings: Section[] = [];
  let total = 0, closed = 0;
  doc?.descendants((node, at) => {
    if (node.type.name === 'toggle_section') {
      total++;
      if (node.attrs.collapsed) closed++;
    }
    if (!node.isTextblock) return;
    if (node.type.name === 'heading' && node.textContent.trim()) {
      headings.push({ at, title: node.textContent.trim(), level: Number(node.attrs.level) });
    }
    return false;
  });
  return { headings, total, closed };
}
export function foldSections(view: EditorView, collapsed: boolean) {
  const { tr, doc } = view.state;
  doc.descendants((node, at) => {
    if (node.type.name === 'toggle_section' && node.attrs.collapsed !== collapsed)
      tr.setNodeAttribute(at, 'collapsed', collapsed);
  });
  if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false));
}

export function jump(view: EditorView, at: number) {
  if (view.isDestroyed) return;
  view.dom.dispatchEvent(new CustomEvent('notes-reveal-section', {detail:at}));
  const { doc, tr } = view.state;
  const pos = doc.resolve(at);
  for (let depth = 1; depth <= pos.depth; depth++) {
    const node = pos.node(depth);
    if (node.type.name === 'toggle_section' && node.attrs.collapsed) tr.setNodeAttribute(pos.before(depth),'collapsed',false);
  }
  if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false));
  const el = view.nodeDOM(at);
  if (!(el instanceof HTMLElement)) return;
  const reveal = () => {
    if (!el.isConnected) return;
    el.scrollIntoView({block:'center'});
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      el.animate([{ background: 'var(--accent-surface)' }, { background: 'transparent' }], {duration:1050});
  };
  if (tr.docChanged) setTimeout(reveal, 170);
  else requestAnimationFrame(reveal);
}
export function goToMatch(view: EditorView, match: NoteMatch) {
  const doc = view.state.doc;
  let task = 0;
  let found = match.anchor ? headingTarget(structure(doc).headings, match.anchor)?.at : undefined;
  if (found === undefined) doc.descendants((node, at) => {
    if (found !== undefined) return false;
    if (typeof node.attrs.checked === 'boolean' && task++ === match.task ||
        match.link && node.type.name === 'note_page_link' && node.attrs.id === match.link ||
        match.query && node.isTextblock && searchQuery(node.textContent).includes(match.query)) found = at;
  });
  if (found !== undefined) jump(view, found);
  return found !== undefined;
}

export function writingStats(doc: ProseNode) {
  const lines: string[] = [];
  let tasks = 0, checked = 0;
  doc.descendants(node => {
    if (typeof node.attrs.checked === 'boolean') { tasks++; if (node.attrs.checked) checked++; }
    if (node.type.name === 'child_note_layout') return false;
    if (node.isTextblock) {
      if (node.textContent.trim()) lines.push(node.textContent.trim());
      return false;
    }
  });
  const text = lines.join(' ').normalize();
  const words = text.match(/[\p{L}\p{M}\p{N}]+(?:[-’'][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0;
  return {words, characters: Array.from(text).length, tight: Array.from(text.replace(/\s/gu,'')).length,
    paragraphs: lines.length, minutes: Math.ceil(words/220), tasks, checked};
}

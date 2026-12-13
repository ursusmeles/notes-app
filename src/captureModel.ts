import { t } from './language';
import { bareWebUrl, richLinkMarkdown } from './linkModel';
import type { Note } from './noteModel';

export type SharedCapture = { id: string; text: string; subject?: string; notebookId?: string };

export const inboxId = 'capture-inbox';

function firstPosition(notes: Note[], parentId: string | null) {
  return notes.reduce((first, note) => note.parentId === parentId ? Math.min(first, note.position) : first, 0) - 1;
}

function sharedTitle(capture: SharedCapture, text: string) {
  const title = Array.from((capture.subject?.trim() || text.split('\n', 1)[0] || '').replace(/\s+/gu, ' '));
  return title.length > 80 ? title.slice(0, 79).join('') + '…' : title.join('');
}

function plainMarkdown(text: string) {
  return text.split(/\n(?:[ \t]*\n)+/).map(paragraph => paragraph.split('\n').map(line =>
    line.trim().replace(/[\\`*_{}[\]<>#+!~|:&()=.-]/g, '\\$&')).join('  \n')).join('\n\n') + '\n';
}

export function planCapture(notes: Note[], capture: SharedCapture, updatedAt = Date.now(),
  positions?: { root: number; child: number }) {
  const text = capture.text.replace(/\r\n?/g, '\n').trim();
  if (!text) throw new Error('Empty quick capture');
  const defaults = { markdown: '', icon: null, archivedAt: null, font: 'sans', updatedAt } as const;
  const activeRoots = notes.filter(note => note.parentId === null && note.archivedAt === null);
  const existing = activeRoots.find(note => note.id === inboxId)
    ?? activeRoots.find(note => note.title.trim() === 'Zapisane' || (note.icon === 'icon:bookmark' && note.title.trim() === 'Saved'));
  const inbox = existing ?? {
    ...defaults, id: notes.some(note => note.id === inboxId) ? crypto.randomUUID() : inboxId, parentId: null,
    title: t("Zapisane"), icon: 'icon:bookmark', position: positions?.root ?? firstPosition(notes, null),
  };
  const url = bareWebUrl(text);
  if (url) {
    const markdown = richLinkMarkdown(url) + '\n' + (inbox.markdown.trim() ? '\n' + inbox.markdown : '');
    const note = { ...inbox, markdown, updatedAt: Math.max(updatedAt, inbox.updatedAt + 1) };
    return existing ? { created: [], updated: note } : { created: [note] };
  }
  const created: Note = {
    ...defaults, id: capture.id, parentId: inbox.id, position: positions?.child ?? firstPosition(notes, inbox.id),
    title: sharedTitle(capture, text), markdown: plainMarkdown(text),
  };
  return { created: existing ? [created] : [inbox, created] };
}

import { searchQuery } from './searchText';
import type { Entry } from './searchCache';

export type Header = { id: string; title: string; updatedAt: number };
export type Hit = { id: string; title: string; excerpt: string; repeated: boolean };
export type Page = { hits: Hit[]; total: number };

export function excerpt(body: string, match = -1, length = 0) {
  let start = match < 0 ? 0 : Math.max(0, match - 34);
  let end = match < 0 ? 120 : Math.min(body.length, match + length + 82);
  // Keep the entire match while trimming incomplete words at the edges when possible.
  if (start > 0) {
    const nextSpace = body.indexOf(' ', start);
    if (nextSpace >= 0 && nextSpace < match) start = nextSpace + 1;
    else if (/[\uDC00-\uDFFF]/u.test(body[start] ?? '')) start--;
  }
  if (end < body.length) {
    const lastSpace = body.lastIndexOf(' ', end);
    if (lastSpace > Math.max(match + length, end - 20)) end = lastSpace;
    else if (/[\uDC00-\uDFFF]/u.test(body[end] ?? '')) end++;
  }
  return (start > 0 ? '…' : '') + body.slice(start, end).trim() + (end < body.length ? '…' : '');
}

export function rankNotes(notes: Header[], query: string, index: Map<string, Entry>, limit: number): Page {
  const counts = new Map<string, number>();
  const matches = notes.flatMap(note => {
    const title = searchQuery(note.title).indexOf(query);
    const body = index.get(note.id);
    const offset = body?.updatedAt === note.updatedAt ? body.folded.indexOf(query) : -1;
    if (title < 0 && offset < 0) return [];
    counts.set(note.title, (counts.get(note.title) ?? 0) + 1);
    return [{ note, offset, rank: title === 0 ? 0 : title > 0 ? 1 : 2 }];
  }).sort((a,b) => a.rank - b.rank || b.note.updatedAt - a.note.updatedAt);
  return {
    total: matches.length,
    hits: matches.slice(0, limit).map(({ note, offset }) => {
      const body = index.get(note.id);
      return { id: note.id, title: note.title, repeated: counts.get(note.title)! > 1,
        excerpt: excerpt(body?.updatedAt === note.updatedAt ? body.display : '', offset, query.length) };
    }),
  };
}

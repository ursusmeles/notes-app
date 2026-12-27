import { searchQuery } from './searchText';
import type { Entry } from './searchCache';

export type Header = { id: string; title: string; updatedAt: number };
type PreparedHeader = Header & { folded: string };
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

// Prepare once per library change. All three match categories use this
// ordering, including when a query changes or another page is requested.
export function prepareHeaders(headers: Header[]): PreparedHeader[] {
  return headers.map(({ id, title, updatedAt }) => ({ id, title, updatedAt, folded: searchQuery(title) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function rankNotes(notes: PreparedHeader[], query: string, index: Map<string, Entry> | null, limit: number): Page {
  const counts = new Map<string, number>();
  const starts: Header[] = [], contains: Header[] = [], content: Header[] = [];
  let total = 0;
  for (const note of notes) {
    const title = note.folded.indexOf(query);
    if (title < 0) {
      const body = index?.get(note.id);
      if (!body || body.updatedAt !== note.updatedAt || !body.folded.includes(query)) continue;
    }
    const group = title === 0 ? starts : title > 0 ? contains : content;
    // Count duplicates even beyond the displayed page. Equal titles always
    // land in the same category, so only retain counts for possible hits.
    if (group.length < limit) {
      group.push(note);
      if (index) counts.set(note.title, (counts.get(note.title) ?? 0) + 1);
    } else if (counts.get(note.title) === 1) counts.set(note.title, 2);
    total++;
  }
  const hits = starts.concat(contains, content).slice(0, limit).map(note => {
    const body = index?.get(note.id);
    const offset = body?.updatedAt === note.updatedAt ? body.folded.indexOf(query) : -1;
    return { id: note.id, title: note.title, repeated: (counts.get(note.title) ?? 0) > 1,
      excerpt: excerpt(body?.updatedAt === note.updatedAt ? body.display : '', offset, query.length) };
  });
  return { total, hits };
}

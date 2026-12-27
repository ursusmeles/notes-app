import { cachedText, cacheText, type Entry } from './searchCache';
import { prepareHeaders, rankNotes, type Header } from './rankNotes';
import { indexMarkdown } from './indexMarkdown';

const entries = new Map<string, Entry>();
let notebook = '';
let headers: ReturnType<typeof prepareHeaders> = [];
const preview = (entry: Entry) => ({ ...entry, display: entry.display.slice(0, 130), folded: '' });

type Message = { notebook: string } | { removed: string[] } | { headers: Header[] } |
  { request: string; query: string; limit: number } |
  { generation: number; transient?: string; notes: { id: string; updatedAt: number; markdown: string }[] };
self.onmessage = async ({ data }: MessageEvent<Message>) => {
  if ('notebook' in data) {
    notebook = data.notebook;
    const cached = await cachedText(notebook);
    for (const entry of cached) entries.set(entry.id, entry);
    self.postMessage({ cached: cached.map(preview) });
    return;
  }
  if ('removed' in data) {
    for (const id of data.removed) entries.delete(id);
    void cacheText(notebook, [], data.removed);
    return;
  }
  if ('headers' in data) { headers = prepareHeaders(data.headers); return; }
  if ('request' in data) {
    self.postMessage({ request: data.request, page: rankNotes(headers, data.query, entries, data.limit) });
    return;
  }
  const results = data.notes.map(indexMarkdown);
  for (const entry of results) entries.set(entry.id, entry);
  void cacheText(notebook, results.filter(n => n.id !== data.transient));
  self.postMessage({ generation: data.generation, results: results.map(preview) });
};

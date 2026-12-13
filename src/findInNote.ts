import { closeHistory } from '@milkdown/kit/prose/history';
import type { Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';

type Match = { from: number; to: number };
type Results = { query: string; matches: Match[]; index: number; highlights: DecorationSet };
type Request = { query?: string; step?: number; position?: number };
export const findKey = new PluginKey<Results>('find-in-note');
const empty: Results = { query: '', matches: [], index: 0, highlights: DecorationSet.empty };

function collect(doc: Node, query: string) {
  const pattern = new RegExp(query.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&'), 'giu');
  const matches: Match[] = [];
  doc.descendants((node, at) => {
    if (node.type.name === 'child_note_layout') return false;
    if (!node.isTextblock) return;
    // Keep offsets across bold/italic boundaries. Atoms and hard breaks interrupt a match.
    const text = node.textBetween(0, node.content.size, '', '\uFFFC');
    for (const found of text.matchAll(pattern)) {
      const from = at + 1 + found.index!;
      matches.push({ from, to: from + found[0].length });
    }
    return false;
  });
  return matches;
}

function highlight({ from, to }: Match, current: boolean) {
  return Decoration.inline(from, to, { class: current ? 'find-hit find-current' : 'find-hit' });
}

export const findPlugin = $prose(() => new Plugin<Results>({
  key: findKey,
  state: {
    init: () => empty,
    apply(tr, previous) {
      const request: Request | undefined = tr.getMeta(findKey);
      if (!request && (!tr.docChanged || !previous.query)) return previous;
      const query = request?.query ?? previous.query;
      if (!query || query.includes('\uFFFC')) return empty;
      const refresh = tr.docChanged || previous.query !== query;
      const matches = refresh ? collect(tr.doc, query) : previous.matches;
      const old = previous.matches[previous.index];
      const position = request?.position ?? (old && previous.query === query ? tr.mapping.map(old.from) : 0);
      const index = refresh ? Math.max(0, matches.findIndex(match => match.from >= position))
        : (previous.index + (request?.step ?? 0) + matches.length) % (matches.length || 1);
      const active = matches[index];
      let highlights = previous.highlights;
      if (refresh) {
        highlights = DecorationSet.create(tr.doc, matches.map(match => highlight(match, match === active)));
      } else if (active && old && old !== active) {
        highlights = highlights.remove([highlight(old, true), highlight(active, false)])
          .add(tr.doc, [highlight(old, false), highlight(active, true)]);
      }
      return { query, matches, index, highlights };
    },
  },
  props: { decorations: state => findKey.getState(state)?.highlights },
  view: () => ({
    update(view, prev) {
      if (findKey.getState(view.state) !== findKey.getState(prev))
        view.dom.dispatchEvent(new Event('notes-find-update'));
    },
  }),
}));


export function find(view: EditorView, request: Request) {
  if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(findKey, request).setMeta('addToHistory', false));
}

export function replaceMatches(view: EditorView, replacement: string, all: boolean) {
  if (!view.editable || view.isDestroyed) return;
  const results = findKey.getState(view.state);
  if (!results?.matches.length) return;
  const { matches, index } = results;
  const { doc, tr, schema } = view.state;
  const current = matches[index]!;
  // Work backwards to keep source offsets stable and group all edits into one undo.
  for (const { from, to } of all ? [...matches].reverse() : [current]) {
    const marks = doc.resolve(from).nodeAfter?.marks;
    if (replacement) tr.replaceWith(from, to, schema.text(replacement, marks));
    else tr.delete(from, to);
  }
  view.dispatch(closeHistory(tr).setMeta(findKey, { position: all ? 0 : current.from + replacement.length }));
}

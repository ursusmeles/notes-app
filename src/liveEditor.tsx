import { useEffect, type CSSProperties } from 'react';
import { closeHistory } from '@milkdown/kit/prose/history';
import type { Ctx } from '@milkdown/kit/ctx';
import { parserCtx } from '@milkdown/kit/core';
import { trailingConfig } from '@milkdown/kit/plugin/trailing';
import { Fragment, type Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { t } from './language';
import { showSelection, usePeers, type Peer } from './live';

const cursors = new PluginKey<DecorationSet>('coauthors');
const color = (peer: Peer) => 'oklch(76% .14 ' + (parseInt(peer.id.slice(0, 4), 16) % 360) + ')';
export const liveDecorations = $prose(() => new Plugin({
  key: cursors,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, previous: DecorationSet) {
      const peers: Peer[] | undefined = tr.getMeta(cursors);
      if (!peers) return previous.map(tr.mapping, tr.doc);
      const decorations: Decoration[] = [];
      for (const peer of peers) {
        const { anchor, head } = peer;
        if (head == null || anchor == null || head > tr.doc.content.size || anchor > tr.doc.content.size) continue;
        if (!tr.doc.resolve(head).parent.inlineContent) continue;
        if (head !== anchor) decorations.push(Decoration.inline(Math.min(anchor, head), Math.max(anchor, head),
          { class: 'live-highlight', style: '--peer:' + color(peer) }));
        decorations.push(Decoration.widget(head, () => {
          const marker = document.createElement('span');
          marker.className = 'live-caret';
          if (peer.name) marker.dataset.name = peer.name;
          marker.setAttribute('aria-hidden', 'true');
          marker.style.setProperty('--peer', color(peer));
          return marker;
        }, { key: peer.id, ignoreSelection: true }));
      }
      return DecorationSet.create(tr.doc, decorations);
    },
  },
  props: { decorations: state => cursors.getState(state) },
}));

export function LiveUsers({ view, note }: { view?: EditorView; note: string }) {
  const peers = usePeers();
  useEffect(() => {
    if (!view || view.isDestroyed) return;
    const update = () => {
      const selection = view.state.selection;
      if (view.hasFocus()) showSelection(note, selection.anchor, selection.head);
      else showSelection(note);
    };
    view.dom.addEventListener('focus', update);
    view.dom.addEventListener('blur', update);
    return () => { view.dom.removeEventListener('focus', update); view.dom.removeEventListener('blur', update); };
  }, [note, view]);
  useEffect(() => {
    if (!view || view.isDestroyed || (!peers.length && !cursors.getState(view.state)?.find().length)) return;
    view.dispatch(view.state.tr.setMeta(cursors, peers).setMeta('addToHistory', false));
  }, [view, peers]);
  if (!peers.length) return null;
  const labels = peers.map(peer => peer.name || t("Współautor"));
  return <div className="live-users" title={labels.join(', ')} aria-label={labels.join(', ')}>
    {peers.slice(0, 3).map((peer, i) => <span key={peer.id} style={{ '--peer': color(peer) } as CSSProperties}>
      {Array.from(labels[i] ?? "")[0]?.toUpperCase()}</span>)}
    {peers.length > 3 && <span>+{peers.length - 3}</span>}
  </div>;
}

// Use a mapped transaction so the selection and local undo history survive a
// remote keystroke. Replacing the whole editor would also dismiss the IME.
export function patchDocument(view: EditorView, markdown: string, previous: string, ctx: Ctx) {
  const { doc } = view.state;
  const trailing = ctx.get(trailingConfig.key);
  function parse(value: string) {
    const parsed = ctx.get(parserCtx)(value);
    return trailing.shouldAppend(parsed.lastChild, view.state)
      ? parsed.copy(parsed.content.append(Fragment.from(trailing.getNode(view.state)))) : parsed;
  }
  let next = parse(markdown);
  if (doc.eq(next)) return;
  // Markdown normalizes partially typed syntax, leading/trailing spaces and
  // empty lines. Retain the actual editable nodes for unchanged source blocks.
  // Otherwise an incoming edit elsewhere can eat the space just typed.
  if (view.hasFocus()) {
    function reuse(current: Node, old: Node, incoming: Node): Node {
      if (current.type !== old.type || old.type !== incoming.type || current.eq(incoming)) return incoming;
      if (old.eq(incoming)) return current;
      if (current.inlineContent || current.isLeaf || current.childCount !== old.childCount ||
          old.childCount !== incoming.childCount) return incoming;
      const children = incoming.content.content.map((child, i) => reuse(current.child(i), old.child(i), child));
      return incoming.copy(Fragment.fromArray(children));
    }
    const before = parse(previous);
    if (!before.eq(doc)) next = reuse(doc, before, next);
  }
  if (doc.eq(next)) return;
  let tr = view.state.tr;
  // Work backwards through matching blocks. Separate edits on either side
  // of the caret must not turn everything between them into a replacement.
  function patch(before: Node, after: Node, offset: number) {
    if (before.eq(after)) return;
    if (before.childCount === after.childCount && !before.inlineContent &&
        before.content.content.every((node, i) => node.type === after.child(i).type)) {
      let at = offset + before.content.size;
      for (let i = before.childCount - 1; i >= 0; i--) {
        const a = before.child(i), b = after.child(i);
        at -= a.nodeSize;
        if (!a.sameMarkup(b)) tr.setNodeMarkup(at, b.type, b.attrs, b.marks);
        if (!a.isLeaf) patch(a, b, at + 1);
      }
      return;
    }
    const start = before.content.findDiffStart(after.content);
    if (start === null) return;
    const finish = before.content.findDiffEnd(after.content)!;
    const overlap = Math.max(0, start - Math.min(finish.a, finish.b));
    tr.replace(offset + start, offset + finish.a + overlap, after.slice(start, finish.b + overlap));
  }
  patch(doc, next, 0);
  if (!tr.doc.eq(next)) tr = view.state.tr.replaceWith(0, doc.content.size, next.content);
  view.dispatch(closeHistory(tr).setMeta('addToHistory', false));
}

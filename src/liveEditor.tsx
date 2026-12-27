import { useEffect, type CSSProperties } from 'react';
import { closeHistory } from '@milkdown/kit/prose/history';
import type { Ctx } from '@milkdown/kit/ctx';
import { parserCtx, sourceParserCtx, markdownSourceKey } from '@milkdown/kit/core';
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

// Two insertions surrounding a locally edited block must not replace the
// untouched block in between. Match only unique, identical blocks in order.
function structuralAnchors(before: Node, after: Node) {
  const start = { from: 0, to: 0, size: 0 };
  if (before.childCount === after.childCount &&
      before.content.content.every((node, i) => node.type === after.child(i).type)) return [start];
  function unique(doc: Node) {
    const blocks = new Map<string, { node: Node; at: number } | null>();
    doc.forEach((node, at) => {
      const key = node.type.name + ':' + node.textContent;
      blocks.set(key, blocks.has(key) ? null : { node, at });
    });
    return blocks;
  }
  const incoming = unique(after);
  const anchors = [{ ...start }];
  for (const [key, a] of unique(before)) {
    const b = incoming.get(key);
    if (!a || !b || !a.node.eq(b.node)) continue;
    const last = anchors[anchors.length - 1]!;
    if (b.at < last.to + last.size) return [start]; // Reordered blocks.
    if (a.at === last.from + last.size && b.at === last.to + last.size) last.size += a.node.nodeSize;
    else anchors.push({ from: a.at, to: b.at, size: a.node.nodeSize });
    // Avoid repeatedly slicing a large document on a wholesale rewrite.
    if (anchors.length > 128) return [start];
  }
  return anchors;
}

// Use a mapped transaction so the selection and local undo history survive a
// remote keystroke. Replacing the whole editor would also dismiss the IME.
export function patchDocument(view: EditorView, markdown: string, previous: string, ctx: Ctx) {
  const { doc } = view.state;
  const trailing = ctx.get(trailingConfig.key);
  function withTrailing(parsed: Node) {
    return trailing.shouldAppend(parsed.lastChild, view.state)
      ? parsed.copy(parsed.content.append(Fragment.from(trailing.getNode(view.state)))) : parsed;
  }
  const parsed = ctx.get(sourceParserCtx)(markdown);
  let next = withTrailing(parsed.doc);
  function sourceOnly() {
    view.dispatch(view.state.tr.setMeta(markdownSourceKey, { source: parsed.source }).setMeta('addToHistory', false));
  }
  if (doc.eq(next)) return sourceOnly();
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
    const before = withTrailing(ctx.get(parserCtx)(previous));
    if (!before.eq(doc)) next = reuse(doc, before, next);
  }
  if (doc.eq(next)) return sourceOnly();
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
  let end = doc.content.size, nextEnd = next.content.size;
  for (const { from, to, size } of structuralAnchors(doc, next).reverse()) {
    if (from + size !== end || to + size !== nextEnd)
      patch(doc.cut(from + size, end), next.cut(to + size, nextEnd), from + size);
    end = from;
    nextEnd = to;
  }
  if (!tr.doc.eq(next)) tr = view.state.tr.replaceWith(0, doc.content.size, next.content);
  view.dispatch(closeHistory(tr).setMeta('addToHistory', false));
  // Milkdown keeps the old source as an undo candidate on doc changes.
  // This patch is remote, so bind the accepted source to the resulting nodes.
  sourceOnly();
}

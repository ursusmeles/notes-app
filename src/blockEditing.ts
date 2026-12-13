import { Clipboard } from '@capacitor/clipboard';
import { editorViewCtx, serializerCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { closeHistory } from '@milkdown/kit/prose/history';
import { Fragment, type ResolvedPos } from '@milkdown/kit/prose/model';
import { NodeSelection, Selection, TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { DesktopBlockSelection } from './desktopBlockSelection';

function containingBlock(pos: ResolvedPos, end: boolean) {
  if (pos.parent.inlineContent) {
    let depth = pos.depth;
    for (let d = depth - 1; d > 0; d--) {
      const name = pos.node(d).type.name;
      if (name === 'table') return pos.before(d);
      if (depth !== pos.depth) continue;
      if (['note_callout', 'blockquote', 'list_item'].includes(name) || name === 'toggle_section' && pos.index(d) === 0)
        depth = d;
    }
    return pos.before(depth);
  }
  return end && pos.nodeBefore ? pos.pos - pos.nodeBefore.nodeSize : pos.pos;
}

export function selectedBlocks(state: EditorState) {
  const { doc, selection } = state;
  if (selection instanceof DesktopBlockSelection) return selection;
  const from = containingBlock(selection.$from, false);
  // A native paragraph selection can include the newline and end at offset zero in its neighbour.
  // Never duplicate or delete that untouched neighbour.
  const end = selection.$to;
  const previous = selection instanceof TextSelection && !selection.empty && end.depth && end.parentOffset === 0
    ? Selection.findFrom(doc.resolve(end.before()), -1) : null;
  let to = containingBlock(previous && previous.to >= selection.from ? previous.$to : end, true);
  if (doc.nodeAt(to)?.type.name === 'child_note_layout') to -= doc.resolve(to).nodeBefore?.nodeSize ?? 0;
  if (to < from || !doc.nodeAt(from)?.isBlock || !doc.nodeAt(to)?.isBlock) return;
  const range = DesktopBlockSelection.between(doc, from, to);
  if (range instanceof DesktopBlockSelection && range.blocks().length) return range;
}

type Operation = 'duplicate' | 'up' | 'down' | 'delete';
export function editBlocks(view: EditorView, action: Operation, range = selectedBlocks(view.state)) {
  if (!view.editable || !range || range.$from.doc !== view.state.doc) return false;
  const { tr, selection } = view.state;
  const { from, to, $from, $to } = range;
  if (action === 'delete') {
    view.dispatch(tr.setSelection(range).deleteSelection().scrollIntoView());
    return true;
  }
  const content = Fragment.fromArray(range.blocks().map(({ node }) => node));
  if (content.size !== to - from) return false;
  let start = to;
  if (action !== 'duplicate') {
    const up = action === 'up';
    const sibling = up ? $from.nodeBefore : $to.nodeAfter;
    if (!sibling || !NodeSelection.isSelectable(sibling)) return false;
    const swapped = up ? content.append(Fragment.from(sibling)) : Fragment.from(sibling).append(content);
    const first = $from.index() - Number(up), last = $to.index() + Number(!up);
    // The title of a toggle and the first paragraph of a list item have structural meaning.
    if (!first && ['toggle_section', 'list_item'].includes($from.parent.type.name)) return false;
    if (!$from.parent.canReplace(first, last, swapped)) return false;
    start = from + (up ? -1 : 1) * sibling.nodeSize;
    tr.replaceWith(Math.min(from, start), Math.max(to, start + content.size), swapped);
  } else {
    if (!$to.parent.canReplace($to.index(), $to.index(), content)) return false;
    tr.insert(to, content);
  }
  const shift = start - from;
  if (selection instanceof TextSelection && selection.from >= from && selection.to <= to) {
    tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
  } else {
    tr.setSelection(DesktopBlockSelection.between(tr.doc, start, start + content.size - content.lastChild!.nodeSize));
  }
  view.dispatch(closeHistory(tr).scrollIntoView());
  return true;
}

export function selectForAction(view: EditorView, callback: () => void, force = false) {
  if (force || view.state.selection.empty) {
    const range = selectedBlocks(view.state);
    if (!range) return;
    view.dispatch(view.state.tr.setSelection(range));
  }
  callback();
}

export async function copyBlocks(ctx: Ctx, cut: boolean) {
  const view = ctx.get(editorViewCtx);
  const range = selectedBlocks(view.state);
  if (!range) return;
  const doc = view.state.doc.type.create(null, range.content().content);
  await Clipboard.write({ string: ctx.get(serializerCtx)(doc) || '\n' });
  if (cut && !view.isDestroyed) editBlocks(view, 'delete', range);
}

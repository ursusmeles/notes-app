import { closeHistory } from '@milkdown/kit/prose/history';
import { Fragment, Slice, type Node } from '@milkdown/kit/prose/model';
import { NodeSelection, Plugin, Selection, type Transaction } from '@milkdown/kit/prose/state';
import type { Mappable } from '@milkdown/kit/prose/transform';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { expandDropTarget, removeBlockRange } from './childNoteLayout';
import { formatListItem, isList } from './listItemDrag';

export class DesktopBlockSelection extends Selection {
  visible = false;

  private constructor(
    doc: Node, from: number, to: number, readonly startBlock: number, readonly endBlock: number,
  ) { super(doc.resolve(from), doc.resolve(to)); }

  static between(doc: Node, start: number, end: number): Selection {
    const $start = doc.resolve(start);
    const $end = doc.resolve(end);
    if (!$start.nodeAfter || !$end.nodeAfter || $start.textOffset || $end.textOffset) return Selection.near($end);
    const $first = start <= end ? $start : $end;
    const $last = start <= end ? $end : $start;
    const depth = $first.sharedDepth($last.pos);
    const from = $first.posAtIndex($first.index(depth), depth);
    const to = $last.posAtIndex($last.index(depth) + 1, depth);
    return new DesktopBlockSelection(doc, from, to, start, end);
  }

  blocks() {
    const { $from, $to } = this;
    const blocks: { node: Node; at: number }[] = [];
    for (let index = $from.index(), at = this.from; index < $to.index(); index++) {
      const node = $from.parent.child(index);
      if (NodeSelection.isSelectable(node)) blocks.push({ node, at });
      at += node.nodeSize;
    }
    return blocks;
  }

  get listItems() { return isList(this.$from.parent); }

  content() {
    const parent = this.$from.parent;
    const blocks = this.blocks();
    const content = Fragment.fromArray(blocks.map(({ node }) => node));
    if (!isList(parent)) return new Slice(content, 0, 0);
    const attrs = parent.type.name === 'ordered_list'
      ? { ...parent.attrs, order: (parent.attrs.order ?? 1) + this.$from.index() }
      : parent.attrs;
    return new Slice(Fragment.from(parent.type.create(attrs, content)), 0, 0);
  }

  replace(tr: Transaction, content = Slice.empty) {
    const at = this.remove(closeHistory(tr));
    if (content.size) tr.replaceRange(at, at, content);
    else tr.setSelection(Selection.near(tr.doc.resolve(at)));
  }

  replaceWith(tr: Transaction, node: Node) { this.replace(tr, new Slice(Fragment.from(node), 0, 0)); }

  remove(tr: Transaction) {
    const { $from, $to } = this;
    const parent = $from.parent;
    const preserved: Node[] = [];
    for (let index = $from.index(); index < $to.index(); index++) {
      const node = parent.child(index);
      if (!NodeSelection.isSelectable(node)) preserved.push(node);
    }
    const remaining = Fragment.fromArray(preserved);
    if (parent.canReplace($from.index(), $to.index(), remaining)) {
      tr.replaceWith(this.from, this.to, remaining);
    } else if (isList(parent)) {
      removeBlockRange(tr, $from.before(), $from.after());
    } else {
      const paragraph = tr.doc.type.schema.nodes.paragraph!;
      tr.replaceWith(this.from, this.to, paragraph.create());
    }

    // Keep an editable block when the hidden child-note layout is all that remains.
    if (tr.doc.childCount === 1 && !NodeSelection.isSelectable(tr.doc.firstChild!)) {
      tr.insert(0, tr.doc.type.schema.nodes.paragraph!.create());
    }
    return Math.min(tr.mapping.map(this.from, -1), tr.doc.content.size);
  }

  map(doc: Node, mapping: Mappable) {
    const survives = (at: number) => {
      if (!mapping.mapResult(at, 1).deleted) return true;
      // List renumbering can replace the opening token while retaining the item.
      const block = this.$from.doc.nodeAt(at);
      return block && !block.isLeaf && !mapping.mapResult(at + 1, 1).deleted;
    };
    const start = mapping.map(this.startBlock, 1);
    if (!survives(this.startBlock) || !survives(this.endBlock)) return Selection.near(doc.resolve(start));
    return DesktopBlockSelection.between(doc, start, mapping.map(this.endBlock, 1));
  }

  eq(other: Selection) {
    return other instanceof DesktopBlockSelection && this.startBlock === other.startBlock && this.endBlock === other.endBlock &&
      this.from === other.from && this.to === other.to;
  }

  toJSON() { return { type: 'notes-block-range', start: this.startBlock, end: this.endBlock }; }

  static fromJSON(doc: Node, json: { start: number; end: number }) {
    return DesktopBlockSelection.between(doc, json.start, json.end);
  }
}

Selection.jsonID('notes-block-range', DesktopBlockSelection);

export const desktopBlockSelection = $prose(() => new Plugin({
  props: {
    createSelectionBetween({ state }) {
      // The gutter owns the block range even when the drag sensor clears the DOM selection.
      return state.selection instanceof DesktopBlockSelection ? state.selection : null;
    },
    decorations({ doc, selection }) {
      if (!(selection instanceof DesktopBlockSelection)) return null;
      return DecorationSet.create(doc, selection.blocks().map(({ node, at }) =>
        Decoration.node(at, at + node.nodeSize, { class: 'desktop-selected-block' })));
    },
    handleKeyDown(view, event) {
      const { selection, tr } = view.state;
      if (!(selection instanceof DesktopBlockSelection) || event.isComposing) return false;
      if (event.key === 'Escape' || event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        tr.setSelection(Selection.near(tr.doc.resolve(selection.from)));
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        tr.setSelection(Selection.near(tr.doc.resolve(selection.to), -1));
      }
      else if (event.key === 'Delete' || event.key === 'Backspace') tr.deleteSelection();
      else return false;
      view.dispatch(tr);
      return true;
    },
  },
}));

export function moveDesktopSelection(editor: EditorView, selection: DesktopBlockSelection, at: number, expand?: number) {
  const { doc, tr } = editor.state;
  if (selection.$from.doc !== doc || at >= selection.from && at <= selection.to) return;
  const target = doc.resolve(at);
  const sourceIsList = selection.listItems;
  const intoList = sourceIsList && isList(target.parent);
  const number = (target.parent.attrs.order ?? 1) + target.index();
  const blocks = intoList ? Fragment.fromArray(selection.blocks().map(({ node }, index) =>
    formatListItem(node, target.parent, number + index))) : selection.content().content;
  selection.remove(closeHistory(tr));
  const position = tr.mapping.map(at, -1);
  const destination = tr.doc.resolve(position);
  if (!destination.parent.canReplace(destination.index(), destination.index(), blocks)) return;
  tr.insert(position, blocks);
  expandDropTarget(tr, expand);

  const liftedList = sourceIsList && !intoList;
  const selected = liftedList ? blocks.firstChild!.content : blocks;
  const start = position + Number(liftedList);
  editor.dispatch(tr.setSelection(DesktopBlockSelection.between(tr.doc, start, start + selected.size - selected.lastChild!.nodeSize)));
  editor.focus();
}

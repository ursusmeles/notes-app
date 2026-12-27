import { sortChecklist } from './listTools';
import { commandsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { listItemSchema, paragraphSchema, splitListItemCommand } from '@milkdown/kit/preset/commonmark';
import { toggleTaskListCommand } from '@milkdown/kit/preset/gfm';
import { findParentNodeType } from '@milkdown/kit/prose';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import { Selection, TextSelection, type Transaction } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $inputRule } from '@milkdown/kit/utils';

export const taskListShortcut = $inputRule((ctx) => new InputRule(/^\[\]$/, (state, _match, start, end) => {
  const paragraph = state.doc.resolve(start);
  if (paragraph.parent.type !== paragraphSchema.type(ctx) || paragraph.parentOffset !== 0 ||
    !state.selection.empty || state.selection.from !== end) return null;

  const item = findParentNodeType(paragraph, listItemSchema.type(ctx));
  if (item?.node.attrs.checked != null) return null;

  const toggleTaskList = ctx.get(commandsCtx).get(toggleTaskListCommand.key)();
  let result: Transaction | null = null;
  toggleTaskList(state, (transaction) => {
    result = transaction.delete(transaction.mapping.map(start, 1), transaction.mapping.map(end, -1));
  });
  return result;
}, { inCodeMark: false }));

export function splitTaskItem(ctx: Ctx, view: EditorView, event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.altKey || event.isComposing || view.composing) return false;

  const { state } = view;
  const listItem = listItemSchema.type(ctx);
  const item = findParentNodeType(state.selection.$from, listItem);
  if (!item) return false;
  const insertAbove = () => {
    const blank = listItem.create({ ...item.node.attrs, checked: false }, paragraphSchema.type(ctx).create());
    const tr = state.tr.insert(item.from, blank);
    tr.setSelection(TextSelection.create(tr.doc, item.from + 2));
    sortChecklist(tr, tr.doc.resolve(item.from).before());
    view.dispatch(tr.scrollIntoView());
  };
  if (event.ctrlKey || event.metaKey) {
    if (item.node.attrs.checked == null || state.selection.to >= item.to || state.selection.$from.parent.type.spec.code) return false;
    if (event.repeat) return true;
    if (!event.shiftKey) toggleTask(view, item.from, true);
    else insertAbove();
    return true;
  }
  if (event.shiftKey) return false;
  // Splitting at the very start must not leave the check on a blank row and
  // turn the original completed task back into an open one.
  if (item.node.attrs.checked === true && state.selection.empty && state.selection.from === item.from + 2 &&
      state.selection.$from.parent.type === paragraphSchema.type(ctx) && state.selection.$from.parent.content.size) {
    insertAbove();
    return true;
  }

  const splitListItem = ctx.get(commandsCtx).get(splitListItemCommand.key)();
  return splitListItem(state, (transaction) => {
    const newItem = findParentNodeType(transaction.selection.$from, listItem);
    if (newItem?.node.attrs.checked === true) transaction.setNodeAttribute(newItem.from, 'checked', false);
    if (newItem?.node.attrs.checked != null) sortChecklist(transaction, transaction.doc.resolve(newItem.from).before());
    view.dispatch(transaction);
  }, view);
}

export function flipTaskCheckbox(ctx: Ctx, view: EditorView, content: Element) {
  if ((!view.editable && !view.dom.closest('[data-reading]')) || view.isDestroyed || !view.dom.contains(content)) return;
  const { state } = view;
  const position = view.posAtDOM(content, 0);
  if (position < 0) return;
  const item = findParentNodeType(state.doc.resolve(position), listItemSchema.type(ctx));
  if (item) toggleTask(view, item.from);
}

function toggleTask(view: EditorView, at: number, keyboard = false) {
  const { doc, selection, tr } = view.state;
  const pos = doc.resolve(at);
  const item = pos.nodeAfter;
  if (!item || typeof item.attrs.checked !== 'boolean') return;
  tr.setNodeAttribute(at, 'checked', !item.attrs.checked);
  if (view.editable && pos.parent.attrs.hide && !item.attrs.checked && selection.head > at && selection.head < at + item.nodeSize) {
    // When the active item disappears keep the caret in visible content.
    let next: number | undefined, previous: number | undefined;
    pos.parent.forEach((sibling, offset) => {
      const start = pos.start() + offset;
      if (sibling.attrs.checked || start === at) return;
      if (start < at) previous = start;
      else next ??= start;
    });
    const target = next ?? previous;
    const visible = target !== undefined ? Selection.near(doc.resolve(target)) :
      Selection.findFrom(doc.resolve(pos.after()), 1, true) ?? Selection.findFrom(doc.resolve(pos.before()), -1, true);
    if (visible) tr.setSelection(visible.map(tr.doc, tr.mapping));
    else {
      tr.insert(pos.after(), view.state.schema.nodes.paragraph!.create());
      tr.setSelection(TextSelection.create(tr.doc, pos.after() + 1));
    }
  }
  if (pos.depth && pos.parent.attrs.bottom) sortChecklist(tr, pos.before());
  view.dispatch(keyboard ? tr.scrollIntoView() : tr);
}

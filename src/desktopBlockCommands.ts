import { commandsCtx, editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import {
  blockquoteSchema, bulletListSchema, codeBlockSchema, headingSchema, listItemSchema, orderedListSchema,
  paragraphSchema, toggleBulletListCommand, toggleOrderedListCommand,
} from '@milkdown/kit/preset/commonmark';
import { toggleTaskListCommand } from '@milkdown/kit/preset/gfm';
import { setBlockType, wrapIn } from '@milkdown/kit/prose/commands';
import { Fragment, type Node as ProseNode, type NodeRange } from '@milkdown/kit/prose/model';
import { EditorState, Selection, TextSelection, type Command } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { changeHeading } from './toggleHeading';

type ListKind = 'bullet' | 'ordered' | 'task';

function listRange(state: EditorState) {
  const { $from, $to } = state.selection;
  const range = $from.blockRange($to, node => node.firstChild?.type.name === 'list_item');
  if (!range) return null;
  const isItemTitle = (position: typeof $from) => position.depth === range.depth + 2 && position.index(-1) === 0;
  return isItemTitle($from) && isItemTitle($to) ? range : null;
}

function itemsIn(list: ProseNode, start: number, end: number) {
  return Array.from({ length: end - start }, (_, offset) => list.child(start + offset));
}

function listSlice(list: ProseNode, from: number, to: number) {
  if (from === to) return null;
  const attrs = list.type.name === 'ordered_list' ? { ...list.attrs, order: list.attrs.order + from } : list.attrs;
  return list.type.create(attrs, itemsIn(list, from, to));
}

function replaceItems(view: EditorView, range: NodeRange, blocks: ProseNode[]) {
  const list = range.parent;
  const before = listSlice(list, 0, range.startIndex);
  const after = listSlice(list, range.endIndex, list.childCount);
  const content = Fragment.fromArray([...(before ? [before] : []), ...blocks, ...(after ? [after] : [])]);
  const start = range.$from.before(range.depth);
  const parent = view.state.doc.resolve(start);
  if (!parent.parent.canReplace(parent.index(), parent.index() + 1, content)) return;
  const tr = view.state.tr.replaceWith(start, start + list.nodeSize, content);
  tr.setSelection(Selection.near(tr.doc.resolve(start + (before?.nodeSize ?? 0)), 1));
  view.dispatch(tr.scrollIntoView());
}

export function changeDesktopHeading(ctx: Ctx, level: number, toggle: boolean) {
  const view = ctx.get(editorViewCtx);
  const range = listRange(view.state);
  if (!range) return changeHeading(ctx, level, toggle);
  const paragraph = paragraphSchema.type(ctx);
  const titleType = level ? headingSchema.type(ctx) : paragraph;
  const toggleType = view.state.schema.nodes.toggle_section!;
  const blocks = itemsIn(range.parent, range.startIndex, range.endIndex).flatMap(item => {
    const title = titleType.create(level ? { level } : null, item.firstChild!.content);
    const body = item.content.content.slice(1);
    return toggle ? [toggleType.create(null, [title, ...(body.length ? body : [paragraph.create()])])] : [title, ...body];
  });
  replaceItems(view, range, blocks);
}

export function changeDesktopList(ctx: Ctx, kind: ListKind) {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  const range = listRange(state);
  if (range) {
    const { parent: list, startIndex: start, endIndex: end } = range;
    const ordered = kind === 'ordered' || kind === 'task' && list.type === orderedListSchema.type(ctx);
    const type = ordered ? orderedListSchema.type(ctx) : bulletListSchema.type(ctx);
    const checked = (item: ProseNode) => kind === 'task' ? (item.attrs.checked ?? false) : null;
    const items = itemsIn(list, start, end);
    if (type === list.type) {
      const tr = state.tr;
      let pos = range.start;
      for (const item of items) {
        if (item.attrs.checked !== checked(item)) tr.setNodeAttribute(pos, 'checked', checked(item));
        pos += item.nodeSize;
      }
      if (tr.docChanged) view.dispatch(tr);
      return;
    }
    const attrs = { spread: list.attrs.spread };
    const converted = type.create(attrs, items.map((item, index) => listItemSchema.type(ctx).create({
      ...item.attrs, checked: checked(item), listType: ordered ? 'ordered' : 'bullet', label: ordered ? `${index + 1}.` : '•',
    }, item.content)));
    replaceItems(view, range, [converted]);
    return;
  }

  const commands = ctx.get(commandsCtx);
  const key = kind === 'task' ? toggleTaskListCommand.key : kind === 'ordered' ? toggleOrderedListCommand.key : toggleBulletListCommand.key;
  const paragraph = paragraphSchema.type(ctx);
  runTogether(view, (source, dispatch) => {
    const { $from, $to } = source.selection;
    const section = $from.depth >= 2 && $from.node(-1);
    if (!$from.sameParent($to) || !section || section.type.name !== 'toggle_section' || $from.index(-1) !== 0) {
      return setBlockType(paragraph)(source, dispatch);
    }

    const start = $from.before(-1);
    const content = Fragment.fromArray([paragraph.create(null, $from.parent.content), ...section.content.content.slice(1)]);
    const parent = source.doc.resolve(start);
    if (!parent.parent.canReplace(parent.index(), parent.index() + 1, content)) return false;
    if (dispatch) {
      const tr = source.tr.replaceWith(start, start + section.nodeSize, content);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 1 + $from.parentOffset, start + 1 + $to.parentOffset)));
    }
    return true;
  }, commands.get(key)());
}

function runTogether(view: EditorView, prepare: Command, apply: Command) {
  const { state } = view;
  const tr = state.tr;
  let prepared = state;
  prepare(state, step => {
    for (const change of step.steps) tr.step(change);
    prepared = EditorState.create({ doc: step.doc, selection: step.selection });
  });
  apply(prepared, step => {
    for (const change of step.steps) tr.step(change);
    tr.setSelection(Selection.fromJSON(tr.doc, step.selection.toJSON()));
    view.dispatch(tr.scrollIntoView());
  });
}

export function changeDesktopTextBlock(ctx: Ctx, kind: 'quote' | 'code') {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  const type = kind === 'quote' ? blockquoteSchema.type(ctx) : codeBlockSchema.type(ctx);
  const range = listRange(state);
  if (range) {
    const blocks = itemsIn(range.parent, range.startIndex, range.endIndex).flatMap(item => {
      const title = item.firstChild!;
      const text = title.textBetween(0, title.content.size, '', '\n');
      const block = kind === 'quote' ? type.create(null, title) : type.create(null, text ? state.schema.text(text) : null);
      return [block, ...item.content.content.slice(1)];
    });
    replaceItems(view, range, blocks);
  } else if (kind === 'code') {
    setBlockType(type)(state, view.dispatch);
  } else {
    const { $from } = state.selection;
    for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type === type) return;
    wrapIn(type)(state, view.dispatch);
  }
}

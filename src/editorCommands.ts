import { commandsCtx, editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { redoCommand, undoCommand } from '@milkdown/kit/plugin/history';
import {
  codeBlockSchema, hrSchema, liftListItemCommand, paragraphSchema, setBlockTypeCommand,
  sinkListItemCommand, toggleBlockquoteCommand, toggleBulletListCommand, toggleEmphasisCommand, toggleOrderedListCommand, toggleStrongCommand,
} from '@milkdown/kit/preset/commonmark';
import { toggleTaskListCommand } from '@milkdown/kit/preset/gfm';
import { TextSelection } from '@milkdown/kit/prose/state';
import { markCommand } from './textStyle';
import { Code, Strikethrough, Underline, RemoveFormatting, Bold, CodeXml, Image, IndentDecrease, IndentIncrease, Italic, Link2, List, ListOrdered, ListTodo, Minus, Quote, Redo2, Undo2 } from 'lucide-react';
import { insertImageBlock } from './imageBlocks';

export const editorCommandGroups = [
  [
    { label: 'Pogrubienie', icon: Bold, command: (ctx: Ctx) => ctx.get(commandsCtx).call(toggleStrongCommand.key) },
    { label: 'Kursywa', icon: Italic, command: (ctx: Ctx) => ctx.get(commandsCtx).call(toggleEmphasisCommand.key) },
    { label: 'Link', icon: Link2, command: (ctx: Ctx) => ctx.get(editorViewCtx).dom.dispatchEvent(new Event('notes-edit-link')) },
    { label: 'Cytat', icon: Quote, command: (ctx: Ctx) => ctx.get(commandsCtx).call(toggleBlockquoteCommand.key) },
    { label: 'Separator', icon: Minus, command: insertDivider },
    { label: 'Blok kodu', icon: CodeXml, command: toggleCodeBlock },
    { label: 'Blok obrazu', icon: Image, command: insertImageBlock },
  ],
  [
    { label: 'Lista punktowana', icon: List, command: (ctx: Ctx) => ctx.get(commandsCtx).call(toggleBulletListCommand.key) },
    { label: 'Lista numerowana', icon: ListOrdered, command: (ctx: Ctx) => ctx.get(commandsCtx).call(toggleOrderedListCommand.key) },
    { label: 'Lista zadań', icon: ListTodo, command: (ctx: Ctx) => ctx.get(commandsCtx).call(toggleTaskListCommand.key) },
    { label: 'Zmniejsz wcięcie', icon: IndentDecrease, command: (ctx: Ctx) => ctx.get(commandsCtx).call(liftListItemCommand.key) },
    { label: 'Zwiększ wcięcie', icon: IndentIncrease, command: (ctx: Ctx) => ctx.get(commandsCtx).call(sinkListItemCommand.key) },
  ],
  [
    { label: 'Cofnij edycję', icon: Undo2, command: (ctx: Ctx) => ctx.get(commandsCtx).call(undoCommand.key) },
    { label: 'Ponów edycję', icon: Redo2, command: (ctx: Ctx) => ctx.get(commandsCtx).call(redoCommand.key) },
  ],
  [
    { label: 'Podkreślenie', icon: Underline, command: markCommand('underline') },
    { label: 'Przekreślenie', icon: Strikethrough, command: markCommand('strike_through') },
    { label: 'Kod w tekście', icon: Code, command: markCommand('inlineCode') },
    { label: 'Wyczyść formatowanie', icon: RemoveFormatting, command: markCommand('clear') },
  ],
] as const;

function insertDivider(ctx: Ctx) {
  const view = ctx.get(editorViewCtx);
  const { selection, tr } = view.state;
  const { $to } = selection;
  const paragraph = paragraphSchema.type(ctx);
  const divider = hrSchema.type(ctx).create();
  const end = $to.depth ? $to.after(1) : $to.pos;
  const emptyParagraph = selection.empty && $to.depth === 1 && $to.parent.type === paragraph && !$to.parent.content.size;
  const start = emptyParagraph ? $to.before(1) : end;
  tr.replaceWith(start, end, divider);

  const next = start + divider.nodeSize;
  if (!tr.doc.resolve(next).nodeAfter?.isTextblock) tr.insert(next, paragraph.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, next + 1)).scrollIntoView());
}

function toggleCodeBlock(ctx: Ctx) {
  const { $from } = ctx.get(editorViewCtx).state.selection;
  const code = codeBlockSchema.type(ctx);
  ctx.get(commandsCtx).call(setBlockTypeCommand.key, {
    nodeType: $from.parent.type === code ? paragraphSchema.type(ctx) : code,
  });
}

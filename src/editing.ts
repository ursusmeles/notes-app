import { parserCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { Fragment, Slice } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { dateMentions } from './dateMentions';
import { findPlugin } from './findInNote';
import { textStyle } from './textStyle';
import './editing.css';

export type EditingActions = {
  linked?: () => void;
  subnote?: () => void;
  extract?: () => void;
  move?: () => void;
  report?: (message: string) => void;
  table?: (ctx: Ctx) => void;
  gallery?: (ctx: Ctx) => void;
  file?: (ctx: Ctx) => void;
  columns?: (ctx: Ctx) => void;
};
export const editingPlugins = [textStyle, findPlugin, dateMentions].flat();

const markdown = /^(?:#{1,6}\s|[ \t]*[-+*]\s|\d+\.\s|> |[~\x60]{3}|---\s*$)|(?:\*\*|__|~~)\S|\]\(|\x60[^\x60\n]+\x60|::notesDatabase\{|:notesStyle\[/m;
const formattedHtml = /<(?:ol|ul|li|h[1-6]|pre|blockquote|strong|b|em|i|a|code|del|u|mark)\b|data-pm-slice/i;

export function pasteContent(ctx: Ctx, view: EditorView, event: ClipboardEvent, slice: Slice) {
  const data = event.clipboardData;
  if (!data || !view.editable || view.state.selection.$from.parent.type.spec.code || data.getData('vscode-editor-data')) return false;
  const text = data.getData('text/plain');
  const html = data.getData('text/html');
  let content = slice;
  // Respect the schema-sanitised HTML, including marks and list structure. Ignore purely cosmetic
  // wrappers when applications copy Markdown into both clipboard flavours.
  if (!html || (!formattedHtml.test(html) && markdown.test(text))) {
    if (!markdown.test(text)) return false;
    try {
      const doc = ctx.get(parserCtx)(text);
      if (!doc?.childCount) return false;
      const blocks = doc.content.content.filter(node => node.type.name !== 'child_note_layout');
      if (!blocks.length) return false;
      content = blocks.length === 1 && blocks[0]?.type.name === 'paragraph'
        ? new Slice(blocks[0].content, 0, 0) : new Slice(Fragment.fromArray(blocks), 0, 0);
    } catch { return false; }
  }
  if (!content.size) return false;
  view.dispatch(view.state.tr.replaceSelection(content).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
  return true;
}

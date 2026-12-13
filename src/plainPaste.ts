import { Fragment, Slice } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

const pasteRequest = new WeakMap<EditorView, number>();

export function rememberPaste(view: EditorView, plain: boolean) {
  if (plain) pasteRequest.set(view, performance.now());
  else pasteRequest.delete(view);
}

export function isPlainPaste(view: EditorView) {
  return performance.now() - (pasteRequest.get(view) ?? -Infinity) < 1000;
}

// Handle the shortcut before URL recognition, table detection and Markdown input rules.
export function plainPaste(view: EditorView, event: ClipboardEvent) {
  if (!isPlainPaste(view)) return false;
  pasteRequest.delete(view);
  const text = event.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n');
  if (!text || !view.editable) return false;
  const { schema, tr, selection } = view.state;
  if (selection.$from.parent.type.spec.code || !text.includes('\n')) {
    tr.replaceSelectionWith(schema.text(text), false);
  } else {
    const paragraphs = text.split('\n').map(line => schema.nodes.paragraph!.create(null, line ? schema.text(line) : null));
    tr.replaceSelection(Slice.maxOpen(Fragment.fromArray(paragraphs)));
  }
  view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
  return true;
}

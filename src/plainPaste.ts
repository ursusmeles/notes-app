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

// Only treat a selection as code when the entire replacement stays in one
// code span. A larger selection can include both code and normal prose.
export function activeInlineCode(view: EditorView) {
  const { schema, selection: { $from, $to, empty }, storedMarks } = view.state;
  if (!$from.sameParent($to)) return;
  const marks = empty ? storedMarks ?? $from.marks() : $from.nodeAfter?.marks;
  const code = marks && schema.marks.inlineCode?.isInSet(marks);
  if (code && (empty || $from.parent.content.cut($from.parentOffset, $to.parentOffset)
    .content.every(node => code.isInSet(node.marks)))) return code;
}

// Handle the shortcut and literal code before URL, table and Markdown detection.
export function plainPaste(view: EditorView, event: ClipboardEvent) {
  const code = activeInlineCode(view);
  if (!code && !isPlainPaste(view)) return false;
  pasteRequest.delete(view);
  const text = event.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n');
  if (!text || !view.editable) return false;
  const { schema, tr, selection, storedMarks } = view.state;
  const literal = (line: string) => schema.text(line, code ? [code] : undefined);
  if (selection.$from.parent.type.spec.code || !text.includes('\n')) {
    tr.replaceSelectionWith(literal(text), false);
  } else {
    const paragraphs = text.split('\n').map(line => schema.nodes.paragraph!.create(null, line ? literal(line) : null));
    tr.replaceSelection(Slice.maxOpen(Fragment.fromArray(paragraphs)));
  }
  if (code && storedMarks) tr.setStoredMarks(storedMarks);
  view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
  return true;
}

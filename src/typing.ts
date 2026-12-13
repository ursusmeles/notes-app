import { InputRule } from '@milkdown/kit/prose/inputrules';
import { closeHistory } from '@milkdown/kit/prose/history';
import { Fragment } from '@milkdown/kit/prose/model';
import { TextSelection, type EditorState, type Transaction } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $inputRule } from '@milkdown/kit/utils';

// Only change live prose. Markdown pasted from elsewhere, code and URLs stay literal.
// Match the final keystroke as well as a space committed by the Android IME.
export const typography = $inputRule(() => new InputRule(/^(?:—-|\*\*\* |___ )$|--$|\s- $|(?:^|[\s([{„«])[aiouwz] $|["“]$/iu,
  (state, match, start, end) => {
    if (start > end || !state.selection.empty) return null;
    const input = match[0];
    const pos = state.doc.resolve(start);
    const prefix = pos.parent.textBetween(Math.max(0, pos.parentOffset - 500), pos.parentOffset, '', '\uFFFC');
    if ((prefix.match(/\x60/g)?.length ?? 0) % 2) return null;
    if (!/^\s/.test(input) && /(?::\/\/|www\.|@|\]\()\S*$/i.test(prefix)) return null;
    if (input === '*** ' || input === '___ ') return divider(state);
    if (input === '—-' && !prefix) return state.tr.insertText('---', start, end);
    if (input === '--') return state.tr.insertText('—', start, end);
    if (input === '"' || input === '“') {
      return state.tr.insertText(!prefix || /[\s([{«—–]$/.test(prefix) ? '„' : '”', start, end);
    }
    // Preserve the formatting of the preceding word and any part just committed by the IME.
    const dash = input.endsWith('- ');
    const result = dash ? input.slice(0, -2) + '– ' : input.slice(0, -1) + '\u00a0';
    const keep = Math.min(end - start, input.length - (dash ? 2 : 1));
    return state.tr.insertText(result.slice(keep), start + keep, end);
  }, { inCodeMark: false }));

// The dash shortcut is committed on Enter, so the second dash can still be an em dash.
export function divider(state: EditorState): Transaction | null {
  const { $cursor } = state.selection as TextSelection;
  const { hr, paragraph } = state.schema.nodes;
  if (!$cursor || !hr || !paragraph || $cursor.parent.type !== paragraph ||
      $cursor.parentOffset !== $cursor.parent.content.size || !/^(?:---|—-|\*\*\*|___)$/.test($cursor.parent.textContent) ||
      $cursor.parent.firstChild?.marks.some(m => m.type.spec.code)) return null;
  const index = $cursor.index(-1);
  const replacement = Fragment.fromArray([hr.create(), paragraph.create()]);
  if (!$cursor.node(-1).canReplace(index, index + 1, replacement)) return null;
  const tr = closeHistory(state.tr).replaceWith($cursor.before(), $cursor.after(), replacement);
  return tr.setSelection(TextSelection.create(tr.doc, $cursor.before() + 2));
}

const pairs: Record<string,string> = {
  '(': '()', ')': '()', '[': '[]', ']': '[]', '{': '{}', '}': '{}', '<': '<>', '>': '<>',
  '"': '„”', '„': '„”', '“': '„”', '”': '„”', "'": '‚’', '«': '«»', '»': '«»',
};

export function wrapSelection(view: EditorView, key: string) {
  const { selection, schema, doc } = view.state;
  if (!view.editable || view.composing || selection.empty || !(selection instanceof TextSelection) ||
      !Object.hasOwn(pairs, key)) return false;
  const { from, to, anchor, head, $from } = selection;
  const literal = $from.parent.type.spec.code || (schema.marks.inlineCode && doc.rangeHasMark(from, to, schema.marks.inlineCode));
  const pair = literal && (key === '"' || key === "'") ? key + key : pairs[key]!;
  // Insert at the two boundaries. Replacing selection.textContent would lose marks and inline nodes.
  const tr = closeHistory(view.state.tr).insert(to, schema.text(pair[1]!)).insert(from, schema.text(pair[0]!));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, anchor + 1, head + 1)).scrollIntoView());
  return true;
}

export function selectLine(view: EditorView) {
  const { doc, selection, tr } = view.state;
  const { $head } = selection;
  if (!$head.parent.inlineContent) return false;
  const start = $head.start(), end = $head.end();
  const native = view.dom.ownerDocument.getSelection();
  if (native?.modify && native.focusNode && view.dom.contains(native.focusNode)) {
    // Let the browser determine soft wrapping, bidi and inline element widths.
    native.modify('move', 'backward', 'lineboundary');
    native.modify('extend', 'forward', 'lineboundary');
    if (native.anchorNode && native.focusNode) {
      const from = view.posAtDOM(native.anchorNode, native.anchorOffset);
      const to = view.posAtDOM(native.focusNode, native.focusOffset);
      if (from >= start && to >= from && to <= end) {
        view.dispatch(tr.setSelection(TextSelection.create(doc, from, to)));
        return true;
      }
    }
  }
  const text = $head.parent.textBetween(0, end - start, '', node => node.type.name === 'hardbreak' ? '\n' : '\uFFFC');
  const from = start + text.slice(0, $head.parentOffset).lastIndexOf('\n') + 1;
  const next = text.indexOf('\n', $head.parentOffset);
  view.dispatch(tr.setSelection(TextSelection.create(doc, from, next < 0 ? end : start + next)));
  return true;
}

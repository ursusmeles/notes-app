import { InputRule } from '@milkdown/kit/prose/inputrules';
import { closeHistory } from '@milkdown/kit/prose/history';
import { Fragment } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $inputRule, $prose } from '@milkdown/kit/utils';
import { activeInlineCode } from './plainPaste';

const symbols: Record<string, string> = {
  '->': '→', '<-': '←', '<->': '↔', '=>': '⇒', '<=>': '⇔', '-->': '⟶', '<--': '⟵',
  '>=': '≥', '<=': '≤', '!=': '≠', '~=': '≈', '+/-': '±',
  '...': '…', '(c)': '©', '(r)': '®', '(tm)': '™', '--': '—',
};

// A short match can become a longer one on the next key. Keep the original
// keystrokes for Backspace and never extend a pasted or pre-existing symbol.
type TypedSymbol = { from: number; literal: string; symbol: string };
const recentSymbol = new PluginKey<TypedSymbol | null>('recent-symbol');
const rememberSymbol = $prose(() => new Plugin<TypedSymbol | null>({
  key: recentSymbol,
  state: {
    init: () => null,
    apply: (tr, value) => tr.getMeta(recentSymbol) ?? (tr.docChanged || tr.selectionSet ? null : value),
  },
}));

export function undoSymbol(view: EditorView) {
  const change = recentSymbol.getState(view.state);
  if (!change || view.state.selection.head !== change.from + change.symbol.length) return false;
  const tr = closeHistory(view.state.tr).insertText(change.literal, change.from, view.state.selection.head);
  view.dispatch(tr.scrollIntoView());
  return true;
}

// Match both full IME commits and the result of extending a live shortcut.
const keys = Object.keys(symbols).map(key => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const punctuation = /^(?:—-|\*\*\* |___ )$|\s- $|(?:^|[\s([{„«])[aiouwz] $|["“]$/;
const pattern = new RegExp('(' + keys.join('|') + '|←[->]|[—≤]>)$|' + punctuation.source, 'iu');
const prose = $inputRule(() => new InputRule(pattern,
  (state, match, start, end) => {
    if (start > end || !state.selection.empty) return null;
    const input = match[0];
    const pos = state.doc.resolve(start);
    const prefix = pos.parent.textBetween(Math.max(0, pos.parentOffset - 500), pos.parentOffset, '', '\uFFFC');
    if ((prefix.match(/\x60/g)?.length ?? 0) % 2) return null;
    if (!/^\s/.test(input) && /(?::\/\/|www\.|@|\]\(|\.[a-z]{2,}[/?#])\S*$/i.test(prefix)) return null;
    const link = state.schema.marks.link;
    if (link && (state.doc.rangeHasMark(start, end, link) || link.isInSet(state.storedMarks ?? pos.marks()))) return null;
    if (match[1]) {
      // Some IMEs commit all three dashes together. Keep the divider literal
      // until Enter instead of converting its final two dashes to an em dash.
      if (input === '--' && prefix === '-') return null;
      const previous = recentSymbol.getState(state);
      const literal = previous?.from === start && input.startsWith(previous.symbol)
        ? previous.literal + input.slice(previous.symbol.length) : input;
      const symbol = symbols[literal.toLowerCase()];
      if (!symbol) return null;
      return state.tr.insertText(symbol, start, end).setMeta(recentSymbol, { from: start, literal, symbol });
    }
    if (input === '*** ' || input === '___ ') return divider(state);
    if (input === '—-' && !prefix) return state.tr.insertText('---', start, end);
    if (input === '"' || input === '“') {
      return state.tr.insertText(!prefix || /[\s([{«—–]$/.test(prefix) ? '„' : '”', start, end);
    }
    // Preserve the formatting of the preceding word and any part just committed by the IME.
    const dash = input.endsWith('- ');
    const result = dash ? input.slice(0, -2) + '– ' : input.slice(0, -1) + '\u00a0';
    const keep = Math.min(end - start, input.length - (dash ? 2 : 1));
    return state.tr.insertText(result.slice(keep), start + keep, end);
  }, { inCodeMark: false }));

export const typography = [prose, rememberSymbol];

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
  const { selection, schema } = view.state;
  if (!view.editable || view.composing || selection.empty || !(selection instanceof TextSelection) ||
      !Object.hasOwn(pairs, key)) return false;
  const { from, to, anchor, head, $from } = selection;
  const code = activeInlineCode(view);
  const literal = $from.parent.type.spec.code || code;
  const pair = literal && (key === '"' || key === "'") ? key + key : pairs[key]!;
  // Insert at the two boundaries. Replacing selection.textContent would lose marks and inline nodes.
  const marks = code ? [code] : undefined;
  const tr = closeHistory(view.state.tr).insert(to, schema.text(pair[1]!, marks)).insert(from, schema.text(pair[0]!, marks));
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

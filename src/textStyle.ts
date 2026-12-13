import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { toggleMark } from '@milkdown/kit/prose/commands';
import type { Attrs } from '@milkdown/kit/prose/model';
import type { EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $markSchema } from '@milkdown/kit/utils';

export const inkColors = {
  neutral: 'Szare', red: 'Czerwone', orange: 'Pomarańczowe', amber: 'Żółte',
  green: 'Zielone', blue: 'Niebieskie', purple: 'Fioletowe', pink: 'Różowe',
};
type Style = 'fg' | 'bg' | 'u';
const color = (value: string) => Object.hasOwn(inkColors, value) ? value : '';
const style = (attrs?: Attrs | null) => ({
  u: attrs?.u === '1' ? '1' : '',
  fg: color(attrs?.fg),
  bg: color(attrs?.bg),
});

export const textStyle = $markSchema('notesStyle', () => ({
  attrs: { u: { default: '' }, fg: { default: '' }, bg: { default: '' } },
  parseDOM: [
    { tag: 'u', getAttrs: () => ({ u: '1' }) },
    { tag: 'mark', getAttrs: () => ({ bg: 'amber' }) },
    { tag: 'span[data-notes-style]', getAttrs: el => style(el.dataset) },
  ],
  toDOM: mark => {
    const { fg, bg, u } = style(mark.attrs);
    return ['span', { 'data-notes-style': '', 'data-fg': fg, 'data-bg': bg, 'data-u': u,
      style: (fg ? '--ink:var(--tone-' + fg + ');' : '') + (bg ? '--wash:var(--tone-' + bg + ')' : '') }, 0];
  },
  parseMarkdown: {
    match: node => node.type === 'textDirective' && node.name === 'notesStyle',
    runner(state, node, type) {
      state.openMark(type, style(node.attributes as Attrs));
      state.next(node.children);
      state.closeMark(type);
    },
  },
  toMarkdown: {
    match: mark => mark.type.name === 'notesStyle',
    runner(state, mark) {
      const attributes = Object.fromEntries(Object.entries(style(mark.attrs)).filter(([, value]) => value));
      state.withMark(mark, 'textDirective', undefined, { name: 'notesStyle', attributes });
    },
  },
}));

export function currentStyle(state: EditorState) {
  const { $from, empty } = state.selection;
  return style(state.schema.marks.notesStyle?.isInSet(empty ? state.storedMarks ?? $from.marks()
    : $from.nodeAfter?.marks ?? $from.marks())?.attrs);
}

export function changeStyle(view: EditorView, key: Style, value: string) {
  const { selection, schema, tr, doc, storedMarks } = view.state;
  const type = schema.marks.notesStyle;
  if (!type || !view.editable) return;
  const { from, to, $from, empty } = selection;
  function changed(attrs?: Attrs) {
    const next = style({ ...attrs, [key]: value });
    return next.u || next.fg || next.bg ? type!.create(next) : null;
  }
  if (empty) {
    if (!$from.parent.type.allowsMarkType(type)) return;
    const mark = changed(type.isInSet(storedMarks ?? $from.marks())?.attrs);
    if (mark) tr.addStoredMark(mark);
    else tr.removeStoredMark(type);
  } else {
    // Update each run independently so a highlight preserves mixed text colours and underline.
    doc.nodesBetween(from, to, (node, at, parent) => {
      if (!node.isText || !parent?.type.allowsMarkType(type)) return;
      const start = Math.max(from, at), end = Math.min(to, at + node.nodeSize);
      const mark = changed(type.isInSet(node.marks)?.attrs);
      if (mark) tr.addMark(start, end, mark);
      else tr.removeMark(start, end, type);
    });
  }
  view.dispatch(tr);
}

export function clearStyles(view: EditorView) {
  const { schema, tr, selection: { from, to } } = view.state;
  for (const name of ['strong', 'emphasis', 'strike_through', 'inlineCode', 'notesStyle']) {
    const type = schema.marks[name];
    if (!type) continue;
    if (from === to) tr.removeStoredMark(type);
    else tr.removeMark(from, to, type);
  }
  view.dispatch(tr);
}

export function toggleStyle(view: EditorView, name: string) {
  if (!view.editable) return false;
  if (name === 'underline') changeStyle(view, 'u', currentStyle(view.state).u ? '' : '1');
  else if (name === 'clear') clearStyles(view);
  else {
    const type = view.state.schema.marks[name];
    return !!type && toggleMark(type)(view.state, view.dispatch);
  }
  return true;
}

export const markCommand = (name: string) => (ctx: Ctx) => toggleStyle(ctx.get(editorViewCtx), name);

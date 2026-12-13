import { createElement, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { destroyTools, setBlockAttribute, showTools, toolButton } from './blockTools';
import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { wrapIn } from '@milkdown/kit/prose/commands';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import { NodeSelection, Selection } from '@milkdown/kit/prose/state';
import type { EditorView, NodeViewConstructor } from '@milkdown/kit/prose/view';
import { $inputRule, $nodeSchema, $remark, $view } from '@milkdown/kit/utils';
import './callouts.css';

export const calloutColors = {
  neutral: 'Neutralne', green: 'Zielone', yellow: 'Żółte', orange: 'Pomarańczowe', red: 'Czerwone',
  blue: 'Niebieskie', purple: 'Fioletowe', grey: 'Szare',
} as const;
export type CalloutColor = keyof typeof calloutColors;
export const calloutPalette = Object.entries(calloutColors) as [CalloutColor, string][];
const name = 'note_callout';
const validColor = (value: string): value is CalloutColor => Object.hasOwn(calloutColors, value);
const emoji = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)*)$/u;
const cleanIcon = (value: string) => value.length <= 64 && emoji.test(value) ? value : '';
type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[] };

// Store a readable blockquote so earlier clients can still open and edit the note.
const calloutMarkdown = $remark('notesCalloutMarkdown', () => () => tree => {
  function visit(node: MarkdownNode) {
    if (node.type === 'blockquote') {
      const first = node.children?.[0];
      const text = first?.type === 'paragraph' && first.children?.length === 1 ? first.children[0] : null;
      const found = text?.type === 'text' ? /^\[!CALLOUT ([a-z]+)\](?: (\S+))?$/.exec(text.value ?? '') : null;
      if (found && validColor(found[1]!) && (!found[2] || cleanIcon(found[2]))) {
        Object.assign(node, { type: name, attributes: { color: found[1], icon: found[2] ?? '' }, children: node.children?.slice(1) });
      }
    }
    node.children?.forEach(visit);
  }
  visit(tree);
});

const callout = $nodeSchema(name, () => ({
  group: 'block', content: 'block+', defining: true,
  attrs: { color: { default: 'neutral', validate: 'string' }, icon: { default: '', validate: 'string' } },
  parseDOM: [{
    tag: 'div[data-note-callout]', contentElement: '.callout-content',
    getAttrs: element => {
      const color = element.getAttribute('data-color') ?? '';
      return { color: validColor(color) ? color : 'neutral', icon: cleanIcon(element.getAttribute('data-icon') ?? '') };
    },
  }],
  toDOM: node => {
    const { color, icon } = node.attrs;
    const content = ['div', { class: 'callout-content' }, 0] as const;
    const attrs = { class: 'note-callout', 'data-note-callout': '', 'data-color': color, 'data-icon': icon };
    return icon ? ['div', attrs, ['span', { class: 'callout-icon', contenteditable: 'false' }, icon], content]
      : ['div', attrs, content];
  },
  parseMarkdown: {
    match: node => node.type === name,
    runner: (state, node, type) => {
      const { color, icon } = node.attributes as { color: string; icon: string };
      state.openNode(type, { color, icon });
      if (node.children?.length) state.next(node.children);
      else state.addNode(state.schema.nodes.paragraph!);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: node => node.type.name === name,
    runner: (state, node) => {
      const { color, icon } = node.attrs;
      const value = `[!CALLOUT ${color}]${icon ? ` ${icon}` : ''}`;
      state.openNode('blockquote').addNode('paragraph', [{ type: 'text', value }]).next(node.content).closeNode();
    },
  },
}));

const calloutIcon = $inputRule(() => new InputRule(/^(\S+) $/u, (state, match, start, end) => {
  const icon = cleanIcon(match[1] ?? '');
  const pos = state.doc.resolve(start);
  if (!icon || pos.parentOffset !== 0 || pos.depth < 2 || pos.index(-1) !== 0 || pos.node(-1).type.name !== name) return null;
  return state.tr.setNodeAttribute(pos.before(-1), 'icon', icon).delete(start, end);
}, { inCodeMark: false }));

export function setCallout(ctx: Ctx, color: CalloutColor) {
  const view = ctx.get(editorViewCtx);
  const { state, dispatch } = view;
  const type = callout.type(ctx);
  const { selection } = state;
  let position = selection instanceof NodeSelection && selection.node.type === type ? selection.from : undefined;
  for (let depth = selection.$from.depth; position === undefined && depth > 0; depth--) {
    if (selection.$from.node(depth).type === type && selection.to < selection.$from.after(depth)) position = selection.$from.before(depth);
  }
  if (position === undefined) wrapIn(type, { color })(state, dispatch);
  else if (state.doc.nodeAt(position)?.attrs.color !== color) dispatch(state.tr.setNodeAttribute(position, 'color', color));
}

export function backspaceCallout(view: EditorView) {
  const { selection, tr } = view.state;
  if (!selection.empty || selection.$from.parentOffset !== 0) return false;
  const { $from } = selection;
  for (let depth = $from.depth - 1; depth > 0; depth--) {
    const block = $from.node(depth);
    if (block.type.name !== name) continue;
    const at = $from.before(depth);
    const end = at + block.nodeSize;
    if (block.content.content.every(child => child.isTextblock && !child.content.size)) {
      const position = tr.doc.resolve(at);
      const index = position.index();
      const paragraph = view.state.schema.nodes.paragraph!;
      if (position.parent.canReplace(index, index + 1)) tr.delete(at, end);
      else tr.replaceWith(at, end, paragraph.create());
      if (tr.doc.childCount === 1 && !NodeSelection.isSelectable(tr.doc.firstChild!)) tr.insert(0, paragraph.create());
      view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1)).scrollIntoView());
      return true;
    }
    if (block.attrs.icon && $from.depth === depth + 1 && $from.index(depth) === 0) {
      view.dispatch(tr.setNodeAttribute(at, 'icon', ''));
      return true;
    }
    break;
  }
  return false;
}


const EmojiPicker = lazy(() => import('./EmojiPicker'));
const calloutView = $view(callout.node, (): NodeViewConstructor => (node, view, getPos) => {
  const dom = document.createElement('div');
  dom.className = 'note-callout';
  dom.dataset.noteCallout = '';
  const contentDOM = document.createElement('div');
  contentDOM.className = 'callout-content';
  const trigger = toolButton('Opcje wyróżnienia');
  dom.append(trigger, contentDOM);
  function paint() {
    const { color, icon } = node.attrs;
    dom.dataset.color = color;
    dom.dataset.icon = icon;
    trigger.classList.toggle('callout-icon', !!icon);
    trigger.classList.toggle('reveal-block-tool', !icon);
    trigger.tabIndex = view.editable ? 0 : -1;
    trigger.firstElementChild!.setAttribute('data-mark', icon || '⋯');
  }
  paint();
  trigger.onclick = () => {
    if (!view.editable) return;
    if (trigger.hasAttribute('aria-expanded')) return destroyTools(trigger);
    const extra = document.createElement('div');
    const palette = document.createElement('div');
    palette.className = 'callout-tool-colors';
    for (const [color, label] of calloutPalette) {
      const button = toolButton(label, '');
      const swatch = document.createElement('span');
      swatch.className = 'callout-swatch';
      swatch.dataset.color = color;
      button.firstElementChild!.append(swatch);
      button.setAttribute('aria-pressed', String(color === node.attrs.color));
      button.onclick = () => setBlockAttribute(view, getPos, 'color', color);
      palette.append(button);
    }
    const picker = document.createElement('div');
    picker.className = 'callout-tool-icons';
    extra.append(palette, picker);
    const root = createRoot(picker);
    const setIcon = (value: string) => {
      const icon = cleanIcon(value.slice(6));
      if (icon) setBlockAttribute(view, getPos, 'icon', icon);
    };
    root.render(createElement(Suspense, { fallback: null }, createElement(EmojiPicker,
      { value: 'emoji:' + node.attrs.icon, onSelect: setIcon })));
    showTools(trigger, [
      { label: 'Usuń ikonę', disabled: !node.attrs.icon, run: () => setBlockAttribute(view, getPos, 'icon', '') },
      { label: 'Usuń wyróżnienie', run: () => {
        const at = getPos();
        if (at === undefined || !view.editable) return;
        const tr = view.state.tr.replaceWith(at, at + node.nodeSize, node.content);
        view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at))));
        view.focus();
      } },
    ], extra, () => root.unmount());
  };
  return {
    dom, contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      paint();
      return true;
    },
    stopEvent: e => trigger.contains(e.target as Node),
    ignoreMutation: m => m.type !== 'selection' && !contentDOM.contains(m.target),
    destroy: () => destroyTools(trigger),
  };
});

export const calloutPlugins = [calloutMarkdown, callout, calloutIcon, calloutView].flat();

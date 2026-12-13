import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model';
import { Selection } from '@milkdown/kit/prose/state';
import type { NodeViewConstructor } from '@milkdown/kit/prose/view';
import { $nodeSchema, $view } from '@milkdown/kit/utils';
import { destroyTools, setBlockAttribute, showTools, toolButton } from './blockTools';
import { headingTools } from './headingTools';
import { listToolPlugins } from './listTools';
import { simpleTablePlugins } from './simpleTable';
import { t } from './language';
import './writingBlocks.css';

export { insertSimpleTable, pasteTable } from './simpleTable';

const boundedRatio = (value: number) => Number.isFinite(value) ? Math.min(72, Math.max(28, Math.round(value))) : 50;
const column = $nodeSchema('note_column', () => ({
  content: 'block+', isolating: true, defining: true,
  parseDOM: [{ tag: 'div[data-note-column]' }],
  toDOM: () => ['div', { class: 'note-column', 'data-note-column': '' }, 0],
  parseMarkdown: {
    match: node => node.type === 'containerDirective' && node.name === 'column',
    runner: (state, node, type) => {
      state.openNode(type);
      if (node.children?.length) state.next(node.children);
      else state.addNode(state.schema.nodes.paragraph!);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: node => node.type.name === 'note_column',
    runner: (state, node) => {
      state.openNode('containerDirective', undefined, { name: 'column' }).next(node.content).closeNode();
    },
  },
}));

const columns = $nodeSchema('note_columns', () => ({
  group: 'block', content: 'note_column note_column', defining: true,
  attrs: { split: { default: 50, validate: 'number' } },
  parseDOM: [{ tag: 'div[data-note-columns]', getAttrs: dom => ({ split: boundedRatio(Number(dom.dataset.noteColumns)) }) }],
  toDOM: node => ['div', { 'data-note-columns': node.attrs.split }, 0],
  parseMarkdown: {
    match: node => node.type === 'containerDirective' && node.name === 'columns',
    runner: (state, node, type) => {
      const blocks = node.children ?? [];
      if (blocks.length !== 2 || blocks.some(block => block.name !== 'column')) {
        for (const block of blocks) state.next(block.name === 'column' ? block.children ?? [] : [block]);
        return;
      }
      const attrs = node.attributes as Record<string, string> | undefined;
      state.openNode(type, { split: boundedRatio(Number(attrs?.split)) }).next(blocks).closeNode();
    },
  },
  toMarkdown: {
    match: node => node.type.name === 'note_columns',
    runner: (state, node) => {
      const attributes: Record<string, string> = node.attrs.split === 50 ? {} : { split: String(node.attrs.split) };
      state.openNode('containerDirective', undefined, { name: 'columns', attributes }).next(node.content).closeNode();
    },
  },
}));

const columnsView = $view(columns.node, (): NodeViewConstructor => (node, view, getPos) => {
  const dom = document.createElement('div');
  dom.className = 'note-columns';
  const contentDOM = document.createElement('div');
  contentDOM.className = 'note-columns-track';
  const options = toolButton('Opcje kolumn');
  options.dataset.editTool = '';
  options.classList.add('reveal-block-tool');
  const divider = document.createElement('div');
  divider.className = 'note-columns-divider';
  divider.contentEditable = 'false';
  divider.dataset.editTool = '';
  divider.tabIndex = 0;
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-orientation', 'vertical');
  divider.setAttribute('aria-valuemin', '28');
  divider.setAttribute('aria-valuemax', '72');
  divider.setAttribute('aria-label', t('Szerokość lewej kolumny'));
  dom.append(contentDOM, divider, options);
  function paint(value: number) {
    dom.style.setProperty('--first', value + '%');
    divider.setAttribute('aria-valuenow', String(value));
  }
  paint(node.attrs.split);
  function commit(value: number) {
    if (value !== node.attrs.split) setBlockAttribute(view, getPos, 'split', value);
  }
  divider.onkeydown = event => {
    if (!view.editable || !['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
    event.preventDefault();
    commit(event.key === 'Home' ? 50 : boundedRatio(node.attrs.split + (event.key === 'ArrowLeft' ? -2 : 2)));
  };
  divider.ondblclick = () => commit(50);
  divider.onpointerdown = event => {
    if (event.button || !view.editable) return;
    event.preventDefault();
    event.stopPropagation();
    divider.setPointerCapture(event.pointerId);
    const box = dom.getBoundingClientRect();
    let value = node.attrs.split;
    const move = (e: PointerEvent) => {
      value = boundedRatio((e.clientX - box.left) * 100 / box.width);
      paint(value);
    };
    const stop = (e: PointerEvent) => {
      divider.removeEventListener('pointermove', move);
      divider.removeEventListener('pointerup', stop);
      divider.removeEventListener('pointercancel', stop);
      if (e.type === 'pointerup') commit(value);
      else paint(node.attrs.split);
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', stop);
    divider.addEventListener('pointercancel', stop);
  };
  function replace(blocks: ProseNode | Fragment) {
    const at = getPos();
    if (at === undefined || !view.editable) return;
    const tr = view.state.tr.replaceWith(at, at + node.nodeSize, blocks);
    view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(at))));
    view.focus();
  }
  options.onclick = () => showTools(options, [
    { label: 'Równe kolumny', active: node.attrs.split === 50, run: () => commit(50) },
    { label: 'Zamień kolumny', run: () => replace(node.copy(Fragment.fromArray([node.child(1), node.child(0)]))) },
    { label: 'Połącz w jedną kolumnę', run: () => replace(node.child(0).content.append(node.child(1).content)) },
  ]);
  return {
    dom, contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      paint(node.attrs.split);
      return true;
    },
    stopEvent: e => !contentDOM.contains(e.target as Node),
    ignoreMutation: m => m.type !== 'selection' && !contentDOM.contains(m.target),
    destroy: () => destroyTools(options),
  };
});

export function insertColumns(ctx: Ctx) {
  const view = ctx.get(editorViewCtx);
  const { selection, schema, tr } = view.state;
  const range = selection.$from.blockRange(selection.$to);
  if (!view.editable || !range || !range.parent.canReplaceWith(range.startIndex, range.endIndex, columns.type(ctx))) return false;
  const blocks = range.parent.content.content.slice(range.startIndex, range.endIndex);
  const middle = Math.ceil(blocks.length / 2);
  const make = (items: readonly ProseNode[]) => column.type(ctx).create(null, items.length ? items : schema.nodes.paragraph!.create());
  const left = make(blocks.slice(0, middle));
  const right = make(blocks.slice(middle));
  tr.replaceWith(range.start, range.end, columns.type(ctx).create(null, [left, right]));
  const focus = range.start + 1 + (blocks.length === 1 && left.textContent ? left.nodeSize : 0);
  view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(focus))).scrollIntoView());
  view.focus();
  return true;
}

export const writingBlockPlugins = [headingTools, ...listToolPlugins, ...simpleTablePlugins, ...column, ...columns, columnsView];

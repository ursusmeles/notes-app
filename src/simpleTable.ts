import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx';
import { tableSchema } from '@milkdown/kit/preset/gfm';
import type { Node as ProseNode, Schema } from '@milkdown/kit/prose/model';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView, type NodeViewConstructor } from '@milkdown/kit/prose/view';
import { $prose, $view } from '@milkdown/kit/utils';
import { destroyTools, setBlockAttribute, showTools, toolButton, type ToolAction } from './blockTools';
import { isPlainPaste } from './plainPaste';
import { t } from './language';

const minWidth = 72;
const maxWidth = 1200;
const clampWidth = (width: number) => Math.round(Math.max(minWidth, Math.min(maxWidth, width)));
const cellWidths = (node: ProseNode): number[] => node.attrs.widths
  ? node.attrs.widths.split(',').map((w: string) => Number(w) > 0 ? clampWidth(Number(w)) : 0) : [];

// Keep ordinary tables plain GFM. Only wrap tables with layout overrides.
const tableLayout: MilkdownPlugin = ctx => {
  ctx.update(tableSchema.key, base => context => {
    const schema = base(context);
    return {
      ...schema,
      content: 'table_header_row table_row*',
      attrs: {
        ...schema.attrs,
        widths: { default: '', validate: 'string' },
        header: { default: true, validate: 'boolean' },
        column: { default: false, validate: 'boolean' },
      },
      parseMarkdown: {
        match: node => node.type === 'table' || (node.type === 'containerDirective' && node.name === 'table'),
        runner: (state, node, type) => {
          const table = node.type === 'table' ? node : node.children?.[0];
          if (table?.type !== 'table') return state.next(node.children ?? []);
          const attrs = node.attributes as Record<string, string> | undefined;
          state.openNode(type, { widths: attrs?.widths ?? '', header: attrs?.header !== 'false', column: attrs?.column === 'true' });
          const children = table.children ?? [];
          state.next(children.map((row, i) => ({ ...row, align: table.align, isHeader: i === 0 })));
          state.closeNode();
          if (node.type !== 'table') state.next(node.children?.slice(1) ?? []);
        },
      },
      toMarkdown: {
        ...schema.toMarkdown,
        runner: (state, node) => {
          const { widths, header, column } = node.attrs;
          const attributes: Record<string, string> = {};
          if (widths) attributes.widths = widths;
          if (!header) attributes.header = 'false';
          if (column) attributes.column = 'true';
          const custom = !!Object.keys(attributes).length;
          if (custom) state.openNode('containerDirective', undefined, { name: 'table', attributes });
          schema.toMarkdown.runner(state, node);
          if (custom) state.closeNode();
        },
      },
    };
  });
  return () => {};
};

type Grid = (ProseNode | string)[][];
type Position = { at: number; node: ProseNode; row: number; col: number };

function currentTable(view: EditorView): Position | undefined {
  const pos = view.state.selection.$from;
  for (let d = pos.depth; d > 0; d--) {
    const node = pos.node(d);
    if (node.type.name === 'table' && d < pos.depth) {
      const row = Math.min(pos.index(d), node.childCount - 1);
      const col = Math.min(pos.index(d + 1), node.child(row).childCount - 1);
      if (row >= 0 && col >= 0) return { at: pos.before(d), node, row, col };
    }
  }
}

function gridFor(table: ProseNode): Grid {
  return table.content.content.map(row => [...row.content.content]);
}

// A GFM table always has a structural header even when its visual styling is off.
// Keep full paragraph nodes (including links and marks) across shape changes.
function tableFor(schema: Schema, grid: Grid, attrs?: ProseNode['attrs']) {
  const width = grid.reduce((n, row) => Math.max(n, row.length), 1);
  const rows = grid.map((row, r) => {
    const type = schema.nodes[r ? 'table_cell' : 'table_header']!;
    const cells = Array.from({ length: width }, (_, c) => {
      const cell = row[c] ?? '';
      if (typeof cell !== 'string') return type.create(cell.attrs, cell.content);
      const paragraph = schema.nodes.paragraph!.create(null, cell ? schema.text(cell) : null);
      const first = grid[0]?.[c];
      return type.create({ alignment: typeof first === 'object' ? first.attrs.alignment : null }, paragraph);
    });
    return schema.nodes[r ? 'table_row' : 'table_header_row']!.create(null, cells);
  });
  return schema.nodes.table!.create(attrs, rows);
}

function cellPos({ at, node, row, col }: Position) {
  let pos = at + 4; // table → row → cell → paragraph
  for (let r = 0; r < row; r++) pos += node.child(r).nodeSize;
  for (let c = 0; c < col; c++) pos += node.child(row).child(c).nodeSize;
  return pos;
}

function applyGrid(view: EditorView, current: Position, grid: Grid, widths = cellWidths(current.node)) {
  if (!view.editable || view.state.doc.nodeAt(current.at) !== current.node) return;
  const { at, row, col } = current;
  const node = tableFor(view.state.schema, grid, { ...current.node.attrs, widths: widths.some(Boolean) ? widths.join(',') : '' });
  const tr = view.state.tr.replaceWith(at, at + current.node.nodeSize, node);
  const pos = cellPos({ at, node, row: Math.min(row, node.childCount - 1), col: Math.min(col, node.firstChild!.childCount - 1) });
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)).scrollIntoView());
  view.focus();
}

function insertGrid(view: EditorView, grid: Grid) {
  if (!view.editable || currentTable(view)) return false;
  const node = tableFor(view.state.schema, grid);
  const tr = view.state.tr.replaceSelectionWith(node);
  let position: number | undefined;
  tr.doc.descendants((child, at) => {
    if (child === node) position = at;
    return position === undefined && !child.isTextblock;
  });
  if (position === undefined) return false;
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, position + 4)).scrollIntoView());
  view.focus();
  return true;
}

export function insertSimpleTable(ctx: Ctx) {
  return insertGrid(ctx.get(editorViewCtx), [['', '', ''], [], []]);
}

function clipboardGrid(data: DataTransfer): string[][] | undefined {
  const html = data.getData('text/html');
  if (/<table[\s>]/i.test(html)) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const table = template.content.querySelector('table');
    // Mixed paste (a report, several tables, or our own rich selection) belongs
    // to the normal sanitised ProseMirror paste path. Never drop adjacent prose.
    if (table) {
      if (template.content.querySelectorAll('table').length !== 1 || template.content.querySelector('[data-pm-slice]')) return;
      table.remove();
      template.content.querySelectorAll('style, script, meta, title').forEach(element => element.remove());
      if (template.content.textContent?.trim() || template.content.querySelector('img, video, audio, hr')) return;
    }
    if (table?.rows.length) {
      return Array.from(table.rows, row => Array.from(row.cells, cell => (cell.textContent ?? '').replace(/[\n\r]+/g, ' ')));
    }
  }
  const text = data.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (!text.includes('\t')) return;
  const rows = text.split('\n').map(line => line.split('\t'));
  if (!rows.every(row => row.length === rows[0]!.length)) return;
  return rows;
}

export function pasteTable(view: EditorView, event: ClipboardEvent) {
  if (!view.editable || !event.clipboardData || view.state.selection.$from.parent.type.spec.code || isPlainPaste(view)) return false;
  const values = clipboardGrid(event.clipboardData);
  if (!values?.length) return false;
  // Avoid turning a small, ragged clipboard into an enormous rectangular document.
  const width = values.reduce((n, row) => Math.max(n, row.length), 0);
  const pos = currentTable(view);
  if (!width || (width + (pos?.col ?? 0)) * (values.length + (pos?.row ?? 0)) > 25000) return false;
  if (!pos) return insertGrid(view, values);
  const grid = gridFor(pos.node);
  values.forEach((row, r) => {
    const target = grid[pos.row + r] ??= [];
    row.forEach((value, c) => { target[pos.col + c] = value; });
  });
  applyGrid(view, pos, grid);
  return true;
}

function navigateTable(view: EditorView, event: KeyboardEvent) {
  if (!view.editable || event.key !== 'Tab' || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return false;
  const pos = currentTable(view);
  if (!pos) return false;
  const count = pos.node.child(0).childCount;
  if (event.shiftKey && pos.row === 0 && pos.col === 0) return false;
  const index = pos.row * count + pos.col + (event.shiftKey ? -1 : 1);
  pos.row = Math.floor(index / count);
  pos.col = index % count;
  if (pos.row >= pos.node.childCount) {
    applyGrid(view, pos, [...gridFor(pos.node), []]);
  } else {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, cellPos(pos))).scrollIntoView());
  }
  event.preventDefault();
  return true;
}

function tableActions(view: EditorView, pos: Position): ToolAction[] {
  const { node, at, row, col } = pos;
  const grid = gridFor(node);
  const saved = cellWidths(node);
  const widths = Array.from({ length: node.firstChild!.childCount }, (_, i) => saved[i] ?? 0);
  const change = (axis: 'row' | 'col', action: 'insert' | 'delete' | 'move', offset = 0) => {
    const index = pos[axis];
    function update<T>(items: T[], placeholder: T) {
      if (action === 'insert') items.splice(index + offset, 0, placeholder);
      else if (action === 'delete') items.splice(index, 1);
      else items.splice(index + offset, 0, items.splice(index, 1)[0]!);
    }
    if (axis === 'row') update(grid, []);
    else {
      update(widths, 0);
      grid.forEach(cells => update(cells, ''));
    }
    applyGrid(view, { ...pos, [axis]: index + offset }, grid, widths);
  };
  const toggle = (key: string) => () => setBlockAttribute(view, () => at, key, !node.attrs[key]);
  return [
    { label: 'Wiersz nagłówka', active: node.attrs.header, run: toggle('header') },
    { label: 'Kolumna nagłówka', active: node.attrs.column, run: toggle('column') },
    { label: 'Dodaj wiersz powyżej', group: true, run: () => change('row', 'insert') },
    { label: 'Dodaj wiersz poniżej', run: () => change('row', 'insert', 1) },
    { label: 'Przenieś wiersz wyżej', disabled: !row, run: () => change('row', 'move', -1) },
    { label: 'Przenieś wiersz niżej', disabled: row + 1 === grid.length, run: () => change('row', 'move', 1) },
    { label: 'Usuń wiersz', disabled: grid.length <= 1, run: () => change('row', 'delete') },
    { label: 'Dodaj kolumnę z lewej', group: true, run: () => change('col', 'insert') },
    { label: 'Dodaj kolumnę z prawej', run: () => change('col', 'insert', 1) },
    { label: 'Przenieś kolumnę w lewo', disabled: !col, run: () => change('col', 'move', -1) },
    { label: 'Przenieś kolumnę w prawo', disabled: col + 1 === widths.length, run: () => change('col', 'move', 1) },
    { label: 'Usuń kolumnę', disabled: widths.length === 1, run: () => change('col', 'delete') },
    { label: 'Wyrównaj szerokości', disabled: !node.attrs.widths, run: () => setBlockAttribute(view, () => at, 'widths', '') },
    { label: 'Usuń tabelę', group: true, run: () => view.dispatch(view.state.tr.delete(at, at + node.nodeSize)) },
  ];
}

const tableView = $view(tableSchema.node, (): NodeViewConstructor => (node, view, getPos) => {
  const dom = document.createElement('div');
  dom.className = 'simple-table';
  const overflow = document.createElement('div');
  const table = document.createElement('table');
  const cols = document.createElement('colgroup');
  const contentDOM = document.createElement('tbody');
  const controls = toolButton('Opcje tabeli');
  controls.dataset.editTool = '';
  controls.classList.add('reveal-block-tool');
  controls.onclick = () => {
    const at = getPos();
    if (at === undefined || !view.editable) return;
    let pos = currentTable(view);
    if (pos?.at !== at) {
      pos = { at, node, row: 0, col: 0 };
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, cellPos(pos))));
    }
    showTools(controls, tableActions(view, pos));
  };
  table.append(cols, contentDOM);
  overflow.append(table);
  dom.append(overflow, controls);
  function paint(widths = cellWidths(node)) {
    const count = node.firstChild!.childCount;
    dom.dataset.header = String(node.attrs.header);
    dom.dataset.column = String(node.attrs.column);
    while (cols.childElementCount < count) cols.append(document.createElement('col'));
    while (cols.childElementCount > count) cols.lastElementChild!.remove();
    let total = 0;
    for (let c = 0; c < count; c++) {
      const column = cols.children[c] as HTMLElement;
      column.style.width = widths[c] ? widths[c] + 'px' : '';
      total += widths[c] || minWidth;
    }
    table.style.width = '100%';
    table.style.minWidth = total + 'px';
  }
  paint();

  // Capture the pointer on the wrapper: table cells may be recreated on commit.
  const edge = (event: PointerEvent) => {
    if (!view.editable || !(event.target instanceof Element)) return;
    const cell = event.target.closest('td, th');
    if (!(cell instanceof HTMLTableCellElement)) return;
    return Math.abs(cell.getBoundingClientRect().right - event.clientX) <= (event.pointerType === 'touch' ? 12 : 5)
      ? cell.cellIndex : undefined;
  };
  dom.onpointermove = event => {
    if (!event.buttons) dom.classList.toggle('resize-column', edge(event) !== undefined);
  };
  dom.onpointerdown = event => {
    const col = edge(event);
    if (col === undefined || event.button) return;
    event.preventDefault();
    event.stopPropagation();
    dom.setPointerCapture(event.pointerId);
    const widths = Array.from(contentDOM.rows[0]!.cells, cell => Math.round(cell.getBoundingClientRect().width));
    const start = widths[col]!;
    const adjacent = col + 1;
    const adjacentStart = widths[adjacent];
    const drag = (move: PointerEvent) => {
      widths[col] = clampWidth(start + move.clientX - event.clientX);
      if (adjacentStart) widths[adjacent] = clampWidth(adjacentStart - (widths[col]! - start));
      paint(widths);
    };
    const stop = (end: PointerEvent) => {
      dom.removeEventListener('pointermove', drag);
      dom.removeEventListener('pointerup', stop);
      dom.removeEventListener('pointercancel', stop);
      if (end.type === 'pointerup' && widths[col] !== start) setBlockAttribute(view, getPos, 'widths', widths.join(','));
      else paint();
    };
    dom.addEventListener('pointermove', drag);
    dom.addEventListener('pointerup', stop);
    dom.addEventListener('pointercancel', stop);
  };
  table.setAttribute('aria-label', t('Tabela prosta'));
  return {
    dom, contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      const resize = next.attrs !== node.attrs || next.firstChild?.childCount !== node.firstChild?.childCount;
      node = next;
      if (resize) paint();
      return true;
    },
    stopEvent: event => controls.contains(event.target as Node),
    ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy: () => destroyTools(controls),
  };
});

export const simpleTablePlugins = [tableLayout, tableView,
  $prose(() => new Plugin({ props: {
    handleDOMEvents: { keydown: navigateTable },
    decorations(state) {
      const pos = state.selection.$head;
      for (let d = pos.depth; d > 0; d--) {
        const cell = pos.node(d);
        if (cell.type.name === 'table_header' || cell.type.name === 'table_cell') {
          return DecorationSet.create(state.doc, [Decoration.node(pos.before(d), pos.after(d), { class: 'active-cell' })]);
        }
      }
      return null;
    },
  } })),
];

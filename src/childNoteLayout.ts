import { t } from './language';
import { serializerCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model';
import { Selection, type Transaction } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $remark } from '@milkdown/kit/utils';
import { readDatabaseData, type Database } from './databaseModel';
import { noteTitle, type Note } from './noteModel';

const marker = 'notes-child-list';
const blockToken = '*';
const layoutType = 'child_note_layout';
const listBlockTypes = new Set(['heading', 'hr', 'toggle_section']);

// Older Notes clients can still read these blocks as ordinary quoted Markdown.
const layoutMarkdown = $remark('childNoteLayoutMarkdown', () => () => tree => {
  for (const node of tree.children ?? []) {
    if (node.type !== 'blockquote') continue;
    const header = node.children[0];
    if (header?.type !== 'code' || header.lang !== marker) continue;
    Object.assign(node, { type: layoutType, attributes: { order: header.value }, children: node.children.slice(1) });
  }
});

const layoutSchema = $nodeSchema(layoutType, () => ({
  group: 'block',
  content: '(heading | hr | toggle_section)*',
  atom: true,
  selectable: false,
  attrs: { order: { default: '', validate: 'string' } },
  toDOM: () => ['div', { hidden: '', 'aria-hidden': 'true' }],
  parseMarkdown: {
    match: node => node.type === layoutType,
    runner: (state, node, type) => {
      const attributes = node.attributes as { order?: string } | undefined;
      state.openNode(type, { order: attributes?.order ?? '' }).next(node.children ?? []).closeNode();
    },
  },
  toMarkdown: {
    match: node => node.type.name === layoutType,
    runner: (state, node) => {
      state.openNode('blockquote');
      state.addNode('code', undefined, node.attrs.order, { lang: marker });
      state.next(node.content);
      state.closeNode();
    },
  },
}));

export const childNoteLayoutPlugins = [layoutMarkdown, layoutSchema].flat();
export type ChildRow = { id: string; note: Note } | { id: string; block: ProseNode; status?: string };
export type BodyBlock = { at: number; block: ProseNode; element: HTMLElement };
export type BodyDrop = { position: number; line: number; left?: number; width?: number; container?: number; expand?: number };
export type ChildLayoutView = { editor: EditorView; doc: ProseNode; blocks: BodyBlock[] };

export function canMoveToList(block: ProseNode) { return listBlockTypes.has(block.type.name); }

function findLayout(doc: ProseNode) {
  let found: { node: ProseNode; at: number } | undefined;
  doc.forEach((node, at) => { if (!found && node.type.name === layoutType) found = { node, at }; });
  return found;
}

export function childRows(doc: ProseNode | undefined, notes: Note[]): ChildRow[] {
  const pending = new Map(notes.map(note => [note.id, note]));
  const rows: ChildRow[] = [];
  const layout = doc && findLayout(doc)?.node;
  let index = 0;
  for (const token of (layout?.attrs.order as string || '').split(',')) {
    if ((token === blockToken || token.startsWith('*:')) && layout && index < layout.childCount) {
      rows.push({ id: 'block:' + index, block: layout.child(index++), status: token.startsWith('*:') ? token.slice(2) : undefined });
    } else {
      const note = pending.get(token);
      if (note) rows.push({ id: 'note:' + token, note });
      pending.delete(token);
    }
  }
  while (layout && index < layout.childCount) rows.push({ id: 'block:' + index, block: layout.child(index++) });
  for (const note of pending.values()) rows.push({ id: 'note:' + note.id, note });
  return rows;
}

export function childStatusRows(editor: EditorView, notes: Note[], database: Database, groupBy?: string): ChildRow[] | undefined {
  const statuses = database.properties.filter(property => property.type === 'status');
  const property = statuses.find(status => status.id === groupBy) ?? statuses[0];
  if (!property?.options?.length) return;
  const previous = childRows(editor.state.doc, notes);
  const custom = new Map<string, ChildRow[]>();
  const linked: { row: ChildRow & { note: Note }; status: unknown }[] = [];
  let anchor = '';
  for (const row of previous.slice().reverse()) {
    if ('note' in row) {
      anchor = row.note.id;
      linked.push({ row, status: readDatabaseData(row.note).values?.[property.id] });
    } else if (!row.status) {
      const before = custom.get(anchor) ?? [];
      before.unshift(row);
      custom.set(anchor, before);
    }
  }
  linked.reverse();
  const known = new Set(property.options.map(option => option.id));
  const heading = editor.state.schema.nodes.heading!;
  const label = (id: string, title: string): ChildRow => ({
    id: 'status:' + id, status: id, block: heading.create({ level: 2 }, heading.schema.text(title || t("Bez tytułu"))),
  });
  const emit = ({ row }: typeof linked[number]) => [...(custom.get(row.note.id) ?? []), row];
  const result = property.options.flatMap(option => [
    label(option.id, option.label),
    ...linked.filter(entry => entry.status === option.id).flatMap(emit),
  ]);
  const unassigned = linked.filter(entry => typeof entry.status !== 'string' || !known.has(entry.status));
  if (unassigned.length) result.push(label('unknown', t("Brak statusu")), ...unassigned.flatMap(emit));
  return [...result, ...(custom.get('') ?? [])];
}

export function blockLabel(block: ProseNode) {
  const heading = block.type.name === 'toggle_section' ? block.firstChild : block;
  return block.type.name === 'hr' ? t("Separator") : heading?.textContent.trim().slice(0, 100) || t("Blok notatki");
}

export function isDropContainer(node: ProseNode) {
  return node.type.name === 'toggle_section' || node.type.name === 'note_callout' || node.type.name === 'note_column';
}

const mountedBlocks = new WeakMap<ProseNode, HTMLElement>();

export function readChildLayoutView(editor: EditorView): ChildLayoutView {
  const { doc } = editor.state;
  let blocks: BodyBlock[] | undefined;
  return { editor, doc, get blocks() {
    // Resolve the drag targets only during pointer interactions, never while
    // typing. A view from an earlier frame no longer owns these DOM offsets.
    if (editor.isDestroyed || editor.state.doc !== doc) return [];
    return blocks ??= mountedBodyBlocks(editor);
  } };
}

function mountedBodyBlocks(editor: EditorView) {
  const { doc } = editor.state;
  const blocks: BodyBlock[] = [];
  doc.descendants((block, at, parent, index) => {
    if (block.isInline || block.type.name === layoutType ||
        block.type.name === 'list_item' && parent?.attrs.hide && block.attrs.checked ||
        parent?.type.name === 'toggle_section' && (index === 0 || parent.attrs.collapsed)) return false;
    if (parent !== doc && !(parent && isDropContainer(parent)) && block.type.name !== 'list_item' && !canMoveToList(block)) return;
    const cached = mountedBlocks.get(block);
    // ProseMirror may reuse nodes in multiple positions. Verify their current slot.
    const element = cached && parent === doc && editor.dom.children[index] === cached ? cached : editor.nodeDOM(at);
    if (element instanceof HTMLElement) {
      if (parent === doc) mountedBlocks.set(block, element);
      blocks.push({ at, block, element });
    }
    if (block.isTextblock) return false;
  });
  return blocks;
}

function updateLayout(tr: Transaction, editor: EditorView, rows: ChildRow[]) {
  const existing = findLayout(tr.doc);
  const blocks = rows.flatMap(row => 'block' in row ? [row.block] : []);
  const order = rows.map(row => 'note' in row ? row.note.id : row.status ? '*:' + row.status : blockToken).join(',');
  if (order) {
    const layout = editor.state.schema.nodes[layoutType]!.create({ order }, blocks);
    if (existing) tr.replaceWith(existing.at, existing.at + existing.node.nodeSize, layout);
    else tr.insert(tr.doc.content.size, layout);
  } else if (existing) {
    tr.delete(existing.at, existing.at + existing.node.nodeSize);
  }
  if (tr.doc.childCount === 1 && tr.doc.firstChild?.type.name === layoutType) {
    tr.insert(0, editor.state.schema.nodes.paragraph!.create());
    tr.setSelection(Selection.atStart(tr.doc));
  }
  return tr;
}

export function removeBlockRange(tr: Transaction, from: number, to: number) {
  const start = tr.doc.resolve(from);
  if (start.parent.canReplace(start.index(), tr.doc.resolve(to).index())) tr.delete(from, to);
  else tr.replaceWith(from, to, tr.doc.type.schema.nodes.paragraph!.create());
}

export function moveChildRows(editor: EditorView, rows: ChildRow[], source?: BodyBlock) {
  const tr = editor.state.tr;
  if (source) {
    if (tr.doc.nodeAt(source.at) !== source.block) return;
    removeBlockRange(tr, source.at, source.at + source.block.nodeSize);
  }
  editor.dispatch(updateLayout(tr, editor, rows));
}

export function expandDropTarget(tr: Transaction, at: number | undefined) {
  if (at === undefined) return;
  const mapped = tr.mapping.map(at);
  const toggle = tr.doc.nodeAt(mapped);
  if (toggle?.type.name === 'toggle_section' && toggle.attrs.collapsed) tr.setNodeAttribute(mapped, 'collapsed', false);
}

export function moveBodyBlock(editor: EditorView, source: BodyBlock, { position: at, expand }: BodyDrop) {
  if (editor.state.doc.nodeAt(source.at) !== source.block || at >= source.at && at <= source.at + source.block.nodeSize) return;
  const tr = editor.state.tr;
  removeBlockRange(tr, source.at, source.at + source.block.nodeSize);
  const position = tr.mapping.map(at, -1);
  const target = tr.doc.resolve(position);
  if (!target.parent.canReplaceWith(target.index(), target.index(), source.block.type, source.block.marks)) return;
  tr.insert(position, source.block);
  expandDropTarget(tr, expand);
  editor.dispatch(tr);
}

export function restoreChildBlock(editor: EditorView, rows: ChildRow[], block: ProseNode, at: number, expand?: number) {
  const tr = updateLayout(editor.state.tr, editor, rows);
  const position = tr.mapping.map(at, -1);
  const target = tr.doc.resolve(position);
  if (!target.parent.canReplaceWith(target.index(), target.index(), block.type, block.marks)) return;
  tr.insert(position, block);
  expandDropTarget(tr, expand);
  editor.dispatch(tr);
}

export function bodyDropPoint(editor: EditorView, y: number, x?: number): BodyDrop {
  function inside(parent: ProseNode, start: number, bounds: DOMRect, container?: number): BodyDrop {
    const toggle = parent.type.name === 'toggle_section';
    const left = container === undefined ? undefined : bounds.left;
    if (toggle && parent.attrs.collapsed) {
      return { position: start + parent.content.size, line: bounds.bottom, left, container, expand: container };
    }

    let point: BodyDrop = { position: start, line: bounds.top, left, container };
    let found = false;
    parent.forEach((node, offset, index) => {
      if (found || node.type.name === layoutType || toggle && index === 0) return;
      const at = start + offset;
      const element = editor.nodeDOM(at);
      if (!(element instanceof HTMLElement)) return;
      const rect = element.getBoundingClientRect();
      if (!rect.height || !rect.width) return;
      const edge = Math.min(6, rect.height / 4);
      // The top and bottom edges still accept drops alongside the container.
      if (node.type.name === 'note_columns' && y > rect.top + edge && y < rect.bottom - edge) {
        const first = element.querySelector('.note-column')?.getBoundingClientRect();
        const second = element.querySelector('.note-column + .note-column')?.getBoundingClientRect();
        if (!first || !second) return;
        const right = second.top >= first.bottom ? y > (first.bottom + second.top) / 2
          : x !== undefined && x > (first.right + second.left) / 2;
        const box = right ? second : first;
        const position = at + 1 + (right ? node.child(0).nodeSize : 0);
        point = inside(node.child(right ? 1 : 0), position + 1, box, position);
        point.width ??= box.right - (point.left ?? box.left);
        found = true;
      } else if (isDropContainer(node) && y > rect.top + edge && y < rect.bottom - edge) {
        const content = element.querySelector(':scope > .toggle-content, :scope > .callout-content');
        point = inside(node, at + 1, content?.getBoundingClientRect() ?? rect, at);
        found = true;
      } else if (y < rect.top + rect.height / 2) {
        point = { position: at, line: rect.top, left, container };
        found = true;
      } else {
        point = { position: at + node.nodeSize, line: rect.bottom, left, container };
      }
    });
    return point;
  }
  return inside(editor.state.doc, 0, editor.dom.getBoundingClientRect());
}

export function copyChildLayout(ctx: Ctx, doc: ProseNode, notes: Note[], originalMarkdown?: string) {
  const markdown = originalMarkdown !== undefined;
  const serialize = ctx.get(serializerCtx);
  const body: ProseNode[] = [];
  doc.forEach(node => { if (node.type.name !== layoutType) body.push(node); });
  const bodyDoc = doc.copy(Fragment.fromArray(body));
  const rows = childRows(doc, notes).map(row => {
    if ('block' in row) {
      return markdown ? serialize(doc.copy(Fragment.from(row.block))).trim() :
        row.block.type.name === 'hr' ? '—' : row.block.textBetween(0, row.block.content.size, '\n\n');
    }
    const title = noteTitle(row.note).replace(/\s+/g, ' ');
    return markdown ? `[${title.replace(/[\\[\]]/g, '\\$&')}](notes://note/${row.note.id})` : title;
  });
  rows.push(markdown ? findLayout(doc) ? serialize(bodyDoc) : originalMarkdown : bodyDoc.textBetween(0, bodyDoc.content.size, '\n\n', node => {
    if (node.type.name === 'rich_link') return node.attrs.href;
    if (node.type.name === 'hardbreak' || node.type.name === 'hard_break') return '\n';
    return node.type.spec.leafText?.(node) ?? node.attrs.caption ?? node.attrs.alt ?? '';
  }));
  return rows.filter(Boolean).join('\n\n');
}

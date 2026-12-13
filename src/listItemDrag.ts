import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { expandDropTarget, isDropContainer, removeBlockRange, type BodyBlock, type BodyDrop } from './childNoteLayout';

const indent = 24;
const edgeTolerance = 8;

export function isListItem(node: ProseNode) { return node.type.name === 'list_item'; }
export function isList(node: ProseNode) { return node.type.name === 'bullet_list' || node.type.name === 'ordered_list'; }

export function formatListItem(item: ProseNode, list: ProseNode, number: number) {
  const ordered = list.type.name === 'ordered_list';
  return item.type.create({ ...item.attrs, listType: ordered ? 'ordered' : 'bullet',
    label: ordered ? number + '.' : '•',
  }, item.content, item.marks);
}

type ListDrop = { position: number; line: number; left: number; list: true; nest?: true };
type ListBox = { node: ProseNode; at: number; bounds: DOMRect };

function boundsAt(editor: EditorView, at: number) {
  const element = editor.nodeDOM(at);
  if (!(element instanceof HTMLElement)) return;
  const bounds = element.getBoundingClientRect();
  return bounds.width && bounds.height ? bounds : undefined;
}

function nestedDrop(editor: EditorView, item: ProseNode, at: number, header: DOMRect, bounds: DOMRect): ListDrop {
  let nested: { node: ProseNode; at: number } | undefined;
  item.forEach((node, offset) => { if (isList(node)) nested = { node, at: at + 1 + offset }; });
  if (nested) {
    const rect = boundsAt(editor, nested.at);
    return { position: nested.at + 1 + nested.node.content.size, line: rect?.bottom ?? bounds.bottom, left: rect?.left ?? header.left, list: true };
  }
  return { position: at + 1 + item.content.size, line: bounds.bottom, left: header.left, list: true, nest: true };
}

export function listItemDropPoint(editor: EditorView, source: BodyBlock, column: number, y: number,
  container: number | undefined, allowNesting = true): ListDrop | undefined {
  let distance = Infinity;
  let chosen: ListBox | undefined;
  const { doc } = editor.state;
  const scope = container === undefined ? doc : doc.nodeAt(container);
  const start = container === undefined ? 0 : container + 1;
  scope?.descendants((node, offset) => {
    const at = start + offset;
    if (at === source.at || node.isTextblock || isDropContainer(node)) return false;
    if (!isList(node)) return;
    const bounds = boundsAt(editor, at);
    if (!bounds || y < bounds.top - edgeTolerance || y > bounds.bottom + edgeTolerance) return false;
    const horizontal = Math.abs(column - bounds.left);
    if (horizontal < distance) {
      distance = horizontal;
      chosen = { node, at, bounds };
    }
  });
  if (!chosen) return;

  const { node, at, bounds } = chosen;
  let drop: ListDrop | undefined;
  node.forEach((item, offset) => {
    if (drop) return;
    const position = at + 1 + offset;
    const itemBounds = boundsAt(editor, position);
    if (!itemBounds || y > itemBounds.bottom) return;
    const header = boundsAt(editor, position + 1) ?? itemBounds;
    const center = header.top + header.height / 2;
    if (allowNesting && position !== source.at && column >= bounds.left + indent &&
        y >= header.top + header.height * .2 && y <= header.bottom - header.height * .2) {
      drop = nestedDrop(editor, item, position, header, itemBounds);
    } else {
      const before = y < center;
      drop = { position: before ? position : position + item.nodeSize,
        line: before ? itemBounds.top : itemBounds.bottom, left: bounds.left, list: true };
    }
  });
  return drop ?? { position: at + 1 + node.content.size, line: bounds.bottom, left: bounds.left, list: true };
}

export function moveListItem(editor: EditorView, source: BodyBlock, drop: ListDrop | BodyDrop) {
  const { doc, tr } = editor.state;
  const end = source.at + source.block.nodeSize;
  if (doc.nodeAt(source.at) !== source.block || drop.position >= source.at && drop.position <= end) return;
  const origin = doc.resolve(source.at);
  const target = doc.resolve(drop.position);
  const originalList = origin.parent;
  const intoList = 'list' in drop;
  const nest = intoList && drop.nest;
  const destinationList = intoList && !nest ? target.parent : originalList;
  if (!isList(originalList) || !isList(destinationList) || nest && !isListItem(target.parent)) return;

  const ordered = destinationList.type.name === 'ordered_list';
  const index = intoList ? target.index() : origin.index();
  const number = nest ? 1 : (destinationList.attrs.order ?? 1) + index;
  const item = formatListItem(source.block, destinationList, number);
  const insertion = nest || !intoList ? destinationList.type.create({
    ...destinationList.attrs, ...(ordered ? { order: number } : {}),
  }, item) : item;

  if (originalList.childCount === 1) {
    const start = origin.before();
    removeBlockRange(tr, start, start + originalList.nodeSize);
  } else {
    tr.delete(source.at, end);
  }

  const position = tr.mapping.map(drop.position, -1);
  const mapped = tr.doc.resolve(position);
  if (!mapped.parent.canReplaceWith(mapped.index(), mapped.index(), insertion.type, insertion.marks)) return;
  tr.insert(position, insertion);
  if (!intoList) expandDropTarget(tr, drop.expand);
  editor.dispatch(tr);
}

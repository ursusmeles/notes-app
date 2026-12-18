import type { RootContent } from 'mdast';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).freeze();
const marker = /^([-+*]|\d+[.)])(?=[ \t])/;

// A checklist with display settings wraps its list in a Markdown directive.
// Only open this specific wrapper, never a toggle or an unrelated container.
function listBlock(node?: RootContent) {
  if (node?.type === 'list') return { list: node, bottom: false };
  if (node?.type !== 'containerDirective' || node.name !== 'checklist' || node.children.length !== 1) return;
  const list = node.children[0];
  if (list?.type === 'list' && !list.ordered) return { list, bottom: node.attributes?.bottom === 'true' };
}

function isChildLayout(node: RootContent) {
  if (node.type !== 'blockquote') return false;
  const first = node.children[0];
  return first?.type === 'code' && first.lang === 'notes-child-list';
}

export function appendBlocks(previous: string, incoming: string) {
  const end = previous.trimEnd();
  if (!end) return incoming;
  const separate = end + '\n\n' + incoming;
  if (!marker.test(incoming) && !/^:{3,}checklist\b/.test(incoming)) return separate;
  const block = parser.parse(incoming).children[0];
  const source = listBlock(block)?.list;
  if (!source || !block?.position) return separate;
  const children = parser.parse(end).children;
  const target = listBlock(children.filter(node => !isChildLayout(node)).at(-1));
  if (!target || !!source.ordered !== !!target.list.ordered) return separate;
  const { list } = target;
  const task = typeof list.children.at(-1)?.checked === 'boolean';
  if ((typeof source.children[0]?.checked === 'boolean') !== task) return separate;

  const offset = list.children.at(-1)?.position?.start.offset;
  const at = list.position?.end.offset;
  const after = block.position.end.offset;
  if (offset === undefined || at === undefined || after === undefined) return separate;
  const token = marker.exec(end.slice(offset))?.[1];
  if (!token) return separate;

  // Insert inside the destination wrapper. Keep nested content with its item
  // and any following non-list blocks outside the closing fence.
  const beforeDone: string[] = [];
  const append: string[] = [];
  for (const [i, item] of source.children.entries()) {
    const start = item.position?.start.offset;
    const stop = item.position?.end.offset;
    if (start === undefined || stop === undefined) return separate;
    const prefix = source.ordered ? String((list.start ?? 1) + list.children.length + i) + token.at(-1) : token;
    const row = incoming.slice(start, stop).replace(marker, prefix);
    (target.bottom && !item.checked ? beforeDone : append).push(row);
  }
  const done = list.children.find(item => item.checked)?.position?.start.offset;
  let result = end.slice(0, at);
  if (beforeDone.length) {
    if (done === undefined) result += '\n' + beforeDone.join('\n');
    else result = result.slice(0, done) + beforeDone.join('\n') + '\n' + result.slice(done);
  }
  if (append.length) result += '\n' + append.join('\n');
  return result + end.slice(at) + incoming.slice(after);
}

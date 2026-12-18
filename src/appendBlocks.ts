import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const parser = unified().use(remarkParse).use(remarkGfm).freeze();
const marker = /^([ \t]*)([-+*]|\d+[.)])(?=[ \t])/;

// Only rewrite the markers of the incoming top-level items. This keeps the
// destination byte-for-byte intact, including embedded Notes blocks.
export function appendBlocks(previous: string, incoming: string) {
  const end = previous.trimEnd();
  if (!end) return incoming;
  const separate = end + '\n\n' + incoming;
  if (!marker.test(incoming)) return separate;
  const last = parser.parse(end).children.at(-1);
  const first = parser.parse(incoming).children[0];
  if (last?.type !== 'list' || first?.type !== 'list' || !!first.ordered !== !!last.ordered) return separate;
  const task = typeof last.children.at(-1)?.checked === 'boolean';
  if ((typeof first.children[0]?.checked === 'boolean') !== task) return separate;
  const offset = last.children.at(-1)?.position?.start.offset;
  if (offset === undefined) return separate;
  const token = marker.exec(end.slice(offset))?.[2];
  if (!token) return separate;
  let addition = incoming;
  for (let i = first.children.length - 1; i >= 0; i--) {
    const start = first.children[i]?.position?.start.offset;
    if (start === undefined) return separate;
    const prefix = first.ordered ? String((last.start ?? 1) + last.children.length + i) + token.at(-1) : token;
    addition = addition.slice(0, start) + addition.slice(start).replace(marker, (_, indent) => indent + prefix);
  }
  return end + '\n' + addition;
}

import { pageLinkId } from './noteReferences';
import type { Entry, Heading, Task } from './searchCache';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { literalMarkdownDirectives } from './literalMarkdownDirectives';
import { searchQuery } from './searchText';

type SearchNode = { type: string; checked?: boolean | null; depth?: number; url?: string;
  position?: { start: { offset?: number } }; children?: SearchNode[]; value?: string; alt?: string | null; lang?: string | null };

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).use(literalMarkdownDirectives).freeze();
const inlineContainers = new Set(['paragraph', 'textDirective', 'heading', 'tableCell', 'emphasis', 'strong', 'delete', 'link', 'linkReference']);
const imageData = /data:image\/[a-z+.-]+;base64,[a-z0-9+_/=-]+/gi;
const calloutMarker = /(^|\n)[ \t]*\[!CALLOUT [a-z]+\](?:[ \t]+\p{Extended_Pictographic}\S*)?[ \t]*/giu;
const admonitionMarker = /(^|\n)[ \t]*\[![\p{L}][\p{L}\p{N} _-]*\][ \t]*/gu;

function plainText(node: SearchNode): string {
  if (node.type === 'html' || (node.type === 'code' && node.lang === 'notes-child-list')) return '';
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? '';
  if (node.type === 'break') return ' ';
  if (node.type === 'text') return (node.value ?? '').replace(calloutMarker, '$1').replace(admonitionMarker, '$1');
  return node.value ?? node.children?.map(plainText).join(inlineContainers.has(node.type) ? '' : ' ') ?? '';
}


export function indexMarkdown({ id, updatedAt, markdown }: {id: string; updatedAt: number; markdown: string}): Entry {
  const tasks: Task[] = [];
  const headings: Heading[] = [];
  const links: NonNullable<Entry['links']> = [];
  // Avoid feeding megabytes of image bytes to remark. Keep an offset map for edits.
  const gaps: {at: number; length: number}[] = [];
  let removed = 0;
  const source = markdown.replace(imageData, (data, pos) => {
    gaps.push({at: pos - removed, length: data.length});
    removed += data.length;
    return '';
  });
  function visit(node: SearchNode, parent?: SearchNode) {
    if (node.type === 'heading') {
      const title = plainText(node).trim();
      if (title) headings.push({ title, level: node.depth ?? 1 });
    }
    const target = node.type === 'link' && pageLinkId(node.url ?? '');
    if (target && !links.some(l => l.id === target)) links.push({id: target, excerpt: plainText(parent ?? node).trim().slice(0, 120)});
    if (node.type === 'listItem' && typeof node.checked === 'boolean' && node.position?.start.offset !== undefined) {
      const start = node.position.start.offset;
      const marker = /^(?:[-*+]|\d+[.)])[ \t]+\[[ xX]\]/.exec(source.slice(start, start + 48));
      if (marker) {
        const pos = start + marker[0].length - 2;
        const offset = gaps.reduce((value, gap) => gap.at <= pos ? value + gap.length : value, pos);
        tasks.push({ offset, checked: node.checked, label: plainText(node.children?.[0] ?? node).trim().slice(0, 240) });
      }
    }
    node.children?.forEach(child => visit(child, node));
  }
  let display = source;
  try {
    const tree = parser.runSync(parser.parse(source), source);
    display = plainText(tree);
    visit(tree);
  } catch { /* Malformed Markdown remains searchable as text. */ }
  display = display.replace(/\s+/gu, ' ').trim().normalize('NFC');
  return { id, updatedAt, display, folded: searchQuery(display), tasks, headings, links };
}

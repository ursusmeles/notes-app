import type { Root } from 'mdast';
import type { Plugin } from 'unified';

// Notes uses block directives for toggles. Keep inline syntax such as 10:30 as text.
export const literalMarkdownDirectives: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file);
  function visit(parent: { children: Root['children'] }) {
    for (const [index, node] of parent.children.entries()) {
      if (node.type === 'textDirective' && !(node.name === 'notesStyle' && node.children.length && node.attributes &&
          ['u', 'fg', 'bg'].some(key => node.attributes?.[key]))) {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start !== undefined && end !== undefined) {
          parent.children[index] = { type: 'text', value: source.slice(start, end), position: node.position };
        }
      } else if ('children' in node) {
        visit(node);
      }
    }
  }
  visit(tree);
};

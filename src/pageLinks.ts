import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model';
import { TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $ctx, $nodeSchema, $remark, $view } from '@milkdown/kit/utils';

const name = 'note_page_link';
import { hrefFor, pageLinkId } from './noteReferences';
export { pageLinkId };
const automatic = 'notes:auto';
type MarkdownLinkNode = { type: string; url?: string; children?: MarkdownLinkNode[] };
type MountIcon = (id: string, element: HTMLElement) => () => void;
export const pageLinkIconCtx = $ctx<MountIcon, 'notesPageLinkIcon'>(() => () => {}, 'notesPageLinkIcon');

// Keep internal links in ordinary Markdown without changing the external link sanitizer.
const pageLinkMarkdown = $remark('notesPageLinkMarkdown', () => () => tree => {
  function visit(node: MarkdownLinkNode) {
    if (node.type === 'link' && pageLinkId(node.url ?? '')) node.type = name;
    node.children?.forEach(visit);
  }
  visit(tree);
});

const pageLink = $nodeSchema(name, () => ({
  group: 'inline', inline: true, atom: true, content: 'inline*',
  attrs: { id: { validate: 'string' }, anchor: { default: '' }, auto: { default: false } },
  parseDOM: [{
    tag: 'a[href^="notes://note/"]', priority: 60,
    getAttrs: anchor => {
      const id = pageLinkId(anchor.getAttribute('href') ?? '');
      return id ? { id, anchor: anchor.getAttribute('href')?.split('#')[1] ?? '', auto: anchor.dataset.auto === 'true' } : false;
    },
  }],
  toDOM: node => ['a', { href: hrefFor(node.attrs.id, node.attrs.anchor), 'data-auto': String(node.attrs.auto) }, 0],
  parseMarkdown: {
    match: node => node.type === name,
    runner: (state, node, type) => {
      state.openNode(type, { id: pageLinkId(String(node.url)), anchor: String(node.url).split('#')[1] ?? '', auto: node.title === automatic }).next(node.children).closeNode();
    },
  },
  toMarkdown: {
    match: node => node.type.name === name,
    runner: (state, node) => {
      state.openNode('link', undefined, { url: hrefFor(node.attrs.id, node.attrs.anchor), title: node.attrs.auto ? automatic : null }).next(node.content).closeNode();
    },
  },
}));

const pageLinkView = $view(pageLink.node, ctx => (node, view) => {
  const dom = document.createElement(view.editable ? 'a' : 'span');
  dom.className = 'note-page-link';
  if (view.editable) dom.dataset.noteOpenId = node.attrs.id;
  dom.contentEditable = 'false';
  dom.draggable = false;
  const icon = document.createElement('span');
  icon.className = 'note-page-link-icon';
  icon.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'note-page-link-label';
  const arrow = document.createElement('span');
  arrow.className = 'note-page-link-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '↗';
  if (view.editable) dom.append(icon, label, arrow);
  else dom.append(label);
  let id: string | undefined;
  let unmountIcon = () => {};

  function render(link: ProseNode) {
    if (link.attrs.id !== id || link.attrs.anchor !== dom.dataset.anchor || String(link.attrs.auto) !== dom.dataset.auto) {
      unmountIcon();
      id = link.attrs.id as string;
      if (dom instanceof HTMLAnchorElement) {
        dom.dataset.anchor = String(link.attrs.anchor);
        dom.dataset.auto = String(link.attrs.auto);
        dom.href = hrefFor(id, link.attrs.anchor);
        unmountIcon = ctx.get(pageLinkIconCtx.key)(id, icon);
      }
    }
    if (!link.attrs.auto || !label.textContent) label.textContent = link.textContent;
  }

  render(node);
  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      render(next);
      return true;
    },
    ignoreMutation: mutation => mutation.type !== 'selection',
    destroy: () => unmountIcon(),
  };
});

export const pageLinkPlugins = [pageLinkIconCtx, pageLinkMarkdown, pageLink, pageLinkView].flat();

export type PageLinkTrigger = { from: number; to: number; query: string };
export type PageLinkRequest = { from: number; to: number; doc: ProseNode; label: string };

export function pageLinkAt(state: EditorState): PageLinkTrigger | null {
  const { empty, $from } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code || $from.marks().some(mark => mark.type.spec.code)) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, '', '\uFFFC');
  const query = /(?:^|[^\[])\[\[([^\[\]\n\uFFFC]*)$/u.exec(before)?.[1];
  return query === undefined ? null : { from: $from.pos - query.length - 2, to: $from.pos, query };
}

export function pageLinkRequest(state: EditorState): PageLinkRequest | null {
  const { selection } = state;
  const { from, to, $from, $to } = selection;
  if (!$to.parent.isTextblock || $to.parent.type.spec.code || $to.marks().some(mark => mark.type.spec.code)) return null;
  const selected = selection instanceof TextSelection && $from.sameParent($to) ? state.doc.slice(from, to).content : null;
  const text = selected?.content.every(node => node.isText) ? selected.textBetween(0, selected.size, '').trim() : '';
  return { from: text ? from : to, to, doc: state.doc, label: text };
}

export function insertPageLink(view: EditorView, from: number, to: number, id: string, label: string, keepText: boolean, anchor = '') {
  const { state } = view;
  const link = state.schema.nodes[name];
  if (!link || !hrefFor(id)) return;
  const content = keepText ? Fragment.fromArray(state.doc.slice(from, to).content.content.map(node =>
    node.mark(node.marks.filter(mark => mark.type !== state.schema.marks.link)))) : state.schema.text(label);
  const tr = state.tr.replaceWith(from, to, link.create({ id, anchor, auto: !keepText }, content));
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(to, 1)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

export function deleteAdjacentPageLink(view: EditorView, backward: boolean) {
  const { selection, tr } = view.state;
  if (!selection.empty || !selection.$from.parent.isTextblock) return false;
  const { $from, from } = selection;
  const link = backward ? $from.nodeBefore : $from.nodeAfter;
  if (link?.type.name !== name) return false;
  const start = backward ? from - link.nodeSize : from;
  view.dispatch(tr.delete(start, start + link.nodeSize).scrollIntoView());
  return true;
}

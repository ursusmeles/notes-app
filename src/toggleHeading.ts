import { subscribeLanguage, t } from './language';
import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { setBlockType } from '@milkdown/kit/prose/commands';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Selection, TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { headingSchema, paragraphSchema } from '@milkdown/kit/preset/commonmark';
import { $nodeSchema, $remark, $view } from '@milkdown/kit/utils';
import remarkDirective from 'remark-directive';
import { literalMarkdownDirectives } from './literalMarkdownDirectives';

const toggleSection = $nodeSchema('toggle_section', () => ({
  group: 'block',
  content: '(heading | paragraph) block+',
  defining: true,
  attrs: { collapsed: { default: false, validate: 'boolean' } },
  parseDOM: [{
    tag: 'div[data-note-toggle]',
    getAttrs: (element) => ({ collapsed: element.getAttribute('data-collapsed') === 'true' }),
  }],
  toDOM: (node) => ['div', { 'data-note-toggle': '', 'data-collapsed': node.attrs.collapsed }, 0],
  parseMarkdown: {
    match: (node) => node.type === 'containerDirective' && node.name === 'toggle',
    runner: (state, node, type) => {
      const { paragraph, heading } = state.schema.nodes;
      if (!paragraph || !heading) throw new Error('Missing toggle section blocks');
      const children = node.children ?? [];
      const attributes = node.attributes as Record<string, string> | undefined;
      const emptyTitle = Number(attributes?.['empty-title']);
      const hasEmptyTitle = Number.isInteger(emptyTitle) && emptyTitle >= 0 && emptyTitle <= 6;
      const hasTitle = !hasEmptyTitle && (children[0]?.type === 'heading' || children[0]?.type === 'paragraph');
      state.openNode(type, { collapsed: attributes?.collapsed === 'true' });
      if (!hasTitle) {
        if (hasEmptyTitle && emptyTitle > 0) state.addNode(heading, { level: emptyTitle });
        else state.addNode(paragraph);
      }
      state.next(children);
      if (children.length === (hasTitle ? 1 : 0)) state.addNode(paragraph);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'toggle_section',
    runner: (state, node) => {
      const title = node.firstChild!;
      const emptyTitle = title.content.size === 0;
      const attributes: Record<string, string> = {};
      if (node.attrs.collapsed) attributes.collapsed = 'true';
      if (emptyTitle) attributes['empty-title'] = String(title.attrs.level ?? 0);
      state.openNode('containerDirective', undefined, {
        name: 'toggle',
        attributes,
      });
      node.forEach((child, _, index) => {
        if (!emptyTitle || index > 0) state.next(child);
      });
      state.closeNode();
    },
  },
}));

const toggleView = $view(toggleSection.node, () => (node, view, getPos) => {
  const dom = document.createElement('div');
  dom.className = 'toggle-section';
  dom.dataset.noteToggle = '';
  const contentDOM = document.createElement('div');
  contentDOM.className = 'toggle-content';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'toggle-button';
  button.contentEditable = 'false';
  const face = document.createElement('span');
  face.className = 'button-face';
  button.append(face);
  dom.append(button, contentDOM);

  const translate = () => button.setAttribute('aria-label', dom.dataset.collapsed === 'true' ? t("Rozwiń sekcję") : t("Zwiń sekcję"));
  const unsubscribe = subscribeLanguage(translate);
  let reveal: Animation | undefined;
  function settle() {
    reveal?.cancel();
    reveal = undefined;
    delete dom.dataset.revealing;
    dom.style.removeProperty('overflow');
  }
  function update(current: ProseNode) {
    const hasContent = current.content.content.slice(1).some(block => !block.isTextblock || block.textContent.trim() ||
      block.content.content.some(inline => inline.isAtom && !inline.isText && inline.type.name !== 'hardbreak'));
    const moving = dom.isConnected && dom.dataset.collapsed !== String(current.attrs.collapsed) &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = moving ? dom.getBoundingClientRect().height : 0;
    if (moving) settle();
    // Match the title's spacing and first line even before the content DOM is mounted.
    const level = current.firstChild?.attrs.level;
    if (level && dom.dataset.heading !== String(level)) dom.dataset.heading = String(level);
    else if (!level) delete dom.dataset.heading;
    dom.dataset.collapsed = String(current.attrs.collapsed);
    if (moving) {
      const end = dom.getBoundingClientRect().height;
      dom.dataset.revealing = '';
      dom.style.overflow = 'clip';
      reveal = dom.animate([{height: start+'px'}, {height: end+'px'}],
        { duration: 165, easing: 'cubic-bezier(.2,.7,.25,1)' });
      reveal.onfinish = settle;
    }
    button.toggleAttribute('data-has-content', hasContent);
    button.setAttribute('aria-expanded', String(!current.attrs.collapsed));
    translate();
  }

  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    const position = getPos();
    if (position === undefined) return;
    const current = view.state.doc.nodeAt(position);
    if (!current) return;
    const collapsed = !current.attrs.collapsed;
    const transaction = view.state.tr.setNodeMarkup(position, undefined, { collapsed });
    const bodyStart = position + 1 + current.firstChild!.nodeSize;
    const { from, to } = transaction.selection;
    if (collapsed && to > bodyStart && from < position + current.nodeSize) {
      transaction.setSelection(TextSelection.create(transaction.doc, bodyStart - 1));
    }
    view.dispatch(transaction);
  });
  update(node);

  return {
    dom,
    contentDOM,
    update(current) {
      if (current.type !== node.type) return false;
      update(current);
      return true;
    },
    stopEvent: (event) => event.target instanceof Node && button.contains(event.target),
    ignoreMutation: (mutation) => button.contains(mutation.target) || mutation.target === dom,
    destroy() { settle(); unsubscribe(); },
  };
});

export const toggleHeadingPlugins = [
  $remark('toggleSyntax', () => remarkDirective),
  $remark('literalDirectiveText', () => literalMarkdownDirectives),
  toggleSection,
  toggleView,
].flat();

function titleSection(selection: Selection) {
  const { $from, $to } = selection;
  if (!$from.sameParent($to) || $from.depth < 2 || $from.index(-1) !== 0) return null;
  const section = $from.node(-1);
  return section.type.name === 'toggle_section' ? { section, position: $from.before(-1) } : null;
}

export type HeadingStyle = { level: number; toggle: boolean } | null;

export function activeHeadingStyle(selection: Selection): HeadingStyle {
  const { $from, $to } = selection;
  if (!$from.sameParent($to)) return null;
  const type = $from.parent.type.name;
  if (type !== 'paragraph' && type !== 'heading') return null;
  return { level: type === 'heading' ? Number($from.parent.attrs.level) : 0, toggle: Boolean(titleSection(selection)) };
}

export function changeHeading(ctx: Ctx, level: number, toggle: boolean) {
  const view = ctx.get(editorViewCtx);
  const { state, dispatch } = view;
  const { $from, $to } = state.selection;
  const paragraph = paragraphSchema.type(ctx);
  const blockType = level ? headingSchema.type(ctx) : paragraph;
  const attrs = level ? { level } : undefined;
  const inside = titleSection(state.selection);

  if (inside && !toggle) {
    const { section, position } = inside;
    const blocks: ProseNode[] = [blockType.create(attrs, section.firstChild!.content)];
    section.forEach((child, _, index) => { if (index > 0) blocks.push(child); });
    const transaction = state.tr.replaceWith(position, position + section.nodeSize, blocks);
    transaction.setSelection(TextSelection.create(transaction.doc, position + 1 + $from.parentOffset));
    dispatch(transaction.scrollIntoView());
    return;
  }

  if (!toggle || inside) {
    setBlockType(blockType, attrs)(state, dispatch);
    return;
  }

  const source = $from.parent;
  if (!$from.sameParent($to) || !source.isTextblock || !$from.depth) return;
  const sectionType = toggleSection.type(ctx);
  const index = $from.index(-1);
  if (!$from.node(-1).canReplaceWith(index, index + 1, sectionType)) return;
  const title = blockType.create(attrs, source.content);
  const section = sectionType.create(null, [title, paragraph.create()]);
  const position = $from.before();
  const transaction = state.tr.replaceWith(position, $from.after(), section);
  transaction.setSelection(TextSelection.create(transaction.doc, position + 2 + $from.parentOffset));
  dispatch(transaction.scrollIntoView());
}

export function enterToggleBody(view: EditorView, event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !view.state.selection.empty) return false;
  const inside = titleSection(view.state.selection);
  if (!inside) return false;
  const { $from } = view.state.selection;
  if ($from.parentOffset !== $from.parent.content.size) return false;
  const { section, position } = inside;
  const transaction = view.state.tr;
  if (section.attrs.collapsed) transaction.setNodeMarkup(position, undefined, { collapsed: false });
  const bodyStart = position + 1 + section.firstChild!.nodeSize;
  transaction.setSelection(Selection.near(transaction.doc.resolve(bodyStart)));
  view.dispatch(transaction.scrollIntoView());
  return true;
}

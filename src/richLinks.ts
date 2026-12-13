import { closeHistory } from '@milkdown/kit/prose/history';
import type { Slice } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $prose, $view } from '@milkdown/kit/utils';
import { bareWebUrl, linkIconTitle, namedRichLinkTitle, richLinkTitle, webUrl } from './linkModel';
import { linkMetadata } from './webLinks';
const bookmarkTitle = 'notes:bookmark';
const namedBookmarkTitle = 'notes:bookmark-label';
const richTitles = new Set([bookmarkTitle, namedBookmarkTitle, richLinkTitle, namedRichLinkTitle]);

const richLink = $nodeSchema('rich_link', () => ({
  group: 'inline',
  inline: true,
  atom: true,
  attrs: { href: { validate: 'string' }, label: { default: '', validate: 'string' }, bookmark: { default: false, validate: 'boolean' } },
  parseDOM: [{
    tag: 'a[data-rich-href]', priority: 65,
    getAttrs: (element) => {
      const address = webUrl(element.getAttribute('data-rich-href') ?? '');
      return address ? { href: address.href, label: element.getAttribute('data-rich-label') ?? '', bookmark: element.hasAttribute('data-bookmark') } : false;
    },
  }],
  toDOM: (node) => ['a', {
    'data-bookmark': node.attrs.bookmark ? '' : null, 'data-rich-href': node.attrs.href, href: node.attrs.href, 'data-rich-label': node.attrs.label,
  }, node.attrs.label || node.attrs.href],
  parseMarkdown: {
    match: (node) => node.type === 'link' && typeof node.title === 'string' && richTitles.has(node.title) &&
      typeof node.url === 'string' && Boolean(webUrl(node.url)),
    runner: (state, node, type) => {
      const bookmark = node.title === bookmarkTitle || node.title === namedBookmarkTitle;
      const label = node.title === namedRichLinkTitle || node.title === namedBookmarkTitle ? node.children?.map(child => child.value ?? '').join('') : '';
      state.addNode(type, { href: node.url, label: label ?? '', bookmark });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'rich_link',
    runner: (state, node) => {
      const { href, label, bookmark } = node.attrs;
      state.addNode('link', [{ type: 'text', value: label || href }], undefined, {
        url: href, title: bookmark ? (label ? namedBookmarkTitle : bookmarkTitle) : label ? namedRichLinkTitle : richLinkTitle,
      });
    },
  },
}));

const richLinkView = $view(richLink.node, () => (node, view) => {
  const url = webUrl(node.attrs.href);
  const customLabel: string = node.attrs.label;
  const dom = document.createElement('a');
  const logo = document.createElement('span');
  const label = document.createElement('span');
  dom.className = 'rich-link';
  dom.contentEditable = 'false';
  dom.rel = 'noopener noreferrer';
  dom.href = url?.href ?? '';
  dom.dataset.richHref = dom.href;
  if (customLabel) dom.dataset.richLabel = customLabel;
  dom.title = url?.href ?? '';
  logo.className = 'rich-link-icon';
  logo.setAttribute('aria-hidden', 'true');
  label.className = 'rich-link-label';
  label.textContent = customLabel || (url ? url.href.replace(/^https?:\/\//, '') : node.attrs.href);
  dom.append(logo, label);
  if (node.attrs.bookmark && url) {
    dom.dataset.bookmark = '';
    const domain = document.createElement('span');
    domain.className = 'rich-link-domain';
    domain.textContent = url.hostname.replace(/^www\./, '');
    dom.append(domain);
  }
  let active = true;
  const events = new AbortController();
  function whenLineIsIdle(change: () => void) {
    const apply = () => {
      if (!active) return;
      const { $head } = view.state.selection;
      const block = $head.depth && view.nodeDOM($head.before());
      if (view.hasFocus() && block && block.contains(dom)) return;
      events.abort();
      change();
    };
    document.addEventListener('selectionchange', apply, { signal: events.signal });
    view.dom.addEventListener('blur', apply, { signal: events.signal });
    apply();
  }
  if (url && view.editable) void linkMetadata(customLabel ? new URL(url.origin) : url).then((metadata) => {
    if (!active || !metadata) return;
    if (!customLabel && metadata.title) {
      const title = metadata.title;
      whenLineIsIdle(() => {
        label.textContent = title;
        dom.title = `${title}\n${url.href}`;
      });
    }
    if (metadata.icon) {
      const image = document.createElement('img');
      image.alt = '';
      image.draggable = false;
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('load', () => { if (active) logo.replaceChildren(image); }, { once: true });
      image.src = metadata.icon;
    }
  }).catch(console.error);
  return {
    dom,
    ignoreMutation: () => true,
    destroy() { active = false; events.abort(); },
  };
});

type BareLink = { from: number; to: number; href: string };
const pendingLink = new PluginKey<BareLink | null>('pending-rich-link');

function trimTypedPunctuation(token: string) {
  const text = token.replace(/[?!.,:*_~]+$/, '');
  const opens = text.match(/\(/g)?.length ?? 0;
  const closes = text.match(/\)/g)?.length ?? 0;
  const trailing = text.match(/\)+$/)?.[0].length ?? 0;
  return text.slice(0, text.length - Math.min(trailing, Math.max(0, closes - opens)));
}

function linkAtCursor(state: EditorState, to: number): BareLink | null {
  const pending = pendingLink.getState(state);
  if (pending?.to === to) return pending;

  const cursor = state.doc.resolve(to);
  if (!cursor.parent.isTextblock || cursor.parent.type.spec.code) return null;
  const before = state.doc.textBetween(cursor.start(), to, '', '\uFFFC');
  const token = /(?:^|[\s([{*_~])((?:https?:\/\/|www\.)[^\s<>\uFFFC]+)$/iu.exec(before)?.[1];
  if (!token) return null;
  const text = trimTypedPunctuation(token);

  const from = to - token.length;
  const end = from + text.length;
  const { link, inlineCode: code } = state.schema.marks;
  if ((link && state.doc.rangeHasMark(from, end, link)) || (code && state.doc.rangeHasMark(from, end, code))) return null;
  const url = bareWebUrl(text);
  return url ? { from, to: end, href: url.href } : null;
}

type Conversion = { original: Slice; from: number; end: number; cursor: number };
const conversion = new PluginKey<Conversion | null>('recent-url');
const rememberConversion = $prose(() => new Plugin<Conversion | null>({
  key: conversion,
  state: {
    init: () => null,
    apply: (tr, value) => tr.getMeta(conversion) ?? (tr.docChanged || tr.selectionSet ? null : value),
  },
}));

export function undoLinkConversion(view: EditorView) {
  const change = conversion.getState(view.state);
  if (!change || view.state.selection.head !== change.end) return false;
  const tr = closeHistory(view.state.tr).replace(change.from, change.end, change.original);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, change.cursor)).scrollIntoView());
  return true;
}

function replaceLink(state: EditorState, link: BareLink, cursor: number, trailingSpace: boolean) {
  const type = state.schema.nodes.rich_link;
  if (!type) throw new Error('Missing rich-link node');
  const linkNode = type.create({ href: link.href });
  const transaction = state.tr.replaceWith(link.from, link.to, linkNode);
  const beforeSpace = transaction.mapping.map(cursor, 1);
  if (!trailingSpace) transaction.insertText(' ', beforeSpace);
  transaction.setSelection(TextSelection.create(transaction.doc, beforeSpace + 1));
  return closeHistory(transaction).setMeta(conversion, {
    original: state.doc.slice(link.from, cursor), from: link.from, cursor, end: beforeSpace + 1,
  }).setMeta(pendingLink, null).scrollIntoView();
}

function confirmLink(view: EditorView, from: number, to: number) {
  if (view.composing || from !== to) return false;
  const link = linkAtCursor(view.state, to);
  if (!link) return false;
  view.dispatch(replaceLink(view.state, link, to, false));
  return true;
}

const pasteToRichLink = $prose(() => new Plugin<BareLink | null>({
  key: pendingLink,
  state: {
    init: () => null,
    apply(transaction, link) {
      const pasted = transaction.getMeta(pendingLink) as BareLink | null | undefined;
      if (pasted !== undefined) return pasted;
      if (transaction.docChanged || (transaction.selectionSet && transaction.selection.from !== link?.to)) return null;
      return link;
    },
  },
  props: {
    handleKeyDown(view, event) {
      return event.key === ' ' && !event.isComposing && confirmLink(view, view.state.selection.from, view.state.selection.to);
    },
    handleTextInput: (view, from, to, text) => text === ' ' && confirmLink(view, from, to),
  },
  appendTransaction(transactions, previous, current) {
    if (transactions.some(tr => tr.getMeta('composition') != null || tr.getMeta('paste'))) return null;
    if (!previous.selection.empty || !current.selection.empty || current.selection.from !== previous.selection.from + 1) return null;
    if (current.doc.content.size !== previous.doc.content.size + 1) return null;
    if (current.doc.textBetween(previous.selection.from, current.selection.from) !== ' ') return null;
    const link = linkAtCursor(previous, previous.selection.from);
    if (!link) return null;
    if (current.doc.textBetween(link.from, link.to) !== previous.doc.textBetween(link.from, link.to)) return null;
    return replaceLink(current, link, previous.selection.from, true);
  },
}));

export function pasteBareUrl(view: EditorView, event: ClipboardEvent) {
  const { state } = view;
  if (view.composing || state.selection.$from.parent.type.spec.code || !state.selection.$from.parent.isTextblock) return false;
  const text = event.clipboardData?.getData('text/plain').trim() ?? '';
  const url = bareWebUrl(text);
  if (!url) return false;
  const { from, to, $from, $to } = state.selection;
  const { inlineCode, link } = state.schema.marks;
  if (!$from.sameParent($to) || (inlineCode && (inlineCode.isInSet(state.storedMarks ?? $from.marks()) ||
      state.doc.rangeHasMark(from, to, inlineCode)))) return false;
  if (from !== to) {
    if (!link || !$from.parent.type.allowsMarkType(link)) return false;
    const tr = state.tr.addMark(from, to, link.create({ href: url.href }));
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, to)).scrollIntoView());
    return true;
  }
  const transaction = state.tr.insertText(text);
  view.dispatch(transaction.setMeta(pendingLink, { from, to: from + text.length, href: url.href }).scrollIntoView());
  return true;
}

export const richLinkPlugins = [richLink, richLinkView, pasteToRichLink, rememberConversion].flat();

function linkIcon(origin: string) {
  const element = document.createElement('span');
  element.className = 'labelled-link-icon';
  element.setAttribute('aria-hidden', 'true');
  void linkMetadata(new URL(origin)).then(metadata => {
    if (!metadata?.icon || !element.isConnected) return;
    const image = new Image();
    image.alt = '';
    image.draggable = false;
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('load', () => { if (element.isConnected) element.append(image); }, { once: true });
    image.src = metadata.icon;
  }).catch(console.error);
  return element;
}

function linkIcons({ doc, schema }: EditorState, from = 0, to = doc.content.size) {
  const type = schema.marks.link;
  if (!type) return [];
  const icons: Decoration[] = [];
  doc.nodesBetween(from, to, (node, at, parent, index) => {
    if (!node.isInline) return;
    const mark = type.isInSet(node.marks);
    if (mark?.attrs.title !== linkIconTitle || (index > 0 && mark.isInSet(parent!.child(index - 1).marks))) return;
    const url = webUrl(mark.attrs.href);
    if (url) icons.push(Decoration.widget(at, () => linkIcon(url.origin), { side: 1, key: 'link-icon:' + url.origin }));
  });
  return icons;
}

export const labelledLinkIcons = $prose(() => new Plugin<DecorationSet>({
  state: {
    init: (_, state) => DecorationSet.create(state.doc, linkIcons(state)),
    apply(transaction, previous, old, state) {
      if (!transaction.docChanged) return previous;
      const { doc } = state;
      const start = old.doc.content.findDiffStart(doc.content);
      if (start === null) return previous;
      const end = old.doc.content.findDiffEnd(doc.content)?.b ?? start;
      // Expand across the boundary of a mark split by an edit, including adjacent inlines.
      const left = doc.resolve(Math.max(0, start - 1));
      const right = doc.resolve(Math.min(doc.content.size, Math.max(start, end) + 1));
      const from = left.parent.isTextblock ? left.start() : left.pos;
      const to = right.parent.isTextblock ? right.end() : right.pos;
      const mapped = previous.map(transaction.mapping, doc);
      return mapped.remove(mapped.find(from, to)).add(doc, linkIcons(state, from, to));
    },
  },
  props: { decorations(state) { return this.getState(state); } },
}));

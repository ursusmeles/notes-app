import { imageBlockSchema as baseImage, remarkImageBlockPlugin } from '@milkdown/kit/component/image-block';
import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { closeHistory } from '@milkdown/kit/prose/history';
import { Fragment, Slice, type Node } from '@milkdown/kit/prose/model';
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView, type NodeViewConstructor } from '@milkdown/kit/prose/view';
import { $nodeSchema, $prose, $remark, $view } from '@milkdown/kit/utils';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { attachmentTypes, type Attachment } from '../shared/attachments.mjs';
import { attachLocalFile } from './attachments';
import { embedImage, type ImageItem } from './embeddedImages';
import { t } from './language';
import { mediaCtx } from './mediaContext';
import { fileFromReference, fileReference } from './mediaFiles';
import { MediaImages } from './MediaImages';
import { AttachmentRow } from './NoteAttachments';
import './media.css';

// The children are ordinary image nodes. Both Markdown and the clipboard retain
// their individual descriptions, captions and sources.
const imageBlockSchema = baseImage.extendSchema(original => ctx => ({ ...original(ctx), group: 'block note_image' }));
const gallery = $nodeSchema('image_gallery', () => ({
  group: 'block', content: 'note_image*', atom: true, isolating: true, draggable: true,
  parseDOM: [{ tag: 'figure[data-note-gallery]' }],
  toDOM: () => ['figure', { 'data-note-gallery': '' }, 0],
  parseMarkdown: {
    match: node => node.type === 'containerDirective' && node.name === 'gallery',
    runner: (state, node, type) => { state.openNode(type).next(node.children ?? []).closeNode(); },
  },
  toMarkdown: {
    match: node => node.type.name === 'image_gallery',
    runner: (state, node) => {
      state.openNode('containerDirective', undefined, { name: 'gallery', attributes: {} }).next(node.content).closeNode();
    },
  },
}));

const fileMarkdown = $remark('notesFile', () => () => tree => {
  function visit(node: { type: string; url?: unknown; children?: typeof tree.children }) {
    const child = node.children?.[0];
    if (node.type === 'paragraph' && node.children?.length === 1 && child?.type === 'link') {
      const file = fileFromReference(String(child.url));
      if (file) Object.assign(node, { type: 'file_block', file, children: [] });
    } else node.children?.forEach(visit);
  }
  visit(tree);
});

const fileBlock = $nodeSchema('file_block', () => ({
  group: 'block', atom: true, isolating: true, draggable: true,
  attrs: { file: {} },
  parseDOM: [{
    tag: 'div[data-note-file]',
    getAttrs: el => {
      const file = fileFromReference(el.getAttribute('data-note-file') ?? '');
      return file ? { file } : false;
    },
  }],
  toDOM: node => ['div', { 'data-note-file': fileReference(node.attrs.file) }, node.attrs.file.name],
  parseMarkdown: {
    match: node => node.type === 'file_block',
    runner: (state, node, type) => { state.addNode(type, { file: node.file }); },
  },
  toMarkdown: {
    match: node => node.type.name === 'file_block',
    runner: (state, node) => {
      const file: Attachment = node.attrs.file;
      state.openNode('paragraph');
      state.addNode('link', [{ type: 'text', value: file.name }], undefined, { url: fileReference(file) });
      state.closeNode();
    },
  },
}));

const modeChanged = 'notes-media-editability';
const mediaView = (ctx: Ctx): NodeViewConstructor => (node, view, getPos) => {
  const isGallery = node.type === gallery.type(ctx);
  const isFile = node.type === fileBlock.type(ctx);
  const dom = document.createElement('div');
  dom.className = isFile ? 'note-file-block' : isGallery ? 'note-gallery-block' : 'note-image-block';
  dom.contentEditable = 'false';
  const root = createRoot(dom);
  let current = node;
  const image = imageBlockSchema.type(ctx);

  function change(items: ImageItem[]) {
    if (view.isDestroyed || !view.editable) return;
    const pos = getPos();
    if (pos === undefined || !view.state.doc.nodeAt(pos)?.eq(current)) return;
    const tr = closeHistory(view.state.tr);
    const end = pos + current.nodeSize;
    if (!items.length) tr.delete(pos, end);
    else if (isGallery) tr.replaceWith(pos + 1, end - 1, items.map(item => image.create(item)));
    else tr.setNodeMarkup(pos, undefined, items[0]);
    view.dispatch(tr);
  }

  function render() {
    if (isFile) {
      const file: Attachment = current.attrs.file;
      root.render(createElement(AttachmentRow, {
        key: fileReference(file), ...ctx.get(mediaCtx.key)(), file, onRemove: view.editable ? () => change([]) : undefined,
      }));
    } else {
      const items = (isGallery ? current.content.content : [current]).filter(item => item.attrs.src)
        .map(item => item.attrs as ImageItem);
      root.render(createElement(MediaImages, { gallery: isGallery, items, editable: view.editable, onChange: change }));
    }
  }
  render();
  view.dom.addEventListener(modeChanged, render);
  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      if (current !== next) { current = next; render(); }
      return true;
    },
    stopEvent: event => event.target instanceof Element && Boolean(event.target.closest('button,input,dialog')),
    ignoreMutation: () => true,
    destroy() {
      view.dom.removeEventListener(modeChanged, render);
      queueMicrotask(() => root.unmount());
    },
  };
};

// Give a newly inserted last block an editable line underneath. Otherwise a
// phone has no obvious way to place the caret after the gallery or document.
function leaveCaretAfterMedia(tr: Transaction) {
  const { selection } = tr;
  if (!(selection instanceof NodeSelection) || !['image_gallery', 'image-block', 'file_block'].includes(selection.node.type.name)) return;
  const { $to } = selection;
  if ($to.nodeAfter && $to.nodeAfter.type.name !== 'child_note_layout') return;
  const paragraph = tr.doc.type.schema.nodes.paragraph!;
  if (!$to.parent.canReplaceWith($to.index(), $to.index(), paragraph)) return;
  tr.insert($to.pos, paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1));
}

function insertEmpty(ctx: Ctx, block: Node, afterSelection: boolean) {
  const view = ctx.get(editorViewCtx);
  if (!view.editable) return;
  const { tr, selection: { $to } } = view.state;
  if (afterSelection) tr.insert($to.depth ? $to.after(1) : $to.pos, block);
  else tr.replaceSelectionWith(block, false);
  leaveCaretAfterMedia(tr);
  view.dispatch(tr.scrollIntoView());
}

export function insertImageBlock(ctx: Ctx, afterSelection = false) {
  insertEmpty(ctx, imageBlockSchema.type(ctx).create({ alt: '' }), afterSelection);
}

export function insertGalleryBlock(ctx: Ctx, afterSelection = false) {
  insertEmpty(ctx, gallery.type(ctx).create(), afterSelection);
}

export function insertFileBlock(ctx: Ctx, files?: File[]) {
  const view = ctx.get(editorViewCtx);
  if (!view.editable) return;
  if (files) {
    return addFiles(ctx, view, files, view.state.selection, false);
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = Object.keys(attachmentTypes).map(ext => '.' + ext).join(',');
  input.onchange = () => {
    if (!view.isDestroyed && input.files) void insertFileBlock(ctx, Array.from(input.files));
  };
  input.click();
}

// A mapped widget keeps the intended insertion point while images are being
// decoded or file bytes saved to IndexedDB. No transient placeholder is synced.
const pending = new PluginKey<DecorationSet>('notes-media-insert');
async function addFiles(ctx: Ctx, view: EditorView, files: File[], at: Selection, replace = true) {
  const media = ctx.get(mediaCtx.key)();
  if (!media || !files.length || !view.editable) return;
  const status = document.createElement('span');
  status.className = 'attachment-status';
  status.setAttribute('role', 'status');
  status.textContent = t("Dodawanie załączników…");
  const marker = Decoration.widget(replace ? at.from : at.to, status, { side: -1 });
  view.dispatch(view.state.tr.setMeta(pending, { marker }));
  const find = () => pending.getState(view.state)?.find(undefined, undefined, spec => spec === marker.spec)[0];
  try {
    const blocks: Node[] = [];
    let images: Node[] = [];
    const flush = () => {
      if (images.length) blocks.push(images.length === 1 ? images[0]! : gallery.type(ctx).create(null, images));
      images = [];
    };
    for (const file of files) {
      if (view.isDestroyed || !view.editable || !find()) return;
      if (file.type.startsWith('image/')) {
        const src = await embedImage(file);
        images.push(imageBlockSchema.type(ctx).create({ alt: '', src }));
      } else {
        flush();
        const descriptor = await attachLocalFile(media.notebookId, file);
        blocks.push(fileBlock.type(ctx).create({ file: descriptor }));
      }
    }
    if (view.isDestroyed || !view.editable) return;
    flush();
    const pos = find()?.from;
    if (pos === undefined) return;
    const tr = closeHistory(view.state.tr);
    const slice = new Slice(Fragment.fromArray(blocks), 0, 0);
    if (at.$from.doc === tr.doc && (replace || at.empty)) {
      tr.setSelection(at).replaceSelection(slice).scrollIntoView();
      leaveCaretAfterMedia(tr);
    } else tr.replaceRange(pos, pos, slice);
    view.dispatch(tr);
  } catch (issue) {
    if (view.isDestroyed) return;
    status.className = 'attachment-error';
    status.setAttribute('role', 'alert');
    status.textContent = issue instanceof Error ? issue.message : t("Nie udało się dodać pliku.");
    await new Promise(resolve => setTimeout(resolve, 3500));
  } finally {
    if (!view.isDestroyed && find()) view.dispatch(view.state.tr.setMeta(pending, { remove: marker }));
  }
}

const mediaInput = $prose(ctx => new Plugin({
  key: pending,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, previous) {
      let next = previous.map(tr.mapping, tr.doc);
      const change = tr.getMeta(pending);
      if (change?.marker) next = next.add(tr.doc, [change.marker]);
      if (change?.remove) next = next.remove(next.find(undefined, undefined, spec => spec === change.remove.spec));
      return next;
    },
  },
  props: {
    decorations: state => pending.getState(state),
    // Crepe's default uploader runs before custom handlePaste/handleDrop
    // hooks. Handle only real files here, leaving text and block drags alone.
    handleDOMEvents: {
      paste(view, event) {
        const files = event.clipboardData?.files;
        if (!files?.length) return false;
        event.preventDefault();
        if (view.editable && !view.state.selection.$from.parent.type.spec.code) {
          void addFiles(ctx, view, Array.from(files), view.state.selection);
        }
        return true;
      },
      drop(view, event) {
        const files = event.dataTransfer?.files;
        if (!files?.length) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        const at = coords ? Selection.near(view.state.doc.resolve(coords.pos)) : view.state.selection;
        if (view.editable && !at.$from.parent.type.spec.code) void addFiles(ctx, view, Array.from(files), at, false);
        return true;
      },
    },
  },
  view(view) {
    let editable = view.editable;
    return { update(next) {
      if (next.editable === editable) return;
      editable = next.editable;
      next.dom.dispatchEvent(new Event(modeChanged));
    } };
  },
}));

export const imageBlockPlugins = [
  mediaCtx, remarkImageBlockPlugin, imageBlockSchema, $view(imageBlockSchema.node, mediaView),
  gallery, $view(gallery.node, mediaView), fileMarkdown, fileBlock, $view(fileBlock.node, mediaView), mediaInput,
].flat();

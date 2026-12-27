import { documentSerializerCtx, markdownSourceKey, parserCtx, serializerCtx, sourceParserCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { Fragment, type Node } from '@milkdown/kit/prose/model';
import type { EditorState } from '@milkdown/kit/prose/state';
import { mergeText } from '../shared/mergeNotes.mjs';

export const largeMarkdownLength = 12_000;

// Milkdown's source-preserving serializer can reparse the whole document for
// each save. Use its source offsets only when the changed paragraphs are
// independent, with a round trip check for every replacement. Structural edits
// and context-dependent Markdown still go through the document serializer.
export function editorMarkdown(initial: EditorState, markdown: string) {
  const original = initial.doc;
  let source = markdownSourceKey.getState(initial)?.current;
  let baseline = original;
  if (source?.source !== markdown) source = null;
  const paragraphs = new WeakMap<Node, string>();
  let last = { doc: original, text: markdown };
  let normalized: string | undefined;

  function paragraph(ctx: Ctx, node: Node) {
    const cached = paragraphs.get(node);
    if (cached !== undefined) return cached;
    const value = ctx.get(serializerCtx)(original.copy(Fragment.from(node))).replace(/\n$/, '');
    if (!value || /[\r\n]/.test(value)) return;
    const parsed = ctx.get(parserCtx)(value);
    if (parsed.childCount !== 1) return;
    if (!parsed.firstChild?.eq(node)) {
      // A single space at a word boundary is trimmed when parsing a line.
      if (!/[^ ] $/.test(value) || !node.lastChild?.text?.endsWith(' ') ||
          !parsed.firstChild?.eq(node.cut(0, node.content.size - 1))) return;
    }
    paragraphs.set(node, value);
    return value;
  }

  function incremental(ctx: Ctx, doc: Node) {
    if (!source?.blocks || source.detached.length || doc.childCount !== baseline.childCount ||
        source.blocks.length !== source.doc.childCount) return;
    const raw = source.source;
    const parts: string[] = [];
    let cursor = 0;
    for (let i = 0; i < doc.childCount; i++) {
      const current = doc.child(i);
      const before = baseline.child(i);
      if (before.eq(current)) continue;
      const span = source.blocks[i];
      if (!span || span.requires.length || current.type.name !== 'paragraph' || !current.content.size ||
          !current.sameMarkup(before) || !source.doc.child(i).eq(before)) return;
      const { from, to } = span;
      if (from < cursor || (from && raw.slice(from - 2, from) !== '\n\n') ||
          (to < raw.length && raw.slice(to) !== '\n' && raw.slice(to, to + 2) !== '\n\n')) return;
      const value = paragraph(ctx, current);
      if (value === undefined) return;
      parts.push(raw.slice(cursor, from), value);
      cursor = to;
    }
    parts.push(raw.slice(cursor));
    return parts.join('');
  }

  function serialize(ctx: Ctx, state: EditorState) {
    const value = ctx.get(documentSerializerCtx)(state.doc, markdownSourceKey.getState(state));
    if (!markdown.includes(' \n')) return value;
    // The parser can trim a collaborator's unfinished word boundary. Retain
    // whitespace on untouched lines when the full serializer normalized them.
    normalized ??= ctx.get(serializerCtx)(original);
    if (normalized === markdown) return value;
    const old = normalized.split('\n'), raw = markdown.split('\n'), changed = value.split('\n');
    if (old.length === raw.length && changed.length === old.length) {
      return changed.map((line, i) => line === old[i] && raw[i]!.endsWith(' ') && raw[i]!.trimEnd() === line
        ? raw[i]! : line).join('\n');
    }
    return mergeText(normalized, value, markdown) ?? value;
  }

  return (ctx: Ctx, state: EditorState) => {
    if (state.doc === last.doc) return last.text;
    if (state.doc.eq(original)) return markdown;
    let text: string | undefined;
    try { text = incremental(ctx, state.doc); }
    catch { /* Context-sensitive extensions may require a whole document. */ }
    if (text === undefined) {
      text = serialize(ctx, state);
      // Resume paragraph saves after a split or structural edit. Never use
      // offsets from a parse that cannot be matched to the visible document.
      if (text.length > largeMarkdownLength && state.doc.childCount !== last.doc.childCount) {
        try {
          const parsed = ctx.get(sourceParserCtx)(text);
          const trailing = state.doc.lastChild;
          const withBlank = trailing?.type.name === 'paragraph' && !trailing.content.size &&
            parsed.doc.childCount === state.doc.childCount - 1 &&
            parsed.doc.eq(state.doc.cut(0, state.doc.content.size - trailing.nodeSize));
          if (parsed.doc.eq(state.doc) || withBlank) {
            baseline = state.doc;
            source = parsed.source;
          }
        } catch { /* Keep the original file as the source of truth. */ }
      }
    }
    last = { doc: state.doc, text };
    return text;
  };
}

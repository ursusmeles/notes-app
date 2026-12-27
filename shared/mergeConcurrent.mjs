import * as Y from 'yjs';
import { mergeNotes } from './mergeNotes.mjs';

// The checkpoint is the common document. A single plain-text insertion has an
// unambiguous position relative to it, even when both devices used that position.
function insertion(original, edited) {
  const size = edited.length - original.length;
  if (size <= 0) return;
  let index = 0;
  while (index < original.length && original[index] === edited[index]) index++;
  if (index && /[\uD800-\uDBFF]/.test(original[index - 1])) index--;
  if (original.slice(index) !== edited.slice(index + size)) return;
  const text = edited.slice(index, index + size);
  if (/[\r\n\x60*_\[\]<>|~\\]/.test(text)) return;
  return { index, text };
}

export function mergeConcurrent(base, local, remote) {
  const result = mergeNotes(base, local, remote);
  if (result || !base || !local || !remote || base.markdown.length > 256000) return result;
  const a = insertion(base.markdown, remote.markdown);
  const b = insertion(base.markdown, local.markdown);
  if (!a || !b || a.index !== b.index) return null;
  const line = base.markdown.slice(base.markdown.lastIndexOf('\n', a.index - 1) + 1).split('\n', 1)[0];
  if (/\[|\]|\x60|https?:|<|>|\|/.test(line)) return null;
  const fields = mergeNotes(base, { ...local, markdown: base.markdown }, remote);
  if (!fields) return null;
  // Never synthesize a replacement for competing rewrites. Integrate both
  // insertions in stable server order, with independent Yjs operation IDs.
  const doc = new Y.Doc();
  doc.clientID = 1;
  doc.getText().insert(0, base.markdown);
  const seed = Y.encodeStateAsUpdate(doc);
  const clock = Y.encodeStateVector(doc);
  for (const [id, edit] of [[2, a], [3, b]]) {
    const peer = new Y.Doc();
    peer.clientID = id;
    Y.applyUpdate(peer, seed);
    peer.getText().insert(edit.index, edit.text);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer, clock));
    peer.destroy();
  }
  const markdown = doc.getText().toString();
  doc.destroy();
  return { ...fields, markdown, updatedAt: Math.min(Number.MAX_SAFE_INTEGER, Math.max(local.updatedAt, remote.updatedAt) + 1) };
}

import { markdownSourceKey } from '@milkdown/kit/core';
import { history, undo, redo, undoDepth, redoDepth, closeHistory } from '@milkdown/kit/prose/history';
import { EditorState } from '@milkdown/kit/prose/state';
import { Step } from '@milkdown/kit/prose/transform';
import type { EditorView } from '@milkdown/kit/prose/view';

// Only keep recent, detached states. EditorViews and their DOM/listeners should
// be collectible as soon as the user navigates away.
const recent = new Map<string,{markdown:string;state:EditorState}>();
const limit = 12;
const maxGroups = 60;
export function rememberUndo(key:string, markdown:string, view:EditorView) {
  recent.delete(key);
  if (view.isDestroyed || !(undoDepth(view.state) || redoDepth(view.state))) return;
  recent.set(key, { markdown, state:view.state.reconfigure({plugins:[history()]}) });
  if (recent.size > limit) recent.delete(recent.keys().next().value!);
}

function changes(source:EditorState, command:typeof undo) {
  const events:Step[][] = [];
  for (let i=0; i<maxGroups; i++) {
    if (!command(source,tr => {
      events.push(tr.steps);
      source = source.apply(tr);
    })) break;
  }
  return events;
}

export function restoreUndo(key:string, markdown:string, view:EditorView) {
  const saved = recent.get(key);
  recent.delete(key);
  if (!saved || saved.markdown !== markdown) return;
  // Milkdown builds a new schema per editor. Rebind steps through public
  // ProseMirror APIs, off-screen, so restoring history never runs save hooks.
  try {
    const {schema,plugins} = view.state;
    const current = schema.nodeFromJSON(saved.state.doc.toJSON());
    if (current.textContent !== view.state.doc.textContent) return;
    let state = EditorState.create({doc:current,plugins:[history({depth:maxGroups*2})]});
    const replay = (steps:Step[], record:boolean) => {
      const tr = closeHistory(state.tr);
      for (const step of steps) tr.step(Step.fromJSON(schema,step.toJSON()));
      state = state.apply(tr.setMeta('addToHistory',record));
      return tr.steps.map((step,i) => step.invert(tr.docs[i]!)).reverse();
    };
    const past = changes(saved.state,undo).map(steps => replay(steps,false));
    for (const steps of past.reverse()) replay(steps,true);
    const future = changes(saved.state,redo);
    for (const steps of future) replay(steps,true);
    for (let i=0; i<future.length; i++) undo(state,tr => {state=state.apply(tr);});
    if (!state.doc.eq(current)) return;
    // Rebinding steps builds fresh nodes. Retain the file's source offsets
    // and original Markdown when restoring the undo stack for this note.
    const source = markdownSourceKey.getState(view.state)?.current;
    state = state.apply(closeHistory(state.tr)).reconfigure({plugins});
    if (source) state = state.apply(state.tr.setMeta(markdownSourceKey, { source }).setMeta('addToHistory', false));
    view.updateState(state);
  } catch {
    // Invalidated history may be discarded, never the newly loaded document.
  }
}

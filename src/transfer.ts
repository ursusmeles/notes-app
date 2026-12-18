import type { Ctx } from '@milkdown/kit/ctx';
import { editorViewCtx, serializerCtx } from '@milkdown/kit/core';
import { Step, StepResult } from '@milkdown/kit/prose/transform';
import { Plugin, type Selection } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';
import { closeHistory, isHistoryTransaction } from '@milkdown/kit/prose/history';
import { Fragment } from '@milkdown/kit/prose/model';
import type { Note } from './noteModel';
import { noteTitle } from './noteModel';

// Associate creation with precisely the history event that replaced the
// selection. Deleting a link by hand must never delete its destination.
class ExtractStep extends Step {
  constructor(readonly child: Note, readonly create:boolean) { super(); }
  apply(doc:import('@milkdown/kit/prose/model').Node) { return StepResult.ok(doc); }
  invert() { return new ExtractStep(this.child,!this.create); }
  map() { return this; }
  toJSON() { return {stepType:'notesExtract',child:this.child,create:this.create}; }
  static fromJSON(_schema:unknown, json:{child:Note;create:boolean}) { return new ExtractStep(json.child,json.create); }
}
Step.jsonID('notesExtract', ExtractStep);
export function extractionHistory(change:(child:Note,create:boolean)=>void) {
  return $prose(() => new Plugin({
    appendTransaction(transactions) {
      for (const tr of transactions) if (isHistoryTransaction(tr)) {
        for (const step of tr.steps) if (step instanceof ExtractStep)
          queueMicrotask(() => change(step.child,step.create));
      }
      return null;
    },
  }));
}

// Snapshot before a sheet takes focus. Write the destination first, and only
// remove text if the source is still exactly the document the user selected.
export function captureSelection(ctx: Ctx, onlyLink = false, picked?: Selection) {
  const view = ctx.get(editorViewCtx);
  const { doc, schema } = view.state;
  const selection = picked ?? view.state.selection;
  if (selection.$from.doc !== doc) return;
  const { $from, empty } = selection;
  let from = selection.from, to = selection.to;
  let content = selection.content().content;
  if (empty && !onlyLink && $from.depth) {
    from = $from.before();
    to = $from.after();
    content = Fragment.from($from.parent);
  }
  if (content.firstChild?.isInline) content = Fragment.from(schema.nodes.paragraph!.create(null,content));
  if (onlyLink) from = to;
  let layout = false;
  content.descendants(n => { if (n.type.name === 'child_note_layout') layout = true; });
  if (!onlyLink && (!content.size || layout)) return;
  const markdown = onlyLink ? '' : ctx.get(serializerCtx)(doc.type.create(null,content)).trim();
  if (!onlyLink && !markdown) return;
  return {
    markdown, title: onlyLink ? '' : content.textBetween(0, content.size, '\n').trim().split('\n')[0]!.slice(0,80),
    finish(target?:Note) {
      if (view.isDestroyed || !view.editable || view.state.doc !== doc) throw new Error('Source changed');
      const tr = closeHistory(view.state.tr);
      if (target) {
        const link = schema.nodes.note_page_link!.create({id: target.id, auto:true}, schema.text(noteTitle(target)));
        tr.replaceRangeWith(from, to, link);
        if (!onlyLink) tr.step(new ExtractStep(target,true));
      } else if (!empty) tr.setSelection(selection).deleteSelection();
      else tr.deleteRange(from,to);
      view.dispatch(tr.scrollIntoView());
      view.focus();
    },
  };
}

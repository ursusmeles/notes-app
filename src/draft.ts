import { mergeText } from '../shared/mergeNotes.mjs';
import type { Note } from './noteModel';

const fields = ['title', 'markdown', 'font', 'icon', 'coverData'] as const;
export type DraftResult = { saved: Note; copy?: Note; recovered?: boolean };

export function mergeDraft(base: Note, draft: Note, latest: Note | undefined, suffix: string): DraftResult {
  if (!latest) return { recovered: true, saved: { ...draft, id: crypto.randomUUID(), parentId: null,
    archivedAt: null, title: draft.title + suffix } };
  const saved = { ...latest, updatedAt: Math.max(latest.updatedAt + 1, draft.updatedAt) };
  let conflict = false;
  for (const field of fields) {
    if (base[field] === draft[field]) continue;
    if (latest[field] !== base[field] && latest[field] !== draft[field]) {
      if (field === 'markdown') {
        const merged = mergeText(base.markdown, draft.markdown, latest.markdown);
        if (merged !== null) { saved.markdown = merged; continue; }
      }
      conflict = true;
    }
    Object.assign(saved, { [field]: draft[field] });
  }
  if (!conflict) return { saved };
  return { saved, copy: { ...latest, id: crypto.randomUUID(), title: latest.title + suffix,
    archivedAt: null, parentId: null, updatedAt: saved.updatedAt } };
}

// Keep the editor's last submitted values as its base. An untouched stale field
// must never become an edit just because another window changed that field.
export function draftWriter(initial: Note, save: (base: Note, draft: Note) => Promise<DraftResult>,
  applied: (result: DraftResult, final: boolean) => void, failure: (error: unknown) => void) {
  let base = initial;
  let queued: Note | undefined;
  let active: Promise<boolean> | undefined;
  let saved = initial;
  async function drain() {
    while (queued) {
      const candidate = queued;
      queued = undefined;
      try {
        const result = await save(base, { ...candidate, id: base.id });
        saved = result.saved;
        base = { ...candidate, id: saved.id };
        applied(result, !queued);
      } catch (error) {
        if (queued) continue;
        failure(error);
        active = undefined;
        return false;
      }
    }
    active = undefined;
    return true;
  }
  return {
    write(note: Note) {
      queued = note;
      return active ??= Promise.resolve().then(drain);
    },
    latest() { return saved; },
    busy() { return Boolean(active); },
    accept(note: Note) { base = saved = note; },
  };
}

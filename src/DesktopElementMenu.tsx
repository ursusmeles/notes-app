import { hydrate } from './notes';
import { t } from './language';
import { Clipboard } from '@capacitor/clipboard';
import { parserCtx, serializerCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditingActions } from './editing';
import { editBlocks } from './blockEditing';
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { ArrowRight, FilePlus2, ArrowRightLeft, ClipboardPaste, Copy, CopyPlus, Database, FileText, Scissors, SquarePlus, Trash2 } from 'lucide-react';
import { canMoveToList, childRows, moveChildRows, restoreChildBlock, type BodyBlock, type ChildRow } from './childNoteLayout';
import { readDatabaseData } from './databaseModel';
import { DesktopBlockSelection } from './desktopBlockSelection';
import { convertibleBlocks, withBlockText } from './DesktopEditorControls';
import { formatListItem, isList, isListItem } from './listItemDrag';
import { branchIds, noteTitle, type Note } from './noteModel';
import { NoteContextMenu, type ContextMenuTarget, type NoteMenuAction } from './NoteContextMenu';

type Format = (command: (ctx: Ctx) => void) => void;
export type ElementMenuTarget = ContextMenuTarget & ({ source: BodyBlock } | { row: ChildRow });
export type ElementMenuActions = {
  editingActions?: EditingActions;
  notebookId: string;
  notebookNotes: Note[];
  format: Format;
  placeNote: (source: Note[], cut: boolean, afterId?: string) => Promise<Note>;
  changeNoteType: (note: Note) => Promise<void>;
  deleteNote: (note: Note) => void;
  openNoteTab?: (note: Note) => void;
  report: (message: string) => void;
};

type Copied = { text: string } & (
  { blocks: ReturnType<ProseNode['toJSON']>[] } |
  { source: Note[]; cut: boolean; notebookId: string }
);
let clipboard: Copied | undefined;

function sibling(editor: EditorView, source: Pick<BodyBlock, 'at' | 'block'> | undefined, blocks: readonly ProseNode[]) {
  if (!blocks.length) return;
  const { doc, tr } = editor.state;
  if (!source) {
    editor.dispatch(tr.insert(0, Fragment.fromArray(blocks)));
    return;
  }
  const end = source.at + source.block.nodeSize;
  const location = doc.resolve(end);
  const list = location.parent;
  const copiedList = blocks.length === 1 && isList(blocks[0]!) ? blocks[0] : undefined;
  if (isListItem(source.block) && isList(list) && copiedList) {
    const start = (list.attrs.order ?? 1) + location.index();
    const items = copiedList.content.content.map((item, index) => formatListItem(item, list, start + index));
    editor.dispatch(tr.insert(end, Fragment.fromArray(items)));
  } else {
    const content = Fragment.fromArray(blocks);
    for (let depth = location.depth; depth >= 0; depth--) {
      const index = depth === location.depth ? location.index(depth) : location.indexAfter(depth);
      if (!location.node(depth).canReplace(index, index, content)) continue;
      editor.dispatch(tr.insert(depth === location.depth ? end : location.after(depth + 1), content));
      break;
    }
  }
}

export function DesktopElementMenu({ target, editor, notes, controls, onClose }: {
  target: ElementMenuTarget; editor: EditorView; notes: Note[]; controls: ElementMenuActions; onClose: () => void;
}) {
  const { format, placeNote, changeNoteType, deleteNote, notebookId, notebookNotes, report } = controls;
  const source = 'source' in target ? target.source : undefined;
  const row = 'row' in target ? target.row : undefined;
  const note = row && 'note' in row ? row.note : undefined;
  const decoration = row && 'block' in row ? row : undefined;
  const rows = () => childRows(editor.state.doc, notes);
  const current = () => !editor.isDestroyed && (!source || editor.state.doc.nodeAt(source.at) === source.block) &&
    (!decoration || rows().some(item => item.id === decoration.id && 'block' in item && item.block === decoration.block));

  const selected = editor.state.selection;
  const multi = selected instanceof DesktopBlockSelection && source && selected.blocks().length > 1 &&
    selected.blocks().some(item => item.at === source.at) ? selected : undefined;
  function selection() {
    if (multi && multi.$from.doc === editor.state.doc) return multi;
    return source && DesktopBlockSelection.between(editor.state.doc, source.at, source.at);
  }

  function applyToSelection(action: () => void) {
    const range = selection();
    if (!(range instanceof DesktopBlockSelection)) return;
    editor.dispatch(editor.state.tr.setSelection(range));
    action();
  }

  function sourceBlocks() {
    return decoration ? [decoration.block] : selection()?.content().content.content ?? [];
  }

  function placeRows(added: ChildRow[], removeId?: string) {
    const next = rows().filter(item => item.id !== removeId && added.every(entry => entry.id !== item.id));
    const index = row ? next.findIndex(item => item.id === row.id) : next.length - 1;
    next.splice(index + 1, 0, ...added);
    moveChildRows(editor, next);
  }

  async function placeBranch(branch: Note[], cut: boolean) {
    const entries = rows();
    const limit = row ? entries.findIndex(item => item.id === row.id) + 1 : entries.length;
    const anchor = entries.slice(0, limit).filter(item => 'note' in item).at(-1);
    const placed = await placeNote(branch, cut, anchor && 'note' in anchor ? anchor.note.id : undefined);
    if (!editor.isDestroyed && placed.id !== note?.id) placeRows([{ id: `note:${placed.id}`, note: placed }]);
  }

  function branch(root: Note) {
    const ids = branchIds(notebookNotes, [root.id]);
    return [root, ...notebookNotes.filter(item => item.id !== root.id && ids.has(item.id))];
  }

  function remove() {
    if (note) deleteNote(note);
    else if (decoration) placeRows([], decoration.id);
    else {
      const range = selection();
      if (range instanceof DesktopBlockSelection) editor.dispatch(editor.state.tr.setSelection(range).deleteSelection());
    }
  }

  function insert(blocks: readonly ProseNode[]) {
    if (row && blocks.every(canMoveToList)) {
      placeRows(blocks.map(block => ({ id: crypto.randomUUID(), block })));
    } else {
      const last = multi?.blocks().at(-1);
      sibling(editor, last ? { at: last.at, block: last.node } : source, blocks);
    }
  }

  function safely(operation: () => void | Promise<void>, failure: string) {
    return () => {
      if (!current()) return;
      try { void Promise.resolve(operation()).catch(() => report(failure)); }
      catch { report(failure); }
    };
  }

  async function copy(cut: boolean) {
    let data: Copied | undefined;
    if (note) {
      const title = noteTitle(note).replace(/[\\[\]]/g, '\\$&');
      data = { source: await hydrate(notebookId, branch(note)), notebookId, cut, text: `[${title}](notes://note/${note.id})` };
    } else {
      const blocks = sourceBlocks();
      format(ctx => {
        const doc = editor.state.doc.type.create(null, blocks);
        data = { blocks: blocks.map(block => block.toJSON()), text: ctx.get(serializerCtx)(doc) || '\n' };
      });
    }
    if (!data) return;
    await Clipboard.write({ string: data.text });
    clipboard = data;
    if (!cut || !current()) return;
    if (note) report(t("Wycięto. Wklej, aby przenieść notatkę."));
    else remove();
  }

  async function paste() {
    const { value } = await Clipboard.read();
    const text = value?.replace(/\r\n/g, '\n');
    if (!text || !current()) return;
    const data = clipboard?.text === text ? clipboard : undefined;
    if (data && 'source' in data) {
      if (data.cut && data.notebookId !== notebookId) {
        report(t("Wyciętą notatkę można wkleić w tym samym notesie."));
        return;
      }
      await placeBranch(data.source, data.cut);
      if (data.cut && clipboard === data) clipboard = undefined;
    } else if (data) {
      insert(data.blocks.map(block => editor.state.schema.nodeFromJSON(block)));
    } else {
      format(ctx => {
        const parsed = ctx.get(parserCtx)(text);
        if (parsed) insert(parsed.content.content.filter(node => NodeSelection.isSelectable(node)));
      });
    }
  }

  function convertDecoration(level: number, toggle = false) {
    if (!decoration) return;
    const { schema } = editor.state;
    const original = decoration.block;
    const title = original.type.name === 'toggle_section' ? original.firstChild! : original;
    const body = original.type.name === 'toggle_section' ? original.content.content.slice(1) : [];
    const block = level ? schema.nodes.heading!.create({ level }, title.content) : schema.nodes.paragraph!.create(null, title.content);
    if (toggle) {
      const converted = schema.nodes.toggle_section!.create(null, [block, ...(body.length ? body : [schema.nodes.paragraph!.create()])]);
      const next = rows().map(item => item.id === decoration.id ? { ...decoration, block: converted } : item);
      moveChildRows(editor, next);
    } else if (level && !body.length) {
      moveChildRows(editor, rows().map(item => item.id === decoration.id ? { ...decoration, block } : item));
    } else {
      restoreChildBlock(editor, rows().filter(item => item.id !== decoration.id), block, 0);
      if (body.length) editor.dispatch(editor.state.tr.insert(block.nodeSize, Fragment.fromArray(body)));
    }
  }

  const conversionFailure = t("Nie udało się zmienić typu.");
  let alternatives: NoteMenuAction[] = [];
  if (note) {
    const enabled = readDatabaseData(note).config?.enabled;
    alternatives = [{ label: enabled ? t("Notatka") : t("Baza danych"), icon: enabled ? FileText : Database,
      run: safely(() => changeNoteType(note), conversionFailure) }];
  } else if (decoration) {
    alternatives = [{ label: t("Akapit"), icon: FileText, run: safely(() => convertDecoration(0), conversionFailure) },
      ...[1, 2, 3, 4, 5, 6].map(level => ({ label: t("Nagłówek {0}", level), marker: `H${level}`,
        run: safely(() => convertDecoration(level), conversionFailure) })),
      { label: t("Akapit zwijany"), marker: 'T', run: safely(() => convertDecoration(0, true), conversionFailure) },
      ...[1, 2, 3, 4, 5, 6].map(level => ({ label: t("Nagłówek zwijany {0}", level), marker: `T${level}`,
        run: safely(() => convertDecoration(level, true), conversionFailure) }))];
  } else if (source) {
    alternatives = convertibleBlocks().filter(item => !multi || !item.marker?.startsWith("T") || multi.listItems)
      .map(({ label, marker, icon, command }) => ({ label, marker, icon,
      run: safely(() => format(ctx => {
        if (!NodeSelection.isSelectable(source.block)) return;
        if (multi && multi.$from.doc === editor.state.doc) {
          const end = multi.blocks().at(-1)!;
          const to = multi.listItems ? end.at + 1 + end.node.firstChild!.nodeSize : multi.to;
          const range = TextSelection.between(multi.$from, editor.state.doc.resolve(to), -1);
          if (range.from < multi.from || range.to > multi.to) return;
          editor.dispatch(editor.state.tr.setSelection(range));
        } else {
          editor.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, source.at)));
          if (!withBlockText(editor)) return;
        }
        command?.(ctx);
      }), conversionFailure) }));
  }

  const actions: NoteMenuAction[] = [
    ...(note && controls.openNoteTab ? [{
      label: t("Otwórz w nowej karcie"), icon: SquarePlus, run: () => controls.openNoteTab?.(note),
    }] : []),
    { label: t("Zamień na..."), icon: ArrowRightLeft, submenu: alternatives },
    ...(source && controls.editingActions?.extract ? [{ label: t('Zamień w notatkę'), icon: FilePlus2,
      run: safely(() => applyToSelection(controls.editingActions!.extract!), conversionFailure) }] : []),
    ...(source && controls.editingActions?.move ? [{ label: t('Przenieś do…'), icon: ArrowRight,
      run: safely(() => applyToSelection(controls.editingActions!.move!), conversionFailure) }] : []),
    { label: t("Duplikuj"), icon: CopyPlus, run: safely(async () => {
      if (note) await placeBranch(await hydrate(notebookId, branch(note)), false);
      else if (multi) editBlocks(editor, 'duplicate', multi);
      else insert(sourceBlocks());
    }, t("Nie udało się powielić elementu.")) },
    { label: t("Wytnij"), icon: Scissors, run: safely(() => copy(true), t("Nie udało się wyciąć elementu.")) },
    { label: t("Kopiuj"), icon: Copy, run: safely(() => copy(false), t("Nie udało się skopiować elementu.")) },
    { label: t("Wklej"), icon: ClipboardPaste, run: safely(paste, t("Nie udało się wkleić elementu.")) },
    { label: t("Usuń"), icon: Trash2, danger: true, run: safely(remove, t("Nie udało się usunąć elementu.")) },
  ];
  return <NoteContextMenu target={target} label={t("Opcje elementu")} actions={actions} onClose={onClose} />;
}

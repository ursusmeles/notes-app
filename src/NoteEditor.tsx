import { mergeText } from '../shared/mergeNotes.mjs';
import { LiveUsers, liveDecorations, patchDocument } from './liveEditor';
import { showSelection } from './live';
import { blockShortcuts, blockSelectionShortcut, taskPress, undoShortcut } from './editorInput';
import { NoteHeading, type TitleRequest } from './NoteHeading';
import { rememberUndo, restoreUndo } from './sessionUndo';
import { useTabPosition } from './useTabPosition';
import { BookOpen, History, ChartNoAxesColumn, ChevronRight, ChevronsDownUp, ChevronsUpDown, ListTree, MoveRight, Pencil, Search } from 'lucide-react';
import { insertFileBlock, insertGalleryBlock } from './imageBlocks';
import { editingPlugins, pasteContent, type EditingActions } from './editing';
import { plainPaste } from './plainPaste';
import { EditingTools } from './EditingTools';
import { writingBlockPlugins, pasteTable, insertSimpleTable, insertColumns } from './writingBlocks';
import { captureSelection, extractionHistory } from './transfer';
import { DestinationDialog, NameDialog } from './NotebookPrompts';
import { Backlinks, NoteOutline, ReferenceLabel, StatsDialog } from './DocumentTools';
import { foldSections, goToMatch, structure } from './noteNavigation';
import { type NoteMatch, headingTarget } from './noteReferences';
import { insertPageLink } from './pageLinks';
import type { Entry } from './searchCache';
import { currentLanguage, t } from './language';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { CrepeBuilder } from '@milkdown/crepe/builder';
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip';
import { listItem } from '@milkdown/crepe/feature/list-item';
import { placeholder, placeholderConfig } from '@milkdown/crepe/feature/placeholder';
import { linkTooltipConfig } from '@milkdown/kit/component/link-tooltip';
import { serializerCtx, editorViewCtx, editorViewOptionsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { listenerConfigCtx, listenerCtx } from '@milkdown/kit/plugin/listener';
import { typography, wrapSelection } from './typing';
import { insertHrInputRule, wrapInOrderedListInputRule } from '@milkdown/kit/preset/commonmark';
import { Selection, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { Archive, CaseSensitive, ClipboardCopy, Database as DatabaseIcon, Ellipsis, FileCode, FileText, Globe, Image, Pin, PinOff, Share2, Trash2 } from 'lucide-react';
import type { Attachment } from '../shared/attachments.mjs';
import { noteAttachments } from './attachments';
import { NoteAttachments, useEditorMedia } from './NoteAttachments';
import { lazy, Suspense, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { childNoteLayoutPlugins, childStatusRows, copyChildLayout, moveChildRows, readChildLayoutView, type ChildLayoutView } from './childNoteLayout';
import { ChildNoteLayout } from './ChildNotes';
import { backspaceCallout, calloutPlugins } from './callouts';
import { codeBlockPlugins } from './codeBlocks';
import { readDatabaseData, toggleDatabase, type Database, type Property, type Value, type Values } from './databaseModel';
import { linkedViewCtx, linkedViewPlugins, type MountedDatabase } from './linkedView';
import { dateTrigger } from './dateMentions';
import { DateMentionControl } from './DateMentionControl';
import { DatabasePicker, LinkedDatabase } from './LinkedDatabase';
import { DatabaseRelations } from './DatabaseRelations';
import { EntryHost, type BatchHandler } from './EntryActions';
import { DatabaseView, EntryProperties } from './DatabaseView';
import { DesktopEditorControls, slashAt } from './DesktopEditorControls';
import { desktopBlockSelection } from './desktopBlockSelection';
import { EditorToolbar, keepCaretVisible, useEditorDock } from './EditorToolbar';
import { imageBlockPlugins } from './imageBlocks';
import { CoverDialog, EditableCover, NoteCover } from './NoteCover';
import { readCover, type Cover } from './coverModel';
import { IconPicker, NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { entryFields } from './templateModel';
import type { Connection } from './notebooks';
import { draftWriter, type DraftResult } from './draft';
import { notebookStorageKey, writeNote } from './notes';
import { ReferencePreview } from './ReferencePreview';
import { PageLinkPicker } from './PageLinkPicker';
import { deleteAdjacentPageLink, pageLinkAt, pageLinkIconCtx, pageLinkId, pageLinkPlugins, pageLinkRequest, type PageLinkRequest, type PageLinkTrigger } from './pageLinks';
import { labelledLinkIcons, pasteBareUrl, richLinkPlugins } from './richLinks';
const LiveHistoryDialog = lazy(() => import('./LiveHistoryDialog'));
const ShareNoteDialog = lazy(() => import('./ShareNoteDialog').then(module => ({ default: module.ShareNoteDialog })));
import { flipTaskCheckbox, splitTaskItem, taskListShortcut } from './taskListShortcut';
import { activeHeadingStyle, enterToggleBody, toggleHeadingPlugins, type HeadingStyle } from './toggleHeading';
import { Button, SidebarButton } from './ui';
import { openWebLink, webUrl } from './webLinks';
import './prose.css';

export type DocumentAction = 'stats' | 'reading' | 'outline' | 'find' | 'subnote' | 'extract' | 'moveBlock';
export type NoteEditorHandle = {
  commands: () => {label:string;run:()=>void}[];
  back: (target?: () => void) => void;
  leave: (onSaved: (note: Note) => void | Promise<void>) => Promise<boolean>;
  getDraft: () => Note;
  canReceive: (previous: Note) => boolean;
  receive: (note: Note) => boolean | 'busy';
};

type EditorProps = {
  titleRequest?: TitleRequest;
  positionKey?: string;
  match?: NoteMatch;
  entries: Map<string,Entry>;
  indexVersion: number;
  recentIds: string[];
  activeNotes: Note[];
  onChild: (title:string, markdown?:string) => Promise<Note>;
  onAppend: (id:string, markdown:string) => Promise<void>;
  onExtraction: (child:Note, create:boolean) => Promise<void>;
  onRestoreVersion: (prior: Note) => void;
  onMove: () => void;
  onMatch: () => void;
  notebookId: string;
  connection?: Connection;
  note: Note;
  databaseNote: Note;
  pinned: boolean;
  onTogglePin: () => void;
  drawerOpen: boolean;
  desktop?: boolean;
  onToggleSidebar: () => void;
  onEditingChange: (editing: boolean) => void;
  onRecovery: (result: DraftResult) => void;
  onSaved: (note: Note) => void;
  ancestors: Note[];
  childrenNotes: Note[];
  notebookNotes: Note[];
  onOpenNotes: (note: Note) => void;
  onArchive?: (note: Note) => void;
  onShareSync: () => Promise<boolean>;
  onWebsite?: (saved: Note) => void;
  onDelete: (note: Note) => void;
  onPlaceNested: (notes: Note[], cut: boolean, afterId?: string) => Promise<Note>;
  onChangeNestedType: (note: Note) => Promise<void>;
  onFollowNote: (id: string, match?: NoteMatch) => void;
  onDatabase: (revise: (config?: Database) => Database | undefined) => Promise<void>;
  onDatabaseValue: (id: string, property: Property, value: Value) => Promise<void>;
  onBatch: BatchHandler;
  onSourceConfig: (id:string, edit:(db:Database)=>Database)=>Promise<void>;
  onCreateEntry: (values: Values) => void;
  onInsertEntry: (entry: Note) => Promise<void>;
  onEntryTemplate: (values: Values) => void;
  onSaveTemplate?: (note: Note) => void;
  libraryLabel?: string;
  onOpenLibrary?: (saved: Note) => void;
  inTemplateLibrary?: boolean;
  onOpenTab?: (note: Note) => void;
  onFiles: (update: (files: Attachment[]) => Attachment[]) => Promise<void>;
  tabs?: ReactNode;
  ref: Ref<NoteEditorHandle>;
};

function dismissKeyboard() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  if (Capacitor.isNativePlatform()) void Keyboard.hide().catch(console.error);
}

function deleteSpecialContent(view: EditorView, backward: boolean) {
  return !view.composing && (deleteAdjacentPageLink(view, backward) || (backward && backspaceCallout(view)));
}

function refreshAndroidFocus(view: EditorView, field: HTMLTextAreaElement, afterFocus?: () => void) {
  const focused = document.activeElement;
  if (!view.hasFocus() && !(focused instanceof HTMLTextAreaElement && focused.matches('.note-title'))) return;
  // Temporarily move focus to another editable field to reset WebView's input connection while keeping the IME open.
  field.focus({ preventScroll: true });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (document.activeElement !== field || view.isDestroyed) return;
    if (focused instanceof HTMLTextAreaElement) focused.focus({ preventScroll: true });
    else view.focus();
    afterFocus?.();
  }));
}

export function NoteEditor({ entries, indexVersion, recentIds, activeNotes, onMove, onRestoreVersion, onChild, onAppend, onExtraction, titleRequest, positionKey, match, onMatch, notebookId, connection, note, databaseNote, pinned, onTogglePin, drawerOpen, desktop, onToggleSidebar, tabs,
  onEditingChange, onSaved, onRecovery, ancestors, childrenNotes, notebookNotes, onOpenNotes, onFollowNote,
  onArchive, onShareSync, onWebsite, onDelete, onPlaceNested, onChangeNestedType, onDatabase, onDatabaseValue, onCreateEntry, onInsertEntry, onEntryTemplate, onBatch, onSourceConfig,
  onSaveTemplate, onOpenLibrary, libraryLabel, inTemplateLibrary, onOpenTab, onFiles, ref }: EditorProps) {
  const root = useRef<HTMLDivElement>(null);
  const breadcrumbs = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const [copyOptions, setCopyOptions] = useState(false);
  const actionsId = useId();
  const keyboardFocus = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<CrepeBuilder | null>(null);
  const original = useRef<{ doc: EditorState['doc']; markdown: string; normalized?: string }>(undefined);
  function editedMarkdown(markdown: string) {
    const source = original.current;
    const instance = editor.current;
    if (!source || !instance || !source.markdown.includes(' \n')) return markdown;
    // A remote author may be between words. The Markdown parser strips
    // trailing spaces. Don't submit that normalization as our own edit when
    // typing in a different paragraph.
    source.normalized ??= instance.editor.action(ctx => ctx.get(serializerCtx)(source.doc));
    if (source.normalized === source.markdown) return markdown;
    const old = source.normalized.split('\n'), raw = source.markdown.split('\n'), changed = markdown.split('\n');
    if (old.length === raw.length && changed.length === old.length) {
      return changed.map((line, i) => line === old[i] && raw[i]!.endsWith(' ') && raw[i]!.trimEnd() === line
        ? raw[i]! : line).join('\n');
    }
    return mergeText(source.normalized, markdown, source.markdown) ?? markdown;
  }
  function currentMarkdown() {
    const instance = editor.current;
    const source = original.current;
    if (!instance) return draft.current.markdown;
    // Selection-only changes keep the same immutable ProseMirror document.
    // Avoid serializing a whole untouched note just to open a link or search.
    if (source && source.markdown === draft.current.markdown &&
        instance.editor.action(ctx => ctx.get(editorViewCtx).state.doc) === source.doc) return source.markdown;
    return editedMarkdown(instance.getMarkdown());
  }
  const isDesktop = useRef(desktop);
  isDesktop.current = desktop;
  const draft = useRef(note);
  const pendingWrite = useRef(Promise.resolve(true));
  const navigating = useRef(false);
  const followLink = useRef<(id: string, match?: NoteMatch) => void>(() => {});
  const [title, setTitle] = useState(titleRequest?.value ?? note.title);
  const [compact, setCompact] = useState(false);
  const [inTitle, setInTitle] = useState(false);
  const focusBody = useRef(Boolean(titleRequest?.next));
  function advance() {
    if (database) return dismissKeyboard();
    focusBody.current = !editor.current;
    editor.current?.editor.action(ctx => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)).scrollIntoView());
      view.focus();
    });
  }
  const [icon, setIcon] = useState(note.icon);
  const [font, setFont] = useState(note.font);
  const [cover, setCover] = useState(() => readCover(note.coverData));
  const [coverOpen, setCoverOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [headingStyle, setHeadingStyle] = useState<HeadingStyle>(null);
  const [commandState, setCommandState] = useState<EditorState>();
  const [pageTrigger, setPageTrigger] = useState<PageLinkTrigger | null>(null);
  const [pageRequest, setPageRequest] = useState<PageLinkRequest | null>(null);
  const [choosingDatabase, chooseDatabase] = useState(false);
  const [linkedViews, setLinkedViews] = useState<MountedDatabase[]>([]);
  const [pageIcons, setPageIcons] = useState<{ id: string; element: HTMLElement; key: number }[]>([]);
  const iconSequence = useRef(0);
  const linkedNotes = useMemo(() => pageIcons.length ? new Map(notebookNotes.map(entry => [entry.id, entry])) : null,
    [notebookNotes, pageIcons.length]);
  const [childLayout, setChildLayout] = useState<ChildLayoutView | null>(null);
  const [iconOpen, setIconOpen] = useState(false);
  const [editorError, setEditorError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const [copyState, setCopyState] = useState('');
  const [databaseError, setDatabaseError] = useState(false);
  const dock = useEditorDock(childLayout?.editor);
  const config = useMemo(() => readDatabaseData(databaseNote).config, [databaseNote.databaseData]);
  const converting = useRef<Database | undefined>(undefined);
  const [copyDatabase, setCopyDatabase] = useState<boolean>();
  const database = Boolean(config?.enabled);
  useTabPosition(positionKey, note.id, ready && !database ? childLayout?.editor : undefined, database);
  const parent = ancestors.at(-1);
  const fields = useMemo(() => entryFields(databaseNote, parent), [databaseNote, parent]);
  const propertiesOwner = useMemo(() => parent && readDatabaseData(parent).config?.enabled ? parent.id : note.id, [parent, note.id]);
  const propertiesKey = notebookStorageKey(notebookId, 'notes-properties-collapsed-' + propertiesOwner);
  const files = useMemo(() => noteAttachments(databaseNote), [databaseNote]);
  const media = useEditorMedia({notebookId, connection, files});
  const historyKey = JSON.stringify([notebookId, note.id]);
  const readKey = notebookStorageKey(notebookId, 'notes-reading-' + note.id);
  const [readOnly, setReadOnly] = useState(() => localStorage.getItem(readKey) === '1');
  const reading = readOnly && !database;
  const [panel,setPanel] = useState<DocumentAction>();
  const transfer = useRef<ReturnType<typeof captureSelection>>(undefined);
  const {headings, total, closed} = useMemo(() => structure(childLayout?.doc), [childLayout?.doc]);
  const backlinks = useMemo(() => activeNotes.flatMap(source => {
    const link = source.id !== note.id && entries.get(source.id)?.links?.find(link => link.id === note.id);
    return link ? [{note: source, excerpt: link.excerpt}] : [];
  }), [activeNotes, indexVersion, note.id]);
  const currentNotes = useRef(notebookNotes);
  currentNotes.current = notebookNotes;
  const showDock = !reading && !inTitle && !desktop && !database && ready && dock.visible && !drawerOpen && !iconOpen && !coverOpen;
  useLayoutEffect(() => {
    const heading = breadcrumbs.current?.closest('main')?.querySelector('.note-heading');
    const nav = breadcrumbs.current?.closest('header');
    if (!heading || !nav) return;
    const trail = breadcrumbs.current!;
    // Read geometry after layout, once per size change. Opening a document
    // should not force the browser to lay out the header before its body.
    let observer: IntersectionObserver | undefined;
    let bottom = -1;
    const sizes = new ResizeObserver(() => {
      const next = Math.max(0, nav.getBoundingClientRect().bottom);
      if (next !== bottom) {
        bottom = next;
        observer?.disconnect();
        observer = new IntersectionObserver(([entry]) => {
          if (entry) setCompact(entry.boundingClientRect.bottom <= bottom + 1);
        }, { rootMargin: '-' + bottom + 'px 0px 0px' });
        observer.observe(heading);
      }
      if (trail.scrollWidth > trail.clientWidth) trail.scrollLeft = trail.scrollWidth;
    });
    sizes.observe(nav);
    sizes.observe(trail);
    sizes.observe(trail.firstElementChild!);
    return () => { sizes.disconnect(); observer?.disconnect(); };
  }, [desktop, !!tabs]);
  const currentLabel = title.trim() || t("Bez tytułu");
  useLayoutEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    document.title = currentLabel + ' · Notes';
    return () => { document.title = 'Notes'; };
  }, [currentLabel]);

  const callbacks = useRef({ onSaved, onRecovery, desktop });
  callbacks.current = { onSaved, onRecovery, desktop };
  // Storage is independent of sidebar rendering. Collapse a burst of writes into one list refresh.
  const sidebar = useRef<{ timer?: number; note?: Note }>({});
  function refreshSidebar() {
    const pending = sidebar.current;
    clearTimeout(pending.timer);
    sidebar.current = {};
    if (pending.note) callbacks.current.onSaved(pending.note);
  }
  useEffect(() => () => { clearTimeout(sidebar.current.timer); }, []);
  const [writer] = useState(() => draftWriter(note, (base, next) => writeNote(notebookId, base, next),
    (result, final) => {
      if (result.copy || result.recovered) callbacks.current.onRecovery(result);
      if (final) {
        setSaveError(false);
        // A save may have waited behind a remote transaction. Incorporate its
        // merged content once the writer has drained, unless more input arrived.
        const candidate = draft.current;
        if (candidate.markdown !== result.saved.markdown || candidate.title !== result.saved.title) {
          queueMicrotask(() => {
            if (draft.current === candidate && !writer.busy() && writer.latest() === result.saved)
              receiveLatest.current(result.saved);
          });
        }
        if (callbacks.current.desktop) {
          sidebar.current.note = result.saved;
          sidebar.current.timer ??= window.setTimeout(refreshSidebar, 120);
        }
      }
    }, error => { console.error(error); setSaveError(true); }));

  function persist(candidate: Note) {
    return pendingWrite.current = writer.write(candidate);
  }

  function saveChange(change: Partial<Pick<Note, 'title' | 'markdown' | 'icon' | 'font'>>) {
    const current = draft.current;
    const candidate = { ...current, ...change };
    if (candidate.title === current.title && candidate.markdown === current.markdown &&
      candidate.icon === current.icon && candidate.font === current.font) {
      return;
    }
    candidate.updatedAt = Date.now();
    draft.current = candidate;
    void persist(candidate);
  }

  function toggleFont() {
    const next = draft.current.font === 'mono' ? 'sans' : 'mono';
    setFont(next);
    saveChange({ font: next });
  }

  async function saveCover(next?: Cover) {
    await pendingWrite.current;
    const previous = draft.current.coverData;
    const candidate = { ...draft.current, coverData: next && JSON.stringify(next), updatedAt: Date.now() };
    draft.current = candidate;
    if (!await persist(candidate)) {
      // Cancelling a failed crop must not save it with a later text edit.
      if (draft.current.coverData === candidate.coverData) draft.current = { ...draft.current, coverData: previous };
      return false;
    }
    setCover(next);
    return true;
  }

  useLayoutEffect(() => {
    if (!titleRequest) return;
    if (titleRequest.next) focusBody.current = true;
    if (titleRequest.value !== note.title) {
      setTitle(titleRequest.value);
      saveChange({ title: titleRequest.value });
    }
    titleRequest.consumed = true;
  }, []);
  const onMarkdown = useRef(saveChange);
  onMarkdown.current = saveChange;

  useLayoutEffect(() => {
    let active = true;
    if (pageIcons.length) setPageIcons([]);
    if (linkedViews.length) setLinkedViews([]);
    if (database && copyDatabase === undefined) {
      setChildLayout(null);
      setReady(false);
      return;
    }
    const container = database ? document.createElement('div') : root.current!;
    setEditorError(false);
    const selectBlock = blockSelectionShortcut();
    const originalMarkdown = draft.current.markdown;
    const initialMarkdown = database ? originalMarkdown : media.initialMarkdown(originalMarkdown);
    const instance = new CrepeBuilder({
      root: container,
      defaultValue: initialMarkdown,
      preserveSource: true,
    })
      .addFeature(listItem)
      .addFeature(linkTooltip, { inputPlaceholder: t("Wklej link…"), confirmButton: t("Potwierdź ⏎") })
      .addFeature(placeholder, { text: t("Zacznij pisać…"), mode: 'doc' });

    const extracted = extractionHistory((child,create) => {
      if (!active) return;
      onMarkdown.current({markdown:editedMarkdown(instance.getMarkdown())});
      void pendingWrite.current.then(async saved => { if (saved) await onExtraction(child,create); })
        .catch(() => setCopyState(t("Nie udało się zmienić podnotatki.")));
    });
    instance.editor.use(liveDecorations).use(extracted).use(toggleHeadingPlugins).use(childNoteLayoutPlugins).use(richLinkPlugins).use(labelledLinkIcons).use(taskListShortcut).use(typography).use(blockShortcuts)
      .use(codeBlockPlugins).use(imageBlockPlugins).use(writingBlockPlugins).use(editingPlugins).use(calloutPlugins).use(pageLinkPlugins).use(linkedViewPlugins).use(desktopBlockSelection).config((ctx) => {
      media.configure(ctx);
      ctx.set(listenerConfigCtx, { debounce: 36 });
      ctx.set(linkedViewCtx.key, (item,remove) => {
        if (!active) return;
        setLinkedViews(items=>remove ? items.filter(i=>i.key!==item.key)
          : items.some(i=>i.key===item.key) ? items.map(i=>i.key===item.key?item:i) : [...items,item]);
      });
      ctx.set(pageLinkIconCtx.key, (id, element) => {
        const mount = { id, element, key: ++iconSequence.current };
        if (active) setPageIcons(current => [...current, mount]);
        return () => { if (active) setPageIcons(current => current.filter(entry => entry !== mount)); };
      });
      ctx.update(editorViewOptionsCtx, (options) => ({
        ...options,
        handleKeyDown: (view, event) => {
          if (!view.editable) return false;
          if (selectBlock(view, event)) return true;
          if (event.key === 'Backspace' && !event.repeat && !event.isComposing && !event.shiftKey &&
              !event.ctrlKey && !event.metaKey && !event.altKey && undoShortcut(view)) return true;
          if (!event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey &&
              (event.key === 'Backspace' || event.key === 'Delete') && deleteSpecialContent(view, event.key === 'Backspace')) return true;
          return enterToggleBody(view, event) || splitTaskItem(ctx, view, event);
        },
        handleDOMEvents: {
          ...options.handleDOMEvents,
          beforeinput: (view, event) => {
            if (!view.editable) return false;
            if (event.cancelable && !event.isComposing && event.inputType === 'insertText' &&
                event.data && wrapSelection(view, event.data)) {
              event.preventDefault();
              return true;
            }
            if (event.cancelable && !event.isComposing &&
                (event.inputType === 'deleteContentBackward' || event.inputType === 'deleteContentForward') &&
                ((event.inputType === 'deleteContentBackward' && undoShortcut(view)) ||
                deleteSpecialContent(view, event.inputType === 'deleteContentBackward'))) {
              event.preventDefault();
              return true;
            }
            return options.handleDOMEvents?.beforeinput?.(view, event) ?? false;
          },
        },
        handlePaste: (view,event,slice) => {
          if (!view.editable || event.clipboardData?.files.length) return false;
          if (plainPaste(view,event)) return true;
          const address = event.clipboardData?.getData('text/plain').trim() ?? '';
          const id = pageLinkId(address);
          const target = id && currentNotes.current.find(n => n.id === id);
          if (target && !view.state.selection.$from.parent.type.spec.code) {
            const { from, to, $from, $to } = view.state.selection;
            const anchor = address.split('#')[1];
            const heading = anchor && headingTarget(entries.get(target.id)?.headings ?? [],anchor);
            insertPageLink(view,from,to,target.id,noteTitle(target) + (heading ? ' › ' + heading.title : ''),
              from !== to && $from.sameParent($to),anchor);
            return true;
          }
          return pasteTable(view,event) || pasteBareUrl(view,event) || pasteContent(ctx,view,event,slice);
        },
        scrollMargin: { top: 60, right: 12, bottom: 60, left: 12 },
      }));
    });

    function openLink(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const href = anchor?.getAttribute('href') ?? '';
      const internal = pageLinkId(href);
      const external = webUrl(href);
      if (!internal && !external) return;
      event.preventDefault();
      event.stopPropagation();
      if (internal) {
        if (!currentNotes.current.some(n => n.id === internal)) { setCopyState(t("Brak notatki")); return; }
        const anchor = href.split('#')[1];
        followLink.current(internal,anchor ? {id:internal,anchor} : undefined);
      }
      else if (external) {
        setLinkError(false);
        void openWebLink(external).catch(() => { if (active) setLinkError(true); });
      }
    }

    const removeTasks = taskPress(container, content => {
      const field = keyboardFocus.current;
      editor.current?.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const toggle = () => flipTaskCheckbox(ctx, view, content);
        // Commit any Android IME composition without opening the keyboard for an unfocused task.
        if (field && view.composing && view.hasFocus()) refreshAndroidFocus(view, field, toggle);
        else toggle();
      });
    });

    container.addEventListener('click', openLink, true);
    let frame = 0;
    let checkpoint = 0;
    const flush = () => editor.current?.editor.action(ctx => ctx.get(listenerCtx).flush());
    container.addEventListener('compositionend', flushAfterComposition);
    function flushAfterComposition() { queueMicrotask(flush); }
    function updateStyle(selection: Selection) {
      if (!active) return;
      const style = activeHeadingStyle(selection);
      setHeadingStyle((previous) => previous?.level === style?.level && previous?.toggle === style?.toggle ? previous : style);
    }
    instance.on((listener) => {
      listener.stateUpdated((ctx, state) => {
        if (!active) return;
        // Bound the delay even when input is faster than the Markdown debounce.
        if (!checkpoint) checkpoint = window.setTimeout(() => { checkpoint = 0; flush(); }, 180);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!active) return;
          const view = ctx.get(editorViewCtx);
          if (view.hasFocus()) showSelection(note.id, state.selection.anchor, state.selection.head);
          updateStyle(state.selection);
          setChildLayout(previous => previous?.doc === state.doc || view.isDestroyed ? previous : readChildLayoutView(view));
          if (!isDesktop.current) keepCaretVisible(view);
          const hasCommands = isDesktop.current || slashAt(state) || dateTrigger(state)!==undefined || document.querySelector('.editor-dock');
          setCommandState(hasCommands ? state : undefined);
          const next = pageLinkAt(state);
          setPageTrigger(previous => previous?.from === next?.from && previous?.to === next?.to &&
            previous?.query === next?.query ? previous : next);
        });
      });
      listener.markdownUpdated((ctx, markdown) => {
        if (original.current?.doc === ctx.get(editorViewCtx).state.doc && original.current.markdown === draft.current.markdown) return;
        if (active) onMarkdown.current({ markdown: editedMarkdown(markdown) });
      });
    });

    // When a tap closes the mobile drawer, let the compositor receive the
    // slide before Milkdown parses the document and measures its selection.
    const drawer = !desktop && !drawerOpen && document.querySelector('.note-drawer');
    const creation = instance.editor.remove([wrapInOrderedListInputRule, insertHrInputRule]).then(async () => {
      if (drawer && drawer.getAnimations().length) {
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      }
      if (active) await instance.create();
    }).then(() => {
      if (!active) return;
      instance.editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        if (!database) restoreUndo(historyKey, draft.current.markdown, view);
        original.current = { doc: view.state.doc, markdown: initialMarkdown };
        const { dom } = view;
        dom.setAttribute('role', 'textbox');
        dom.setAttribute('autocorrect', 'off');
        dom.setAttribute('aria-multiline', 'true');
        dom.setAttribute('aria-label', t("Treść notatki"));
        updateStyle(view.state.selection);
        if (converting.current && !database) {
          const previous = converting.current;
          converting.current = undefined;
          const savedView = localStorage.getItem(notebookStorageKey(notebookId, 'notes-database-view-' + note.id));
          const rows = childStatusRows(view, childrenNotes, previous, previous.views.find(entry => entry.id === savedView)?.groupBy);
          if (rows) moveChildRows(view, rows);
        }
        if (!database) setChildLayout(readChildLayoutView(view));
      });
      editor.current = instance;
      if (database) void copyNote(!!copyDatabase).finally(() => setCopyDatabase(undefined));
      else {
        if (initialMarkdown !== originalMarkdown && draft.current.markdown === originalMarkdown)
          onMarkdown.current({ markdown: initialMarkdown });
        setReady(true);
        if (focusBody.current && !document.querySelector('dialog[open]')) advance();
      }
    }).catch((error: unknown) => {
      console.error(error);
      if (active) {
        setEditorError(true);
        setCopyDatabase(undefined);
        if (database) setCopyState(t("Nie udało się skopiować notatki."));
      }
    });

    return () => {
      flush();
      if (!database && editor.current === instance)
        instance.editor.action(ctx => rememberUndo(historyKey,draft.current.markdown,ctx.get(editorViewCtx)));
      active = false;
      clearTimeout(checkpoint);
      cancelAnimationFrame(frame);
      removeTasks();
      container.removeEventListener('compositionend', flushAfterComposition);
      container.removeEventListener('click', openLink, true);
      editor.current = null;
      original.current = undefined;
      void creation.then(() => instance.destroy()).catch(console.error);
    };
  }, [database, copyDatabase]);

  useEffect(() => {
    const flush = () => {
      if (!editor.current || database) return;
      saveChange({ markdown: currentMarkdown() });
    };
    const hidden = () => { if (document.hidden) flush(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', flush);
    };
  }, [database]);

  useLayoutEffect(() => {
    const view = childLayout?.editor;
    if (!view || view.isDestroyed) return;
    view.setProps({editable: () => !reading});
    view.dom.setAttribute('aria-readonly', String(reading));
  }, [reading, childLayout?.editor]);

  useEffect(() => {
    if (!match || drawerOpen && !desktop || (!database && !ready)) return;
    if (childLayout && !goToMatch(childLayout.editor,match) && match.anchor) setCopyState(t("Brak nagłówka"));
    onMatch();
  }, [match, ready, desktop, drawerOpen, database, childLayout?.editor]);

  const language = currentLanguage();
  const configuredLanguage = useRef(language);
  useLayoutEffect(() => {
    if (!ready || language === configuredLanguage.current) return;
    configuredLanguage.current = language;
    editor.current?.editor.action(ctx => {
      ctx.update(placeholderConfig.key, config => ({ ...config, text: t("Zacznij pisać…") }));
      ctx.update(linkTooltipConfig.key, config => ({ ...config, inputPlaceholder: t("Wklej link…"), confirmButton: t("Potwierdź ⏎") }));
      const view = ctx.get(editorViewCtx);
      view.dom.setAttribute('aria-label', t("Treść notatki"));
      view.updateState(view.state);
    });
  }, [ready, language]);

  useEffect(() => {
    if (!copyState) return;
    const timer = window.setTimeout(() => setCopyState(''), 1800);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  async function afterSave(onSaved: (current: Note) => void | Promise<void>) {
    if (navigating.current) return false;
    navigating.current = true;
    try {
      dismissKeyboard();
      saveChange({ markdown: currentMarkdown() });
      let write: Promise<boolean>;
      let saved: boolean;
      do {
        write = pendingWrite.current;
        saved = await write;
      } while (write !== pendingWrite.current);
      if (saved) {
        refreshSidebar();
        await onSaved(writer.latest());
      }
      return saved;
    } finally {
      navigating.current = false;
    }
  }

  function openNotes() { void afterSave(onOpenNotes); }
  async function prepareShare() {
    let synced = false;
    const saved = await afterSave(async current => {
      onSaved(current);
      synced = await onShareSync();
    });
    return saved && synced;
  }
  followLink.current = onFollowNote;

  function changeNoteType() {
    setDatabaseError(false);
    void afterSave(async () => {
      try {
        converting.current = config?.enabled ? config : undefined;
        await onDatabase(toggleDatabase);
      } catch { converting.current = undefined; setDatabaseError(true); }
    });
  }

  function idle() {
    if (writer.busy() || navigating.current || saveError) return false;
    if (database) return true;
    const view = childLayout?.editor;
    return ready && !!view && !view.isDestroyed && !view.composing && currentMarkdown() === draft.current.markdown;
  }
  const receiveLatest = useRef<NoteEditorHandle['receive']>(() => false);
  receiveLatest.current = (next) => {
    if (draft.current.id !== next.id) return false;
    if (!idle()) return 'busy';
    if (!database && next.markdown !== draft.current.markdown) {
      try {
        editor.current!.editor.action(ctx => {
          const view = ctx.get(editorViewCtx);
          patchDocument(view, next.markdown, draft.current.markdown, ctx);
          original.current = { doc: view.state.doc, markdown: next.markdown };
        });
      } catch { return false; }
    }
    clearTimeout(sidebar.current.timer);
    sidebar.current = {};
    draft.current = next;
    writer.accept(next);
    setTitle(next.title);
    setIcon(next.icon);
    setCover(readCover(next.coverData));
    setFont(next.font);
    return true;
  };
  useImperativeHandle(ref, () => ({
    canReceive(previous) {
      const current = draft.current;
      return previous.id === current.id && previous.markdown === current.markdown && previous.title === current.title && idle();
    },
    receive: next => receiveLatest.current(next),
    commands() {
      if (database || !ready || !childLayout) return [];
      return [
        {label:t("Szukaj w notatce"),run:()=>documentAction('find')},
        {label:t("Statystyki"),run:()=>documentAction('stats')},
        {label:reading?t("Edytuj"):t("Tryb czytania"),run:()=>documentAction('reading')},
        ...(headings.length ? [{label:t("Spis treści"),run:()=>documentAction('outline')}] : []),
        ...(!reading && !inTemplateLibrary ? [{label:t("Nowa podnotatka"),run:()=>documentAction('subnote')}] : []),
        ...(total ? [{label:closed===total?t("Rozwiń wszystkie"):t("Zwiń wszystkie"),run:()=>foldSections(childLayout.editor,closed!==total)}] : []),
        {label:t("Kopiuj jako Markdown"),run:()=>void copyNote(true)},
        {label:t("Kopiuj jako zwykły tekst"),run:()=>void copyNote(false)},
      ];
    },
    leave: afterSave,
    getDraft() {
      return { ...draft.current, markdown: currentMarkdown() };
    },
    back(target) {
      const modal = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]:not(.note-drawer)')).at(-1);
      if (modal) modal.dispatchEvent(new Event('cancel', { cancelable: true }));
      else if (actions.current?.matches(':popover-open')) actions.current.hidePopover();
      else if (iconOpen) setIconOpen(false);
      else if (typeof target === 'function') target();
      else void openNotes();
    },
  }));

  async function copyNote(markdown: boolean) {
    const instance = editor.current;
    if (!instance) { if (database) setCopyDatabase(markdown); return; }
    try {
      const source = markdown ? instance.getMarkdown() : undefined;
      const string = instance.editor.action(ctx => copyChildLayout(ctx, ctx.get(editorViewCtx).state.doc, childrenNotes, source));
      await Clipboard.write({ string });
      setCopyState(markdown ? t("Skopiowano Markdown.") : t("Skopiowano zwykły tekst."));
    } catch (error) {
      console.error(error);
      setCopyState(t("Nie udało się skopiować notatki."));
    }
  }

  function runNoteAction(action: () => void) {
    actions.current?.hidePopover();
    action();
  }

  function openCover() { dismissKeyboard(); setCoverOpen(true); }
  function openIcon() { dismissKeyboard(); setIconOpen(true); }
  function openPageLink() {
    editor.current?.editor.action(ctx => setPageRequest(pageLinkRequest(ctx.get(editorViewCtx).state)));
  }

  function format(command: (ctx: Ctx) => void) {
    editor.current?.editor.action((ctx) => {
      ctx.get(editorViewCtx).focus();
      command(ctx);
    });
  }

  function hideAndroidHandle() {
    const field = keyboardFocus.current;
    if (!field) return;
    editor.current?.editor.action((ctx) => refreshAndroidFocus(ctx.get(editorViewCtx), field));
  }

  function documentAction(action:DocumentAction) {
    if (database || !childLayout) return;
    if (action === 'find') { window.dispatchEvent(new Event('notes-find')); return; }
    if (action === 'reading') {
      dismissKeyboard();
      setReadOnly(!reading);
      if (reading) localStorage.removeItem(readKey);
      else localStorage.setItem(readKey,'1');
      return;
    }
    if (action === 'subnote' || action === 'extract' || action === 'moveBlock') {
      if (reading) return;
      transfer.current = editor.current?.editor.action(ctx => captureSelection(ctx, action === 'subnote'));
      if (!transfer.current) return;
    }
    dismissKeyboard();
    setPanel(action);
  }
  const editingActions: EditingActions = {
    linked: () => { dismissKeyboard(); chooseDatabase(true); },
    table: insertSimpleTable, columns: insertColumns, gallery: insertGalleryBlock, file: insertFileBlock,
    subnote: () => documentAction('subnote'), extract: () => documentAction('extract'),
    move: () => documentAction('moveBlock'), report: setCopyState,
  };
  const closePanel = () => setPanel(undefined);
  return (
    <DatabaseRelations notes={activeNotes} onOpen={id=>followLink.current(id)}>
    <EntryHost.Provider value={{notes:activeNotes,run:onBatch,insert:onInsertEntry}}>
    <main data-current-note={note.id} data-reading={reading || undefined} className="screen editor-screen" data-dock={showDock} data-note-font={font} data-database={database || undefined}>
      {tabs}
      <header className="editor-nav">
        <div className="editor-nav-inner">
          <nav className="editor-location" aria-label={t("Ścieżka notatki")}>
            <SidebarButton expanded={desktop ? drawerOpen : undefined} onClick={desktop ? onToggleSidebar : openNotes} />
            <div className="note-breadcrumbs" ref={breadcrumbs}>
              <ol>
                {onOpenLibrary && <li>
                  <span className="crumb-separator" aria-hidden="true">/</span>
                  <Button className="note-crumb library-crumb" onClick={() => void afterSave(onOpenLibrary)}>
                    <span>{libraryLabel ?? t("Archiwum i szablony")}</span>
                  </Button>
                </li>}
                {ancestors.map(ancestor => {
                  const label = noteTitle(ancestor);
                  return <li key={ancestor.id}>
                    <span className="crumb-separator" aria-hidden="true">/</span>
                    <Button className="note-crumb" data-note-open-id={ancestor.id} title={label} onClick={() => followLink.current(ancestor.id)}>
                      <span>{label}</span>
                    </Button>
                  </li>;
                })}
                {compact && <li className="current-crumb">
                  <span className="crumb-separator" aria-hidden="true">/</span>
                  {!desktop && headings.length > 0
                    ? <button className="note-location-current" aria-label={t("Spis treści")} onClick={()=>documentAction('outline')}>{currentLabel}</button>
                    : <span className="note-location-current" aria-current="page" title={currentLabel}>{currentLabel}</span>}
                </li>}
              </ol>
            </div>
          </nav>
          <div className="editor-nav-actions">
            {connection && <LiveUsers view={childLayout?.editor} note={note.id}/>}
            {saveError ? (
              <Button className="retry-save" onClick={() => persist({ ...draft.current, markdown: currentMarkdown() })}>{t("Ponów zapis")}</Button>
            ) : null}
            <Button className="icon-button" aria-label={t("Opcje notatki")} title={t("Opcje notatki")} popoverTarget={actionsId}>
              <Ellipsis size={21} aria-hidden="true" />
            </Button>
            <div className="note-actions-menu" popover="auto" id={actionsId} ref={actions} role="group" aria-label={t("Opcje notatki")}
              onBeforeToggle={event => {
                if (event.newState === 'open') {
                  setCopyOptions(false);
                  event.currentTarget.scrollTop = 0;
                }
              }}>
              {!database && ready && <div className="note-action-group">
                <Button onClick={() => runNoteAction(() => documentAction('reading'))}>
                  {reading ? <Pencil size={17}/> : <BookOpen size={17}/>}{reading ? t("Edytuj") : t("Tryb czytania")}</Button>
                <Button onClick={() => runNoteAction(() => documentAction('find'))}><Search size={17}/>{t("Szukaj w notatce")}</Button>
                {headings.length > 0 && <Button onClick={() => runNoteAction(() => documentAction('outline'))}><ListTree size={17}/>{t("Spis treści")}</Button>}
                {total > 0 && <Button onClick={() => runNoteAction(() => foldSections(childLayout!.editor,closed !== total))}>
                  {closed === total ? <ChevronsUpDown size={17}/> : <ChevronsDownUp size={17}/>}{closed === total ? t("Rozwiń wszystkie") : t("Zwiń wszystkie")}</Button>}
                <Button onClick={() => runNoteAction(() => documentAction('stats'))}><ChartNoAxesColumn size={17}/>{t("Statystyki")}</Button>
              </div>}
              <div className="note-action-group">
                {connection && <Button onClick={() => runNoteAction(() => setHistoryOpen(true))}>
                  <History size={17}/>{t("Historia wersji")}</Button>}
                {!inTemplateLibrary && <Button onClick={() => runNoteAction(onTogglePin)}>
                  {pinned ? <PinOff size={17}/> : <Pin size={17}/>}{pinned ? t("Odepnij") : t("Przypnij")}
                </Button>}
                {!inTemplateLibrary && <Button onClick={() => runNoteAction(onMove)}><MoveRight size={17}/>{t("Przenieś do…")}</Button>}
                <Button className="note-copy-toggle" aria-expanded={copyOptions} onClick={() => setCopyOptions(!copyOptions)}
                  disabled={database ? copyDatabase !== undefined : !ready}>
                  <ClipboardCopy size={17}/>{t("Kopiuj jako")}<ChevronRight size={15}/>
                </Button>
                {copyOptions && <div className="note-copy-options" role="group" aria-label={t("Kopiuj jako")}>
                  <Button onClick={() => runNoteAction(() => void copyNote(true))} aria-label={t("Kopiuj jako Markdown")}>
                    <FileCode size={16}/>Markdown
                  </Button>
                  <Button onClick={() => runNoteAction(() => void copyNote(false))} aria-label={t("Kopiuj jako zwykły tekst")}>
                    <FileText size={16}/>{t("Zwykły tekst")}
                  </Button>
                </div>}
                {import.meta.env.MODE !== 'demo' && onArchive && <Button onClick={() => runNoteAction(() => setShareOpen(true))}>
                  <Share2 size={17}/>{t("Udostępnij...")}
                </Button>}
                {onWebsite && onArchive && !reading && <Button onClick={() => runNoteAction(() => void afterSave(onWebsite))}>
                  <Globe size={17}/>{t("Publikacja w witrynie…")}
                </Button>}
              </div>
              <div className="note-action-group">
                <Button onClick={() => runNoteAction(toggleFont)}>
                  <CaseSensitive size={18}/>{font === 'mono' ? t("Użyj Geist Sans") : t("Użyj Geist Mono")}
                </Button>
                {!reading && <Button onClick={() => runNoteAction(openCover)}>
                  <Image size={17}/>{cover ? t("Zmień okładkę...") : t("Dodaj okładkę")}
                </Button>}
                {onSaveTemplate && <Button onClick={() => runNoteAction(() => void afterSave(onSaveTemplate))}>
                  <FileCode size={17}/>{t("Zapisz jako szablon")}
                </Button>}
                {!reading && <Button onClick={() => runNoteAction(changeNoteType)}>
                  {database ? <FileText size={17}/> : <DatabaseIcon size={17}/>}
                  {database ? t("Zamień w notatkę") : t("Zamień w bazę danych")}
                </Button>}
              </div>
              <div className="note-action-group note-actions-footer">
                {onArchive && <Button className="note-action-archive" onClick={() => runNoteAction(() => void afterSave(onArchive))}>
                  <Archive size={17} aria-hidden="true" />{t("Archiwizuj")}
                </Button>}
                <Button className="note-action-delete" onClick={() => runNoteAction(() => void afterSave(onDelete))}>
                  <Trash2 size={17} aria-hidden="true" />{t("Usuń")}
                </Button>
              </div>
            </div>
            <span className="note-copy-feedback" role="status">{copyState}</span>
          </div>
        </div>
      </header>
      <section className="paper" aria-label={t("Notatka")}
        onFocus={event => {
          setInTitle(event.target.matches('.note-title'));
          if (desktop) onEditingChange(true);
        }}
        onBlur={desktop ? event => { if (!event.currentTarget.contains(event.relatedTarget)) onEditingChange(false); } : undefined}>
        {cover && (reading || coverOpen ? <NoteCover cover={cover} /> :
          <EditableCover cover={cover} desktop={desktop} onOpen={openCover} onSave={saveCover} />)}
        <NoteHeading icon={noteIcon({ ...note, icon }, database)} title={title} request={reading ? undefined : titleRequest} openIcon={reading ? undefined : openIcon}
          change={reading ? undefined : value => { setTitle(value); saveChange({ title: value }); }} next={reading ? undefined : advance} />
        {fields.length > 0 && <EntryProperties key={propertiesKey} storageKey={propertiesKey} reading={reading}
          note={databaseNote} properties={fields} onChange={onDatabaseValue} />}
        {databaseError ? <p className="library-message" role="alert">{t("Nie udało się zmienić typu notatki.")}</p> : null}
        {config?.enabled ? <DatabaseView positionKey={positionKey} notebookId={notebookId} id={note.id} config={config} entries={childrenNotes} onConfig={edit => onDatabase(current => current ? edit(current) : current)}
          onValue={onDatabaseValue} onOpen={id => followLink.current(id)} onCreate={values => void afterSave(() => onCreateEntry(values))}
          onTemplate={values => void afterSave(() => onEntryTemplate(values))} /> : null}
        {linkError ? <p className="library-message" role="alert">{t("Nie udało się otworzyć przeglądarki.")}</p> : null}
        {!database && editorError ? <p className="library-message" role="alert">{t("Nie udało się otworzyć edytora. Otwórz notatkę ponownie.")}</p> : null}
        {!database && <ChildNoteLayout view={childLayout} notes={childrenNotes} root={root} disabled={database} reading={reading} desktop={desktop}
          canAppend={id => id !== note.id && activeNotes.some(n => n.id === id && !readDatabaseData(n).config?.enabled)}
          onDropBlocks={async (id, range) => {
            const picked = editor.current?.editor.action(ctx => captureSelection(ctx, false, range));
            if (!picked) return;
            try {
              await onAppend(id, picked.markdown);
              picked.finish();
            } catch { setCopyState(t("Nie udało się przenieść bloków.")); }
          }}
          context={{ notebookId, notebookNotes, format, editingActions, placeNote: onPlaceNested, changeNoteType: onChangeNestedType,
            deleteNote: onDelete, openNoteTab: onOpenTab, report: setCopyState }}
          onOpen={id => followLink.current(id)} />}
        {database && <NoteAttachments notebookId={notebookId} connection={connection} files={files} onRemove={file =>
          onFiles(current => current.filter(entry => entry.id !== file.id || entry.name !== file.name))} />}
        <Backlinks links={backlinks} open={id => followLink.current(id,{id,link:note.id})}/>
        {!reading && (desktop || (!drawerOpen && commandState && slashAt(commandState))) && ready && !database && childLayout && !iconOpen && !coverOpen &&
          <DesktopEditorControls actions={editingActions} view={childLayout.editor} state={commandState ?? childLayout.editor.state}
            covered={Boolean(cover)} slashOnly={!desktop} format={format} openCover={openCover} openIcon={openIcon} openPageLink={openPageLink}
            makeDatabase={changeNoteType} copy={markdown => void copyNote(markdown)} />}
      </section>
      {coverOpen && <CoverDialog current={cover} connection={connection} onClose={() => setCoverOpen(false)} onSave={saveCover} />}
      {historyOpen && connection && <Suspense fallback={null}><LiveHistoryDialog connection={connection} note={note}
        onClose={() => setHistoryOpen(false)} onRestore={prior => {
          setHistoryOpen(false);
          void afterSave(() => onRestoreVersion(prior));
        }} /></Suspense>}
      {shareOpen && <Suspense fallback={null}><ShareNoteDialog id={note.id} connection={connection} database={config}
        onPrepare={prepareShare} onClose={() => setShareOpen(false)} /></Suspense>}
      {showDock ? <EditorToolbar actions={editingActions} state={childLayout!.editor.state} offset={dock.offset} format={format} headingStyle={headingStyle}
        onOpenMenu={hideAndroidHandle} onPageLink={openPageLink} /> : null}
      {!database && ready && childLayout && <>
        {!reading && <DateMentionControl view={childLayout.editor} trigger={commandState && dateTrigger(commandState)}/>}
        <ReferencePreview view={childLayout.editor} notes={notebookNotes} entries={entries}
          follow={(id,anchor)=>followLink.current(id,anchor ? {id,anchor} : undefined)} edit={setPageRequest} report={setCopyState}/>
        <EditingTools view={childLayout.editor} format={format} actions={editingActions}/>
        {panel === 'stats' && <StatsDialog view={childLayout.editor} close={closePanel}/>}
        {(panel === 'outline' || desktop && headings.length >= 2) && <NoteOutline view={childLayout.editor} headings={headings}
          noteId={note.id} close={closePanel} modal={panel === 'outline'} report={setCopyState}/>}
        {(panel === 'subnote' || panel === 'extract') && <NameDialog label={t("Nowa podnotatka")} initial={transfer.current?.title} close={closePanel}
          save={async title => {
            const selection = transfer.current!;
            const child = await onChild(title,selection.markdown);
            selection.finish(child);
          }}/>}
        {panel === 'moveBlock' && <DestinationDialog recent={recentIds} close={closePanel} notes={activeNotes.filter(n => n.id !== note.id && !readDatabaseData(n).config?.enabled)}
          choose={async n => {
            const selection = transfer.current!;
            await onAppend(n!.id,selection.markdown);
            selection.finish();
          }}/>}
      </>}
      {!reading && !database && ready && childLayout && !iconOpen && !coverOpen && (desktop || !drawerOpen) ?
        <PageLinkPicker entries={entries} version={indexVersion} currentId={note.id} headings={headings} create={onChild} view={childLayout.editor} notes={notebookNotes} trigger={pageTrigger} request={pageRequest} onClose={() => setPageRequest(null)} /> : null}
      {choosingDatabase && childLayout && <DatabasePicker editor={childLayout.editor} notes={activeNotes} close={()=>chooseDatabase(false)}/>}
      {linkedViews.map(item => createPortal(<LinkedDatabase item={item} notes={activeNotes} notebookId={notebookId}
        reading={reading} open={id=>followLink.current(id)} update={onDatabaseValue} revise={onSourceConfig}/>, item.element, 'db-'+item.key))}
      {pageIcons.map(({ id, element, key }) => {
        const target = linkedNotes?.get(id);
        const icon = noteIcon(target);
        return createPortal(<ReferenceLabel note={target} entry={entries.get(id)} element={element}><NoteIcon value={icon} size={15} /></ReferenceLabel>, element, String(key));
      })}
      {Capacitor.getPlatform() === 'android' ? (
        <textarea className="keyboard-focus" ref={keyboardFocus} tabIndex={-1} aria-label={t("Formatowanie")} />
      ) : null}
      {iconOpen && <IconPicker value={icon} onClose={() => { dismissKeyboard(); setIconOpen(false); }} onSelect={(value) => {
        dismissKeyboard();
        setIcon(value);
        saveChange({ icon: value });
        setIconOpen(false);
      }} />}
    </main>
    </EntryHost.Provider>
    </DatabaseRelations>
  );
}

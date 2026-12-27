import { useLiveName } from './live';
import type { Demo } from './demo/Demo';
import { withInlineAttachments } from './mediaFiles';
import type { NoteMatch } from './noteReferences';
import { CalendarDays, ListChecks, MoveRight } from 'lucide-react';
import { DailyOptions, DestinationDialog, NameDialog } from './NotebookPrompts';
import { AllTasks } from './AllTasks';
import { DailyNotes } from './DailyNotes';
import { dailyDate, dailyId, dailyNavigation, legacyJournal, localDateKey } from './dailyModel';
import { QuickSwitcher } from './QuickSwitcher';
import { useShortcuts } from './useShortcuts';
import './notebook.css';
import { NoteHeading, type TitleRequest } from './NoteHeading';
import { noteIcon } from './NoteIcon';
import { usePageTransition } from './pageTransition';
import type { SearchPosition } from './NoteSearch';
import { useNotebookSync } from './useNotebookSync';
import { useDrawerSwipe } from './useDrawerSwipe';
import { dateFormatter, t } from './language';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Archive, ArchiveRestore, ArrowUpRight, BookOpen, ChevronsUpDown, Pin, PinOff, RefreshCw, SquarePlus, Trash2, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArchiveView } from './ArchiveView';
import { noteAttachments } from './attachments';
import type { SharedCapture } from './captureModel';
import { encodeDatabaseData, moveItem, readDatabaseData, setCellValue, setDatabaseConfig, toggleDatabase, type Database, type Property, type Value, type Values } from './databaseModel';
import { NoteContextMenu, type NoteMenuAction, type NoteMenuTarget } from './NoteContextMenu';
import { preferredConnection, readRegistry, recoverableNotebooks, refreshNotebook, registryKey, type Notebook } from './notebooks';
import type { NoteEditorHandle } from './NoteEditor';
import type { DraftResult } from './draft';
import { AndroidUpdateNotice } from './androidUpdates';
import { NotesMenu } from './NotesMenu';
import { NotePreview, NoteSearch, SearchTrigger } from './NoteSearch';
import { NoteTabs } from './NoteTabs';
import { NewNoteButton, TemplatePicker, TemplatesList } from './NoteTemplates';
import { branchIds, compareNotes, moveNote, noteAncestors, partitionNotes, restoreNote, type Note, type NoteDrop } from './noteModel';
import { changeEntries, addQuickTask, appendMarkdown, dailyNote, replayExtraction, deleteNotes, insertNote, libraryHeaders, hydrate, notebookStorageKey, placeNestedNote, reviseDatabaseNote, saveQuickCapture, writeNoteLayout } from './notes';
import { NotesTree } from './NotesTree';
import { entryFields, isTemplate, templateData, templateLibrary } from './templateModel';
import { PinnedNotes } from './PinnedNotes';
import { recentSearchResults, useSearchIndex } from './searchIndex';
import { QuickCapture } from './QuickCapture';
import { sync } from './sync';
import { useNotebookTabs } from './useNotebookTabs';
import { browserTarget, useNoteHistory } from './useNoteHistory';
import { tabLibrarySection, type LibrarySection, type NoteTab } from './tabSession';
import { Button, SidebarButton, closeOnBackdrop, useModal } from './ui';
import { MarkdownWorkspace } from './MarkdownWorkspace';
import { NotebookPicker } from './NotebookPicker';
import { DeleteNoteDialog } from './DeleteNoteDialog';
import './desktop.css';
import './workspace.css';

const WebsiteDialog = lazy(() => import('./WebsiteDialog'));
let editorModule: Promise<typeof import('./NoteEditor')> | undefined;
function loadEditor() {
  return editorModule ??= import('./NoteEditor').catch(error => {
    editorModule = undefined;
    throw error;
  });
}
const recentLimit = 8;
const emptyNotes: Note[] = [];
const desktopQuery = '(min-width: 720px) and (hover: hover) and (pointer: fine)';

type Selection = Note | 'archive' | 'tasks' | 'daily' | null;

function useDesktopLayout() {
  const native = Capacitor.isNativePlatform();
  const [desktop, setDesktop] = useState(() => !native && matchMedia(desktopQuery).matches);
  useEffect(() => {
    if (native) return;
    const media = matchMedia(desktopQuery);
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [native]);
  return desktop;
}

function readNoteIds(storageKey: string) {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(stored) ? [...new Set(stored.filter((id): id is string => typeof id === 'string'))] : [];
  } catch { return []; }
}

export function NotesApp({ demo }: { demo?: Demo }) {
  const [registry, setRegistry] = useState(() => demo
    ? { activeId: demo.notebook.id, notebooks: [demo.notebook] } : readRegistry());
  const [pickerOpen, setPickerOpen] = useState(false);
  useEffect(() => {
    if (demo) return;
    const refresh = () => setRegistry(readRegistry());
    const changed = (event: StorageEvent) => { if (event.key === registryKey) refresh(); };
    window.addEventListener(registryKey, refresh);
    window.addEventListener('storage', changed);
    return () => {
      window.removeEventListener(registryKey, refresh);
      window.removeEventListener('storage', changed);
    };
  }, [demo]);
  const notebook = registry.notebooks.find(n => n.id === registry.activeId);
  const screen = <NotebookScreen demo={demo} key={notebook?.id ?? 'empty'} notebook={notebook} registry={registry}
    pickerOpen={pickerOpen} setPickerOpen={setPickerOpen} />;
  return demo || import.meta.env.MODE === 'demo' ? screen : <MarkdownWorkspace>{screen}</MarkdownWorkspace>;
}

function NotebookScreen({ demo, notebook, registry, pickerOpen, setPickerOpen }: {
  demo?: Demo;
  notebook?: Notebook; registry: ReturnType<typeof readRegistry>; pickerOpen: boolean; setPickerOpen: (open: boolean) => void;
}) {
  const notebookId = notebook?.id ?? 'empty';
  const desktop = useDesktopLayout();
  const optionsKey = notebookStorageKey(notebookId,'notes-tools');
  const [options,setOptions] = useState(() => {
    const off = readNoteIds(optionsKey);
    return {tasks:!off.includes('tasks'), daily:!off.includes('daily')};
  });
  const [dailyMonth,setDailyMonth] = useState<string>();
  const [dailyOpen,setDailyOpen] = useState(false);
  const [daily,setDaily] = useState(() => ({
    parent:localStorage.getItem(optionsKey+'-parent') ?? '',
    template:localStorage.getItem(optionsKey+'-template') ?? '',
  }));
  const [taskPrompt, setTaskPrompt] = useState(false);
  const [commandsOpen,setCommandsOpen] = useState(false);
  const [quickSwitch,setQuickSwitch] = useState(false);
  const pinsKey = notebookStorageKey(notebookId, 'notes-sidebar-pins');
  const recentKey = notebookStorageKey(notebookId, 'notes-recent');
  const tabsKey = notebookStorageKey(notebookId, 'notes-desktop-tabs');
  const config = notebook?.connection;
  const liveName = useLiveName(notebookId);
  const currentNotebook = useRef(notebook);
  currentNotebook.current = notebook;
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [recovery, setRecovery] = useState<DraftResult>();
  const [selection, setSelection] = useState<Selection>(null);
  const [librarySection, setLibrarySection] = useState<LibrarySection>('archive');
  const [templatePicker, setTemplatePicker] = useState<{ parentId: string | null; values: Values }>();
  const desktopSidebar = useState(true);
  const mobileDrawer = useState(!desktop && !demo);
  const [drawerOpen, setDrawerOpen] = desktop ? desktopSidebar : mobileDrawer;
  const [drawerReady, setDrawerReady] = useState(false);
  const [desktopEditingId, setDesktopEditingId] = useState<string>();
  const [websiteId, setWebsiteId] = useState<string>();
  const [context, setContext] = useState<NoteMenuTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [syncStatus, setSyncStatus] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<number>();
  const [syncError, setSyncError] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const [pinnedIds, setPinnedIds] = useState(() => readNoteIds(pinsKey));
  const [recentIds, setRecentIds] = useState(() => readNoteIds(recentKey).slice(0, recentLimit));
  const [creating, setCreating] = useState<Note>();
  const titleRequest = useRef<TitleRequest | undefined>(undefined);
  const journey = useRef<Array<{ page: string } | { results: SearchPosition }>>([]);
  const [returnSearch, setReturnSearch] = useState<SearchPosition>();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchSession, setSearchSession] = useState(0);
  const [searchDraft, setSearchDraft] = useState<Note>();
  const [searchArrival, setSearchArrival] = useState(false);
  const drawer = useModal(drawerOpen && !desktop);
  const editor = useRef<NoteEditorHandle>(null);
  const syncIcon = useRef<SVGSVGElement>(null);
  const manualSync = useRef(false);
  const nativeBack = useRef(() => {});
  const searchShortcut = useRef<() => boolean>(() => false);
  const pendingWrite = useRef(false);
  const currentPins = useRef(pinnedIds);
  currentPins.current = pinnedIds;
  const activeNote = typeof selection === 'string' ? null : selection;
  const editing = useRef<string | null>(null);
  const editingNote = desktop ? !!activeNote && desktopEditingId === activeNote.id : !drawerOpen;
  // The saved editor is inert behind the website dialog. Let sync replace it with the imported database.
  editing.current = editingNote && !websiteId ? activeNote?.id ?? null : null;
  const selected = useRef(activeNote?.id);
  selected.current = activeNote?.id;
  const { regularNotes, templates, templateIds } = useMemo(() => templateLibrary(notes ?? emptyNotes), [notes]);
  const index = useSearchIndex(notebookId, regularNotes, recentIds, searchOpen || selection === 'tasks' || selection === 'daily' || (desktop && !activeNote), searchOpen ? searchDraft : undefined, notes !== null);
  const [searchMatch, setSearchMatch] = useState<NoteMatch>();
  const [moveTarget, setMoveTarget] = useState<Note>();
  const notesById = useMemo(() => new Map((notes ?? []).map(note => [note.id, note])), [notes]);
  const { visibleNotes, archivedNotes, archiveIds } = useMemo(() => partitionNotes(regularNotes), [regularNotes]);
  const {tree, journals} = useMemo(() => dailyNavigation(visibleNotes, options.daily), [visibleNotes,options.daily]);
  const destinations = useMemo(() => journals.size ? visibleNotes.filter(n => !journals.has(n.id)) : visibleNotes, [visibleNotes,journals]);
  const searchable = useMemo(() => journals.size ? regularNotes.filter(n => !journals.has(n.id)) : regularNotes, [regularNotes,journals]);
  const visibleById = useMemo(() => new Map(destinations.map(note => [note.id, note])), [destinations]);
  const pinnedNotes = pinnedIds.map(id => visibleById.get(id)).filter((note): note is Note => !!note);
  const deleteIds = deleteTarget && notes ? branchIds(notes, [deleteTarget.id]) : null;

  const childrenNotes = useMemo(() => activeNote ? (notes ?? []).filter(({ parentId, id }) =>
    parentId === activeNote.id && archiveIds.has(id) === archiveIds.has(activeNote.id) &&
    templateIds.has(id) === templateIds.has(activeNote.id)) : [], [notes, activeNote?.id, archiveIds, templateIds]);
  const ancestors = useMemo(() => activeNote ? noteAncestors(notes ?? [], activeNote.id) : emptyNotes, [notes, activeNote?.id]);
  const [NoteEditor, setEditor] = useState<typeof import('./NoteEditor').NoteEditor>();
  const rememberIcon = usePageTransition(activeNote?.id, activeNote?.partial || !NoteEditor);
  type Prepared = { note: Note; body: Promise<Note[]>; time: number; loaded?: Note };
  const prefetched = useRef<Prepared | undefined>(undefined);
  function prepared(note: Note) {
    const pre = prefetched.current;
    return pre?.note === note && performance.now() - pre.time < 1000 ? pre : undefined;
  }
  function prepare(note: Note) {
    if (!note.partial) return;
    const existing = prepared(note);
    if (existing) return existing;
    const pre: Prepared = { note, body: hydrate(notebookId, [note]), time: performance.now() };
    prefetched.current = pre;
    // A native read often completes between pointer down and click. Only reuse
    // it for this exact header, never after a sync replaces the record.
    void pre.body.then(([body]) => { pre.loaded = body; }, () => {
      if (prefetched.current === pre) prefetched.current = undefined;
    });
    return pre;
  }
  useEffect(() => {
    if (NoteEditor) return;
    let live = true;
    const load = () => void loadEditor().then(module => {
      if (live) setEditor(() => module.NoteEditor);
    }).catch(error => {
      if (live) setError(t("Nie udało się otworzyć edytora. Otwórz notatkę ponownie."));
      console.error(error);
    });
    // Let the mobile drawer paint first. An actual open always takes priority.
    if (desktop || !drawerOpen) {
      load();
      return () => { live = false; };
    }
    const timer = window.setTimeout(load, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [NoteEditor, desktop, drawerOpen]);
  useEffect(() => {
    if (!activeNote?.partial || (!desktop && drawerOpen)) return;
    let live = true;
    const body = prepared(activeNote)?.body ?? hydrate(notebookId, [activeNote]);
    prefetched.current = undefined;
    void body.then(([note]) => {
      if (live && note) setSelection(current => current === activeNote ? note : current);
    }).catch(() => { if (live) { setError(t("Nie udało się otworzyć notatek.")); setDrawerOpen(true); } });
    return () => { live = false; };
  }, [activeNote, desktop, drawerOpen, notebookId]);

  const tabTarget = selection === 'daily' ? ':daily' : selection === 'tasks' ? ':tasks' : selection === 'archive' ? ':' + librarySection : activeNote?.id ?? null;
  const { tabs, activeTab, setActiveTab, tabsReady, blankTab, restoreTabs, appendTab, removeTab, moveTab } =
    useNotebookTabs(tabsKey, desktop, tabTarget);
  const latestNotes = useRef(notesById);
  latestNotes.current = notesById;
  const linkRequest = useRef(0);
  useLayoutEffect(() => () => { linkRequest.current++; },
    [activeNote, activeTab, editorVersion, drawerOpen, searchOpen, creating]);
  useLayoutEffect(() => {
    if (!activeNote && (desktop || selection === 'daily' || selection === 'tasks')) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [desktop, tabTarget]);

  useEffect(() => {
    try { localStorage.setItem(pinsKey, JSON.stringify(pinnedIds)); } catch { /* Keep pins available in this session. */ }
  }, [pinnedIds, pinsKey]);

  useEffect(() => {
    function syncPins(event: StorageEvent) { if (event.key === pinsKey) setPinnedIds(readNoteIds(pinsKey)); }
    window.addEventListener('storage', syncPins);
    return () => window.removeEventListener('storage', syncPins);
  }, [pinsKey]);

  useEffect(() => {
    try { localStorage.setItem(recentKey, JSON.stringify(recentIds)); } catch { /* Keep recents available in this session. */ }
  }, [recentIds, recentKey]);

  function rememberRecent(id: string) {
    if (templateIds.has(id) || recentIds[0] === id) return;
    setRecentIds(ids => [id, ...ids.filter(previous => previous !== id)].slice(0, recentLimit));
  }
  useEffect(() => {
    if (activeNote) rememberRecent(activeNote.id);
  }, [activeNote?.id, templateIds]);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k' ||
          event.isComposing || event.repeat || !searchShortcut.current()) return;
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  }, []);

  const { cancelSwipe, scrim } = useDrawerSwipe(drawer, async () => {
    if (creating) return;
    if (editor.current) await editor.current.leave(openDrawer);
    else setDrawerOpen(true);
  }, () => setDrawerOpen(false));
  nativeBack.current = () => {
    if (creating) return;
    const dialog = Array.from(document.querySelectorAll('dialog[open]:not(.note-drawer)')).at(-1);
    if (dialog) {
      // Use the same dismissal (including busy guards) as Escape and the close button.
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    }
    else if (drawerOpen) setDrawerOpen(false);
    else if (!desktop && journey.current.length) {
      const retrace = () => {
        while (journey.current.length) {
          const previous = journey.current.pop()!;
          if ('results' in previous) {
            setSearchDraft(undefined);
            setReturnSearch(previous.results);
            setSearchSession(old => old + 1);
            setSearchOpen(true);
            return;
          }
          if (previous.page === ':tasks' || previous.page === ':daily') {
            const view = previous.page === ':tasks' ? 'tasks' : 'daily';
            if (!options[view]) continue;
            if (editor.current) void editor.current.leave(saved => {updateList(saved);showView(view);})
              .then(ok => {if (!ok) journey.current.push(previous);});
            else showView(view);
            return;
          }
          const target = notesById.get(previous.page);
          if (!target || target.id === activeNote?.id) continue;
          if (!editor.current) openNote(target);
          else void followNote(target.id, undefined, true).then(ok => {
            if (!ok && selected.current === activeNote?.id) journey.current.push(previous);
          });
          return;
        }
        setDrawerOpen(true);
      };
      if (editor.current) editor.current.back(retrace);
      else retrace();
    }
    else if (editor.current) editor.current.back();
    else if (activeNote?.partial) setDrawerOpen(true);
    else if (typeof selection === 'string') setDrawerOpen(true);
    else void App.exitApp();
  };

  function firstSelection(entries: Note[], dailyEnabled = options.daily): Selection {
    const { visibleNotes, archivedNotes } = partitionNotes(templateLibrary(entries).regularNotes);
    const {tree,journals} = dailyNavigation(visibleNotes,dailyEnabled);
    const byId = new Map(visibleNotes.map(note => [note.id, note]));
    for (const id of currentPins.current) {
      const note = byId.get(id);
      if (note && !journals.has(id)) return note;
    }

    let firstRoot: Note | undefined;
    for (const note of tree) {
      if (note.parentId && byId.has(note.parentId)) continue;
      if (!firstRoot || compareNotes(note, firstRoot) < 0) firstRoot = note;
    }
    return firstRoot ?? (dailyEnabled && visibleNotes.length ? 'daily' : archivedNotes.length ? 'archive' : null);
  }

  useEffect(() => {
    function fromFolder(event: Event) {
      const detail = (event as CustomEvent<{notebook: string; before?: Note; updates: Note[]}>).detail;
      if (detail.notebook !== notebookId) return;
      const { before, updates } = detail;
      const changed = new Set(updates.map(n => n.id));
      setNotes(previous => [...(previous ?? []).filter(n => !changed.has(n.id)), ...updates].sort(compareNotes));
      const active = updates.find(n => n.id === selected.current);
      if (active && before) {
        const draft = editor.current?.getDraft();
        if (draft && draft.updatedAt > before.updatedAt) return;
        setSelection(active);
        if (!editor.current?.receive(active)) setEditorVersion(v => v + 1);
      } else if (!selected.current && !blankTab.current) {
        setSelection(current => current ?? updates[0] ?? null);
      }
    }
    window.addEventListener('notes-folder-edit', fromFolder);
    return () => window.removeEventListener('notes-folder-edit', fromFolder);
  }, [notebookId]);

  const capturedDuringLoad = useRef(new Map<string, Note>());
  async function loadNotes() {
    setError('');
    try {
      let entries = notebook ? await libraryHeaders(notebookId) : [];
      const captured = capturedDuringLoad.current;
      if (captured.size) {
        entries = [...entries.filter(n => !captured.has(n.id)), ...captured.values()].sort(compareNotes);
        captured.clear();
      }
      setNotes(entries);
      if (demo && !entries.length) setDrawerOpen(true);
      const byId = new Map(entries.map(note => [note.id, note]));
      const oldJournals = options.daily && entries.some(n=>legacyJournal(n.id))
        ? dailyNavigation(partitionNotes(templateLibrary(entries).regularNotes).visibleNotes,true).journals : undefined;
      const link = browserTarget(notebookId);
      const requested = link && byId.has(link) && !oldJournals?.has(link) ? link : undefined;
      const tab = restoreTabs(byId, oldJournals, requested);
      if (!desktop && requested) setDrawerOpen(false);
      if (!desktop && tab?.target === null) setDrawerOpen(true);
      if (tab) {
        const section = tabLibrarySection(tab.target);
        if (tab.target === ':daily' && options.daily) setSelection('daily');
        else if (tab.target === ':tasks' && options.tasks) setSelection('tasks');
        else if (tab.target === ':daily' || tab.target === ':tasks') setSelection(firstSelection(entries));
        else if (section) openLibrary(section);
        else {
          blankTab.current = tab.target === null;
          setSelection(tab.target === null ? null : byId.get(tab.target) ?? null);
        }
      } else {
        setSelection(firstSelection(entries));
      }
    } catch (error) {
      console.error(error);
      setError(t("Nie udało się otworzyć notatek."));
    }
  }

  function applyRemote(entries: Note[] | undefined, changed: Set<string>, updated: Note[], fork?: Note) {
    setNotes(current => entries ?? [...(current ?? []).filter(n => !changed.has(n.id)), ...updated].sort(compareNotes));
    if (fork) setRecovery({ saved: fork, copy: fork });
    const id = selected.current;
    if (id && changed.has(id)) {
      const next = updated.find(n => n.id === id);
      if (next && editor.current?.receive(next)) setSelection(next);
      else {
        setSelection(next ?? firstSelection(entries ?? updated));
        setEditorVersion(v => v + 1);
      }
    } else if (!id && !blankTab.current) {
      setSelection(current => current ?? firstSelection(entries ?? updated));
    }
  }
  async function captureShare(destination: Notebook, capture: SharedCapture) {
    const save = async () => {
      const result = await saveQuickCapture(destination.id, capture);
      if (destination.id !== notebookId || !result.changed.size) return;
      if (!notes) for (const note of result.entries) capturedDuringLoad.current.set(note.id, note);
      setNotes(previous => [...(previous ?? []).filter(n => !result.changed.has(n.id)), ...result.entries].sort(compareNotes));
      const active = result.entries.find(n => n.id === selected.current);
      if (active) {
        setSelection(active);
        setEditorVersion(v => v + 1);
      } else if (!selected.current) setSelection(current => current ?? firstSelection(result.entries));
    };
    if (!editor.current) {
      await save();
      return;
    }
    const saved = await editor.current.leave(async note => {
      updateList(note);
      await save();
    });
    if (!saved) throw new Error('Pending note changes could not be saved');
  }

  const running = useRef<Promise<boolean> | null>(null);
  const queuedSync = useRef(false);
  const lastRefresh = useRef(0);
  const retryTimer = useRef(0);
  const disposed = useRef(false);
  useEffect(() => {
    disposed.current = false;
    return () => { disposed.current = true; clearTimeout(retryTimer.current); };
  }, []);
  function runSync(): Promise<boolean> {
    const current = currentNotebook.current;
    if (!current?.connection || disposed.current) return Promise.resolve(false);
    if (running.current) {
      queuedSync.current = true;
      return running.current;
    }
    setSyncing(true);
    if (Date.now() - lastRefresh.current > 30000) {
      lastRefresh.current = Date.now();
      void refreshNotebook(current, () => currentNotebook.current === current).catch(() => {});
    }
    running.current = sync(notebookId, current.connection, applyRemote, () => editing.current,
      liveName === null ? undefined : existing => !!editor.current?.canReceive(existing),
      () => {
        clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => void runSync(), 500);
      }).then(synced => {
      if (!synced) return false;
      setSyncError(false);
      setLastSyncedAt(Date.now());
      setSyncStatus('');
      return true;
    }).catch((e: unknown) => {
      setSyncError(true);
      setSyncStatus(e instanceof Error && !(e instanceof TypeError) && e.name !== 'TimeoutError'
        ? e.message : t("Brak połączenia. Notes ponowi synchronizację."));
      return false;
    }).finally(() => {
      running.current = null;
      if (queuedSync.current) {
        queuedSync.current = false;
        void runSync();
      } else setSyncing(false);
    });
    return running.current;
  }

  async function tapSync() {
    if (!config) { setPickerOpen(true); return; }
    const icon = syncIcon.current;
    if (manualSync.current || !icon) return;
    manualSync.current = true;
    try {
      icon.getAnimations().forEach(animation => animation.cancel());
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const easing = getComputedStyle(icon).getPropertyValue('--ease-circ-out').trim();
      const turn = reducedMotion ? undefined : icon.animate(
        [{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }],
        { duration: 240, easing, id: 'notes-sync-turn' },
      );
      const [synced] = await Promise.all([runSync(), turn?.finished.catch(() => {})]);
      if (synced && icon.isConnected) {
        const green = getComputedStyle(icon).getPropertyValue('--tone-green').trim();
        const idle = getComputedStyle(icon).getPropertyValue('--muted').trim();
        const flash = [{ color: green }, { color: idle }];
        icon.animate(reducedMotion ? flash : [
          { color: green, transform: 'scale(1)' },
          { color: green, transform: 'scale(1.38)', offset: .33 },
          { color: idle, transform: 'scale(1)' },
        ], { duration: 380, id: 'notes-sync-success' });
      }
    } finally { manualSync.current = false; }
  }
  useNotebookSync(notebookId, config, editing.current, liveName,
    !websiteId && (desktop || !drawerOpen) ? activeNote?.id ?? null : null, runSync, (ids, updates) => {
    const changed = new Set(ids);
    setNotes(previous => [...(previous ?? []).filter(n => !changed.has(n.id)), ...updates].sort(compareNotes));
    const active = selected.current;
    if (active && changed.has(active) && !editing.current) {
      setSelection(updates.find(n => n.id === active) ?? null);
      setEditorVersion(v => v + 1);
    }
  });

  useEffect(() => {
    // On a notebook switch the drawer must enter the top layer before the picker.
    setDrawerReady(true);
    void loadNotes();
    function backKey(event: KeyboardEvent) {
      if (!event.defaultPrevented && event.key === 'Escape' && drawer.current && !drawer.current.open &&
          !document.querySelector('dialog[open], :popover-open') && journey.current.length) {
        // Escape belongs to the page we are leaving, not the restored search dialog.
        event.preventDefault();
        nativeBack.current();
      }
    }
    window.addEventListener('keydown', backKey);
    const back = Capacitor.isNativePlatform() ? App.addListener('backButton', () => nativeBack.current()) : undefined;
    return () => {
      window.removeEventListener('keydown', backKey);
      void back?.then((listener) => listener.remove()).catch(console.error);
    };
  }, [drawer]);

  function openNote(note: Note, source?: 'search' | 'tab') {
    blankTab.current = false;
    const changed = activeNote?.id !== note.id;
    if (desktop && changed && source !== 'tab') {
      const existing = tabs.find(tab => tab.target === note.id);
      if (existing) setActiveTab(existing.id);
    }
    if (titleRequest.current?.id !== note.id) titleRequest.current = undefined;
    if (changed || activeNote?.partial) {
      rememberRecent(note.id);
      const loaded = prepared(note)?.loaded;
      if (loaded) prefetched.current = undefined;
      setSelection(loaded ?? note);
    }
    setSearchArrival(source === 'search' && changed);
    if (!desktop) setDrawerOpen(false);
  }

  // Keep the source editor mounted during the read. Flush edits *after* the
  // read so typing during a slow load can't be left behind. A later choice wins.
  async function followNote(id: string, match?: NoteMatch, back = false) {
    const target = notesById.get(id);
    if (!target) return false;
    const request = ++linkRequest.current;
    const pre = prepare(target);
    let linked: Note;
    try {
      linked = pre ? pre.loaded ?? (await pre.body)[0]! : target;
    } catch {
      if (request === linkRequest.current) {
        setError(t("Nie udało się otworzyć notatek."));
        setDrawerOpen(true);
      }
      return false;
    }
    const valid = () => request === linkRequest.current && latestNotes.current.get(id) === target;
    if (!valid() || !editor.current) return false;
    if (pre && prefetched.current === pre) prefetched.current = undefined;
    return editor.current.leave(current => {
      if (!valid()) return;
      updateList(current);
      if (!back && !desktop && id !== current.id) {
        journey.current = [...journey.current, { page: current.id }].slice(-32);
      }
      setSearchMatch(match);
      openNote(linked);
    });
  }

  function showSearch(mode?: 'commands'|'quick') {
    if (!notebook || creating || notes === null || pickerOpen || deleteTarget ||
        document.querySelector('dialog[open]:not(.note-drawer, .search-dialog)')) return false;
    if (searchOpen) {
      document.querySelector<HTMLInputElement>('.search-dialog[open] input')?.focus();
      return true;
    }
    setCommandsOpen(mode === 'commands');
    setQuickSwitch(mode === 'quick');
    setReturnSearch(undefined);
    const draft = desktop || !drawerOpen ? editor.current?.getDraft() : undefined;
    const record = draft && notesById.get(draft.id);
    const saved = record?.partial ? activeNote : record;
    setSearchDraft(draft && saved && (draft.title !== saved.title || draft.icon !== saved.icon ||
      draft.markdown !== saved.markdown) ? draft : undefined);
    setContext(null);
    setSearchSession(current => current + 1);
    setSearchOpen(true);
    return true;
  }
  searchShortcut.current = showSearch;
  useEffect(() => {
    function quick(event: KeyboardEvent) {
      if (event.isComposing || event.repeat || !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'p') return;
      if (showSearch(event.shiftKey ? 'commands' : 'quick')) { event.preventDefault(); event.stopPropagation(); }
    }
    window.addEventListener('keydown',quick,true);
    return () => window.removeEventListener('keydown',quick,true);
  });

  async function openSearchResult(result: Note, position: SearchPosition, query?: string) {
    const target = notes?.find(note => note.id === result.id);
    if (!target) return false;
    prepare(target);
    const navigate = () => {
      if (!desktop) {
        journey.current.push({ results: position });
        journey.current = journey.current.slice(-32);
      }
      setSearchOpen(false);
      setSearchMatch(query ? {id: target.id, query} : undefined);
      openNote(target, 'search');
    };
    if (target.id !== activeNote?.id && editor.current && (desktop || !drawerOpen)) {
      return await editor.current.leave(current => {
        updateList(current);
        navigate();
      });
    }
    navigate();
    return true;
  }

  function fromSidebar(action: (saved?: Note) => void) {
    if (creating) return;
    if ((desktop || !drawerOpen) && editor.current) void editor.current.leave(note => {
      updateList(note);
      action(note);
    });
    else action();
  }

  function selectNote(note: Note) {
    journey.current = [];
    if (activeNote !== note) prepare(note);
    if (activeNote?.id === note.id) openNote(note);
    else fromSidebar(() => openNote(note));
  }

  function activateTab(tab: NoteTab, saved?: Note) {
    setActiveTab(tab.id);
    setSearchArrival(false);
    const section = tabLibrarySection(tab.target);
    if (tab.target === ':tasks' && options.tasks) showView('tasks');
    else if (tab.target === ':daily' && options.daily) showView('daily');
    else if (section) openLibrary(section);
    else {
      const note = notesById.get(tab.target ?? '');
      if (note && saved && note.id === saved.id) setSelection(saved);
      else if (note) openNote(note, 'tab');
      else if (!note) {
        blankTab.current = true;
        setSelection(null);
      }
    }
  }

  useNoteHistory(notebookId, tabsReady, !desktop && drawerOpen ? ':drawer' : tabTarget, async () => {
    if (creating) return false;
    return editor.current ? editor.current.leave(updateList) : true;
  }, target => {
    const section = tabLibrarySection(target);
    const note = target && notesById.get(target);
    if (note) openNote(note);
    else if (target === ':drawer' && !desktop) setDrawerOpen(true);
    else if (section) openLibrary(section);
    else if (target === ':daily' && options.daily) showView('daily');
    else if (target === ':tasks' && options.tasks) showView('tasks');
    else if (target === null && desktop && tabs.length > 1) {
      activateTab(tabs.find(tab => tab.target === null) ?? { id: activeTab, target: null });
    } else return false;
    journey.current = [];
    setSearchOpen(false);
    setContext(null);
    return true;
  });

  function openLibrary(section: LibrarySection) {
    blankTab.current = false;
    setLibrarySection(section);
    setSelection('archive');
    if (!desktop) dismissDrawer();
  }

  function addTab(note?: Note) {
    if (!desktop) return;
    setContext(null);
    fromSidebar(saved => activateTab(appendTab(note?.id ?? null), saved));
  }

  function closeTab(id: string) {
    const close = (saved?: Note) => {
      const next = removeTab(id);
      if (next) activateTab(next, saved);
    };
    if (id === activeTab) fromSidebar(close);
    else close();
  }

  async function mutate(work: () => Promise<void>, failure: string, report = setError) {
    if (pendingWrite.current) return;
    pendingWrite.current = true;
    setBusy(true);
    report('');
    try {
      await work();
    } catch (error) {
      console.error(error);
      report(failure);
    } finally {
      pendingWrite.current = false;
      setBusy(false);
    }
  }

  function createNote(parentId: string | null = null, values: Values = {}, source?: Note, template = false) {
    if (!notebook || pendingWrite.current || creating) return;
    const position = template ? (templates.at(0)?.position ?? 0) - 1
      : parentId === null ? visibleNotes.reduce((first, note) => note.parentId === null ? Math.min(first, note.position) : first, 0) - 1
      : visibleNotes.reduce((last, note) => note.parentId === parentId ? Math.max(last, note.position) : last, -1) + 1;
    if (source?.partial) {
      void hydrate(notebookId, [source]).then(([full]) => createNote(parentId, values, full, template))
        .catch(() => setError(t("Nie udało się utworzyć notatki.")));
      return;
    }
    const fields = source ? entryFields(source, notesById.get(source.parentId ?? '')) : [];
    const note: Note = {
      id: crypto.randomUUID(), title: source?.title ?? '', markdown: source?.markdown ?? '', icon: source?.icon ?? null, font: source?.font ?? 'sans',
      archivedAt: null, parentId, position, updatedAt: Date.now(),
      coverData: source?.coverData,
      databaseData: source || template || Object.keys(values).length ? templateData(source, fields, values, template) : undefined,
    };
    void loadEditor().catch(console.error);
    if (!source) {
      // The title can accept input even while the SQLite/IndexedDB writer is busy.
      titleRequest.current = { id: note.id, value: note.title };
      setCreating(note);
      if (!desktop) setDrawerOpen(false);
    }
    commitNewNote(note);
  }

  function commitNewNote(note: Note) {
    void mutate(async () => {
      const request = titleRequest.current;
      const initial = request?.id === note.id ? { ...note, title: request.value } : note;
      await insertNote(notebookId, initial);
      setNotes(current => [initial, ...(current ?? [])]);
      setCreating(undefined);
      if (!desktop) journey.current = note.parentId ? [{ page: note.parentId }] : [];
      openNote(initial);
    }, t("Nie udało się utworzyć notatki."));
  }

  function showView(view: 'tasks' | 'daily') {
    blankTab.current = false;
    journey.current = [];
    setSelection(view);
    if (!desktop) setDrawerOpen(false);
  }

  function taskInbox() {
    const base = 'notes-tasks';
    let id = base;
    for (let suffix = 2; notesById.has(id); suffix++) {
      const current = visibleById.get(id);
      if (current && !readDatabaseData(current).config?.enabled) break;
      id = base + '-' + suffix;
    }
    return id;
  }

  function openDay(note: Note) {
    if (!desktop) journey.current = options.daily ? [{page:':daily'}] : [];
    openNote(note);
  }

  function showToday() {
    void mutate(async () => {
      const now = new Date();
      const key = localDateKey(now);
      if (archiveIds.has(dailyId(key))) { openLibrary('archive'); return; }
      const title = dateFormatter({day:'numeric', month:'long',year:'numeric'}).format(now);
      const { selected, updates } = await dailyNote(notebookId, {
        date: key, title, template: daily.template || undefined,
        parent: visibleById.has(daily.parent) ? daily.parent : null,
      });
      if (updates.length) setNotes(current =>
        [...(current ?? []).filter(n => !updates.some(update => update.id === n.id)),...updates].sort(compareNotes));
      openDay(selected);
    },t("Nie udało się utworzyć notatki."));
  }

  function launch(action:string) {
    if (action === 'search') { showSearch(); return; }
    if (action === 'task') { setTaskPrompt(true); return; }
    const run = () => action === 'today' ? showToday() : createNote();
    fromSidebar(run);
  }
  useShortcuts(Boolean(notebook && notes && !creating && !pickerOpen && !busy), launch);

  function moveTemplate(id: string, target: string) {
    const reordered = [...templates];
    const from = reordered.findIndex(note => note.id === id);
    const to = reordered.findIndex(note => note.id === target);
    if (from < 0 || to < 0 || from === to) return;
    reordered.splice(to, 0, reordered.splice(from, 1)[0]!);
    void mutate(() => applyLayout(reordered.map((note, position) => ({ ...note, position }))), t("Nie udało się przenieść szablonu."));
  }

  function saveAsTemplate(note: Note) {
    void mutate(async () => {
      const saved = await reviseDatabaseNote(notebookId, note.id, current => isTemplate(current) ? current : {
        ...current, parentId: null, position: (templates[0]?.position ?? 0) - 1,
        archivedAt: current.archivedAt ?? (archiveIds.has(current.id) ? Date.now() : null),
        databaseData: templateData(current, entryFields(current, notesById.get(current.parentId ?? '')), {}, true),
      });
      setNotes(current => (current ?? []).map(entry => entry.id === saved.id ? saved : entry));
      setSelection(saved);
      setEditorVersion(version => version + 1);
    }, t("Nie udało się zapisać szablonu."));
  }

  async function applyLayout(next: Note[]) {
    await writeNoteLayout(notebookId, notes ?? [], next);
    const layout = new Map(next.map((note) => [note.id, note]));
    setNotes((current) => (current ?? []).map((note) => {
      const entry = layout.get(note.id);
      if (!entry || (note.parentId === entry.parentId && note.position === entry.position && note.archivedAt === entry.archivedAt)) return note;
      return { ...note, parentId: entry.parentId, position: entry.position, archivedAt: entry.archivedAt };
    }).sort(compareNotes));
  }

  function move(id: string, drop: NoteDrop) {
    if (!notes) return;
    const next = moveNote(notes, id, drop);
    if (next !== notes) return mutate(() => applyLayout(next), t("Nie udało się przenieść notatki."));
  }

  function archive(note: Note) {
    if (!notes) return;
    const archivedAt = Date.now();
    const next = notes.map((entry) => entry.id === note.id ? { ...entry, archivedAt } : entry);
    void mutate(async () => {
      await applyLayout(next);
      if (activeNote && !archiveIds.has(activeNote.id) && partitionNotes(next).archiveIds.has(activeNote.id)) {
        setSelection(firstSelection(next));
      }
    }, t("Nie udało się zarchiwizować notatki."));
  }

  function restore(note: Note) {
    if (!notes) return;
    const next = restoreNote(notes, note.id);
    if (next !== notes) return mutate(() => applyLayout(next), t("Nie udało się przywrócić notatki."));
  }

  function requestDelete(note: Note) {
    setDeleteError('');
    setDeleteTarget(note);
  }

  function confirmDelete() {
    if (!notes || !deleteTarget || !deleteIds) return;
    const keep = ({ id }: Note) => !deleteIds.has(id);
    const parentId = notesById.get(deleteTarget.id)?.parentId;
    const parent = parentId ? notesById.get(parentId) : undefined;
    void mutate(async () => {
      await deleteNotes(notebookId, deleteIds);
      setNotes((current) => (current ?? []).filter(keep));
      setPinnedIds(current => current.filter(id => !deleteIds.has(id)));
      setRecentIds(current => current.filter(id => !deleteIds.has(id)));
      if (activeNote && deleteIds.has(activeNote.id)) {
        if (parent && keep(parent) && !templateIds.has(deleteTarget.id) && readDatabaseData(parent).config?.enabled) {
          if (desktop && tabs.some(tab => tab.id !== activeTab && tab.target === parent.id)) removeTab(activeTab);
          journey.current = journey.current.filter(step => !('page' in step) || !deleteIds.has(step.page));
          setSearchMatch(undefined);
          openNote(parent);
        } else setSelection(firstSelection(notes.filter(keep)));
      }
      setDeleteTarget(null);
    }, t("Nie udało się usunąć notatki."), setDeleteError);
  }

  function updateList(note: Note) {
    const { id, title, markdown, icon, font, coverData, updatedAt } = note;
    setNotes(current => {
      const index = current?.findIndex(item => item.id === id) ?? -1;
      const item = current?.[index];
      if (!current || !item || item.updatedAt > updatedAt || (item.title === title && item.icon === icon &&
          item.font === font && item.updatedAt === updatedAt && (item.partial ||
            item.markdown === markdown && item.coverData === coverData))) return current;
      const next = [...current];
      next[index] = { ...item, partial: false, title, markdown, icon, font, coverData, updatedAt, databaseData: note.databaseData };
      const updated = next[index]!;
      if ((index > 0 && compareNotes(next[index-1]!, updated) > 0) ||
          (index+1 < next.length && compareNotes(updated, next[index+1]!) > 0)) next.sort(compareNotes);
      return next;
    });
  }

  function openDrawer(note: Note) {
    updateList(note);
    setDrawerOpen(true);
  }

  async function reviseDatabase(id: string, revise: (note: Note) => Note) {
    const saved = await reviseDatabaseNote(notebookId, id, revise);
    setNotes(current => (current ?? []).map(note => note.id === id ? {
      ...note, title: saved.title, icon: saved.icon, databaseData: saved.databaseData, updatedAt: saved.updatedAt,
    } : note).sort(compareNotes));
  }

  function dismissDrawer() {
    if (desktop && document.activeElement?.closest('#notes-sidebar')) {
      document.querySelector<HTMLButtonElement>('.screen [aria-controls="notes-sidebar"]')?.focus({ preventScroll: true });
    }
    setDrawerOpen(false);
    setContext(null);
  }
  function toggleSidebar() { if (creating) return; if (drawerOpen && desktop) dismissDrawer(); else setDrawerOpen(true); }

  function togglePin(id: string) {
    setPinnedIds(current => current.includes(id) ? current.filter(entry => entry !== id) : [...current, id]);
  }

  function movePin(id: string, targetId: string) {
    setPinnedIds(current => {
      const from = current.indexOf(id);
      const to = current.indexOf(targetId);
      return moveItem(current, from, to - from);
    });
  }

  const syncMessage = syncing ? t("Synchronizowanie…") : syncStatus || (lastSyncedAt
    ? t("Ostatnia synchronizacja {0}", dateFormatter({ hour: '2-digit', minute: '2-digit' }).format(lastSyncedAt)) : '');
  function noteActions(note: Note): NoteMenuAction[] {
    const navigation: NoteMenuAction[] = [
      { label: t("Otwórz"), icon: ArrowUpRight, run: () => selectNote(note) },
      { label: t("Otwórz w nowej karcie"), icon: SquarePlus, run: () => addTab(note) },
    ];
    const remove: NoteMenuAction = { label: t("Usuń"), icon: Trash2, danger: true, run: () => requestDelete(note) };
    if (templateIds.has(note.id)) return [...navigation, remove];
    const pinned = pinnedIds.includes(note.id);
    const archived = archiveIds.has(note.id);
    const primary: NoteMenuAction = archived
      ? { label: t("Przywróć"), icon: ArchiveRestore, run: () => fromSidebar(() => restore(note)) }
      : { label: t("Archiwizuj"), icon: Archive, run: () => fromSidebar(() => archive(note)) };
    return [
      ...navigation,
      ...(!archived ? [{label:t("Przenieś do…"),icon:MoveRight,run:() => setMoveTarget(note)}] : []),
      ...(!archived ? [{ label: pinned ? t("Odepnij") : t("Przypnij"), icon: pinned ? PinOff : Pin, run: () => togglePin(note.id) }] : []),
      primary,
      remove,
    ];
  }

  const openMenu = desktop ? setContext : undefined;
  const tabRow = desktop && tabsReady && tabs.length > 1 ? <NoteTabs tabs={tabs} active={activeTab} notes={notesById}
    onOpen={tab => { if (tab.id !== activeTab) fromSidebar(saved => activateTab(tab, saved)); }} onClose={closeTab}
    onAdd={() => addTab()} onMove={moveTab} /> : null;
  const destination = creating ?? activeNote;
  const request = destination && titleRequest.current?.id === destination.id && !titleRequest.current.consumed
    ? titleRequest.current : undefined;
  const heading = destination && <main className="screen editor-screen" data-note-font={destination.font}>
    {tabRow}
    <header className="editor-nav"><div className="editor-nav-inner">
      <SidebarButton expanded={desktop ? drawerOpen : undefined} onClick={toggleSidebar} />
    </div></header>
    <section className="paper">
      <NoteHeading key={destination.id} icon={noteIcon(destination)} title={destination.title} request={request} />
      {creating && !busy && error && <div className="library-message" role="alert">
        <p>{error}</p>
        <Button className="retry-save" onClick={() => commitNewNote(creating)}>{t("Ponów zapis")}</Button>
        <Button className="retry-save" onClick={() => {
          titleRequest.current = undefined;
          setCreating(undefined);
          setError('');
          if (!desktop) setDrawerOpen(true);
        }}>{t("Anuluj")}</Button>
      </div>}
    </section>
  </main>;
  const editorLibrary = activeNote && (templateIds.has(activeNote.id) ? 'templates' :
    archiveIds.has(activeNote.id) ? 'archive' : undefined);
  const dailyCrumb = !editorLibrary && options.daily && activeNote && (dailyDate(activeNote.id) || ancestors.some(n=>dailyDate(n.id)));
  const breadcrumbs = useMemo(() => journals.size ? ancestors.filter(n=>!journals.has(n.id)) : ancestors, [ancestors,journals]);
  const newTabCards = useMemo(() => desktop && selection === null && tabs.length > 1
    ? recentSearchResults(visibleNotes, recentIds.filter(id => visibleById.has(id)).slice(0, 3), index.entries) : [],
  [desktop, selection, tabs.length, visibleNotes, visibleById, recentIds, index.version]);
  const templateActions = {
    notes: templates,
    onEdit: (note: Note) => { setTemplatePicker(undefined); selectNote(note); },
    onDelete: requestDelete,
    onAdd: () => { setTemplatePicker(undefined); fromSidebar(() => createNote(null, {}, undefined, true)); },
  };
  function noteTarget(target: EventTarget | null) {
    const trigger = target instanceof Element ? target.closest<HTMLElement>('[data-note-open-id]:not(:disabled)') : null;
    const note = trigger && notesById.get(trigger.dataset.noteOpenId ?? '');
    return trigger && note ? { trigger, note } : undefined;
  }
  const moveDestinations = useMemo(() => {
    if (!moveTarget) return [];
    const excluded = branchIds(notes ?? [],[moveTarget.id]);
    return destinations.filter(n => !excluded.has(n.id));
  },[notes,destinations,moveTarget]);
  const commands = [
    {label:t("Nowa notatka"), run:() => launch('new')},
    ...(options.daily ? [{label:t("Notatki dzienne"), run:() => fromSidebar(() => showView('daily'))},
      {label:t("Dzisiaj"), run:() => launch('today')}] : []),
    ...(options.tasks ? [{label:t("Wszystkie zadania"),run:() => fromSidebar(() => showView('tasks'))},
      {label:t("Nowe zadanie"),run:() => launch('task')}] : []),
    ...(activeNote ? [
      {label:pinnedIds.includes(activeNote.id) ? t("Odepnij") : t("Przypnij"), run:()=>togglePin(activeNote.id)},
      {label:t("Przenieś do…"),run:()=>setMoveTarget(activeNote)},
    ] : []),
    ...(desktop && activeNote ? [{label:t("Otwórz w nowej karcie"),run:()=>addTab(activeNote)}] : []),
    ...(searchOpen && (desktop || !drawerOpen) ? editor.current?.commands() ?? [] : []),
  ];
  const sidebar = <>
    {/* Give showModal a neutral first target without adding a keyboard stop. */}
    <header className="library-header" tabIndex={desktop ? undefined : -1}>
      <NotesMenu headingId="drawer-title" options={options} configure={()=>setDailyOpen(true)} toggle={key => {
        const next = { ...options, [key]: !options[key] };
        setOptions(next);
        localStorage.setItem(optionsKey, JSON.stringify(Object.keys(next).filter(k => !next[k as keyof typeof next])));
        if ((selection === 'tasks' || selection === 'daily') && !next[selection])
          setSelection(firstSelection(notes ?? [],next.daily));
      }}/>
      <div className="library-actions">
        <NewNoteButton className="primary-button" onNew={() => fromSidebar(() => createNote())}
          onTemplate={() => fromSidebar(() => setTemplatePicker({ parentId: null, values: {} }))} disabled={!notebook || busy || notes === null} />
        <Button className="icon-button" aria-label={t("Zamknij listę notatek")} title={t("Zamknij listę notatek")}
          onMouseDown={desktop ? event => event.preventDefault() : undefined} onClick={dismissDrawer}>
          <X size={20} aria-hidden="true" />
        </Button>
      </div>
    </header>
    <div className="library-body">
      {error ? <p className="library-message" role="alert">{error}</p> : null}
      {error && !notes ? <Button className="primary-button retry-library" onClick={loadNotes}>{t("Spróbuj ponownie")}</Button> : null}
      <PinnedNotes notes={pinnedNotes} activeId={activeNote?.id} busy={busy} onOpen={selectNote} onMove={movePin}
        onMenu={openMenu} onUnpin={togglePin} onRearrange={cancelSwipe} />
      {notebook && notes && <div className="notebook-tools">
        {options.tasks && <Button className="note-row" aria-current={selection === 'tasks' ? 'page' : undefined}
          onClick={() => fromSidebar(() => showView('tasks'))}><ListChecks size={16}/><span className="note-row-title">{t("Wszystkie zadania")}</span></Button>}
        {options.daily && <Button className="note-row" aria-current={selection === 'daily' ? 'page' : undefined}
          onClick={() => fromSidebar(() => showView('daily'))}>
          <CalendarDays size={16}/><span className="note-row-title">{t("Notatki dzienne")}</span></Button>}
      </div>}
      {tree.length ? <NotesTree notebookId={notebookId} notes={tree} activeId={activeNote?.id} open={drawerOpen} busy={busy}
        onOpen={selectNote} onMove={move} onArchive={note => fromSidebar(() => archive(note))} onDelete={requestDelete}
        onMenu={openMenu} onRearrange={cancelSwipe} /> : null}
    </div>
    <footer className="archive-divider">
      <AndroidUpdateNotice />
      {notebook && <SearchTrigger disabled={notes === null} onClick={showSearch} />}
      <div className="notebook-row">
        <Button className="note-row" aria-haspopup="dialog" aria-label={demo ? t("Demo · Zapisano lokalnie") : notebook ? t("Zmień notes — ") + notebook.name : t("Otwórz listę notesów")}
          onClick={() => fromSidebar(() => setPickerOpen(true))}>
          <BookOpen size={16} aria-hidden="true" /><span className="note-row-title">{demo ? t("Demo · Zapisano lokalnie") : notebook?.name ?? t("Notesy")}</span>
          <ChevronsUpDown size={15} aria-hidden="true" />
        </Button>
        {!demo && notebook && <Button className="icon-button notebook-sync" aria-busy={syncing} data-error={syncError || undefined}
          title={syncMessage || (config ? t("Synchronizuj notes") : t("Połącz notes z serwerem"))}
          aria-label={config ? t("Synchronizuj notes") : t("Połącz notes z serwerem")}
          onClick={() => void tapSync()}>
          <RefreshCw ref={syncIcon} size={15} aria-hidden="true" />
        </Button>}
      </div>
      {notebook && <Button className="note-row" aria-current={selection === 'archive' ? 'page' : undefined}
        onClick={() => fromSidebar(() => openLibrary(librarySection))}>
        <Archive size={16} aria-hidden="true" /><span className="note-row-title">{t("Archiwum i szablony")}</span>
      </Button>}
    </footer>
  </>;

  return (
    <div className="notes-layout" data-desktop={desktop || undefined} data-sidebar={desktop && drawerOpen || undefined}
      onPointerDownCapture={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        const target = noteTarget(event.target);
        if (target && (target.note.id !== activeNote?.id || activeNote.partial)) prepare(target.note);
      }}
      onClickCapture={event => {
        if (!(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLElement>('[data-note-open-id], [data-search-id]');
        const id = link?.dataset.noteOpenId ?? link?.dataset.searchId;
        if (!link || !id || id === activeNote?.id) return;
        if (link.matches('.child-link, .note-page-link, [data-search-id]')) rememberIcon(link, id);
        const destination = notesById.get(id);
        if (destination && !link.closest('.note-drawer,.search-dialog')) prepare(destination);
      }}
      onMouseDownCapture={desktop ? event => { if (event.button === 1 && noteTarget(event.target)) event.preventDefault(); } : undefined}
      onAuxClick={desktop ? event => {
        const target = event.button === 1 && noteTarget(event.target);
        if (target) { event.preventDefault(); addTab(target.note); }
      } : undefined}
      onContextMenu={desktop ? event => {
        const target = !event.defaultPrevented && noteTarget(event.target);
        if (target) {
          event.preventDefault();
          setContext({ ...target, point: { x: event.clientX, y: event.clientY } });
        }
      } : undefined}
      data-search-arrival={searchArrival || undefined} onAnimationEnd={event => {
        if (event.animationName === 'search-note-arrive') setSearchArrival(false);
      }}>
      {creating ? heading : selection === 'daily' ? (
        <DailyNotes notebook={notebookId} notes={visibleNotes} entries={index.entries} archiveIds={archiveIds} tabs={tabRow}
          sidebar={toggleSidebar} expanded={desktop ? drawerOpen : undefined} busy={busy} error={drawerOpen ? '' : error}
          month={dailyMonth} move={setDailyMonth} showToday={showToday} open={openDay} />
      ) : selection === 'tasks' ? (
        <AllTasks onRearrange={cancelSwipe} notebook={notebookId} notes={visibleNotes} entries={index.entries} version={index.version} indexing={index.indexing}
          tabs={tabRow} sidebar={toggleSidebar} expanded={desktop ? drawerOpen : undefined} update={updateList}
          open={(target,task) => {
            if (!desktop) journey.current = [{page:':tasks'}];
            setSearchMatch(task === undefined ? undefined : {id:target.id,task});
            openNote(target);
          }}/>
      ) : selection === 'archive' ? (
        <ArchiveView notes={archivedNotes} busy={busy} error={drawerOpen ? '' : error} onOpen={selectNote} tabs={tabRow}
          section={librarySection} onSection={setLibrarySection}
          templates={<TemplatesList {...templateActions} onMove={moveTemplate} />}
          sidebarExpanded={desktop ? drawerOpen : undefined} onOpenNotes={toggleSidebar} onRestore={restore} onDelete={requestDelete} onMenu={openMenu} />
      ) : activeNote && (activeNote.partial || !NoteEditor) ? heading : activeNote && NoteEditor ? (
        <NoteEditor titleRequest={request} match={searchMatch?.id === activeNote.id ? searchMatch : undefined} onMatch={() => setSearchMatch(undefined)} positionKey={desktop ? tabsKey + ':position:' + activeTab : tabsKey + ':mobile:' + activeNote.id}
          key={activeTab + ':' + activeNote.id + ':' + editorVersion} notebookId={notebookId} connection={config} note={activeNote}
          tabs={tabRow} onOpenTab={desktop ? addTab : undefined}
          onRestoreVersion={prior => commitNewNote({
            ...prior, id: crypto.randomUUID(), title: prior.title + t(" (przywrócona)"), archivedAt: null,
            parentId: null, position: 0, updatedAt: Date.now(),
          })}
          onSaveTemplate={templateIds.has(activeNote.id) ? undefined : saveAsTemplate}
          inTemplateLibrary={editorLibrary === 'templates'}
          libraryLabel={dailyCrumb ? t("Notatki dzienne") : undefined}
          onOpenLibrary={editorLibrary ? () => openLibrary(editorLibrary) : dailyCrumb ? saved => {
            updateList(saved);
            showView('daily');
          } : undefined}
          drawerOpen={drawerOpen} desktop={desktop} onOpenNotes={openDrawer} onToggleSidebar={toggleSidebar}
          onRecovery={result => {
            const extra = result.copy ?? result.saved;
            setNotes(previous => [...(previous ?? []).filter(n => n.id !== extra.id), extra].sort(compareNotes));
            if (result.recovered) setSelection(result.saved);
            setRecovery(result);
          }}
          onEditingChange={focused => setDesktopEditingId(focused ? activeNote.id : undefined)} onSaved={updateList} ref={editor}
          onArchive={editorLibrary ? undefined : archive} onDelete={requestDelete} onShareSync={runSync}
          onWebsite={config && !demo && import.meta.env.MODE !== 'demo' ? saved => {
            updateList(saved);
            setWebsiteId(saved.id);
          } : undefined}
          databaseNote={notesById.get(activeNote.id) ?? activeNote}
          pinned={pinnedIds.includes(activeNote.id)} onTogglePin={() => togglePin(activeNote.id)}
          ancestors={breadcrumbs}
          recentIds={recentIds} entries={index.entries} indexVersion={index.version} activeNotes={visibleNotes}
          onMove={() => setMoveTarget(activeNote)}
          onChild={async (title, markdown = '') => {
            const child = withInlineAttachments({ id: crypto.randomUUID(), title, markdown, icon: null, font: activeNote.font,
              position: childrenNotes.reduce((min,n) => Math.min(min,n.position),0) - 1,
              archivedAt:null, updatedAt:Date.now(), parentId:activeNote.id });
            try { await insertNote(notebookId,child); }
            catch (error) { setError(t("Nie udało się utworzyć notatki.")); throw error; }
            setNotes(current => [...(current ?? []),child].sort(compareNotes));
            return child;
          }}
          onExtraction={async (child,create) => {
            if (await replayExtraction(notebookId,child,create)) setNotes(current => {
              const records = (current ?? []).filter(n => n.id !== child.id);
              return create ? [...records,child].sort(compareNotes) : records;
            });
          }}
          onAppend={async (id, body) => updateList(await appendMarkdown(notebookId,id,body))}
          notebookNotes={regularNotes}
          onPlaceNested={async (source, cut, afterId) => {
            const placed = await placeNestedNote(notebookId, activeNote.id, afterId, source, cut);
            setNotes(await libraryHeaders(notebookId));
            return placed;
          }}
          onChangeNestedType={child => reviseDatabase(child.id, note => setDatabaseConfig(note, toggleDatabase))}
          childrenNotes={childrenNotes}
          onDatabase={(revise: (config?: Database) => Database | undefined) => reviseDatabase(activeNote.id, note => setDatabaseConfig(note, revise))}
          onDatabaseValue={(id: string, property: Property, value: Value) => reviseDatabase(id, note => setCellValue(note, property, value))}
          onFiles={update => reviseDatabase(activeNote.id, note => ({
            ...note, databaseData: encodeDatabaseData({ ...readDatabaseData(note), files: update(noteAttachments(note)) }),
          }))}
          onBatch={async (source,ids,change) => {
            const updates = await changeEntries(notebookId,source,ids,change);
            const changed = new Set(updates.map(n => n.id));
            setNotes(current => [...(current ?? []).filter(n => !changed.has(n.id)), ...updates].sort(compareNotes));
          }}
          onSourceConfig={(id,edit) => reviseDatabase(id, n => setDatabaseConfig(n,current => {
            if (!current?.enabled) throw new Error('Missing database');
            return edit(current);
          }))}
          onCreateEntry={values => createNote(activeNote.id, values)}
          onInsertEntry={async entry => {
            await insertNote(notebookId, entry);
            setNotes(current => [...(current ?? []), entry].sort(compareNotes));
          }}
          onEntryTemplate={values => setTemplatePicker({ parentId: activeNote.id, values })}
          onFollowNote={followNote} />
      ) : (
        <main className="screen">
          {tabRow}
          <header className="editor-nav">
            <div className="editor-nav-inner">
              <SidebarButton expanded={desktop ? drawerOpen : undefined} onClick={toggleSidebar} />
            </div>
          </header>
          {desktop && tabsReady && tabs.length > 1 && <div className="new-tab-content" aria-label={t("Ostatnio otwierane notatki")}>
            {newTabCards.map(result => <button type="button" className="search-result new-tab-card" data-note-open-id={result.note.id}
              key={result.note.id} onClick={() => selectNote(result.note)}><NotePreview result={result} /></button>)}
          </div>}
        </main>
      )}
      {desktop ? <aside className="note-drawer notes-sidebar" id="notes-sidebar" aria-labelledby="drawer-title" hidden={!drawerOpen}>
        {sidebar}
      </aside> : <dialog ref={drawer} className="note-drawer" aria-labelledby="drawer-title"
        onKeyDownCapture={(event) => {
          if (event.key === 'Escape' && event.currentTarget.querySelector('[data-moving="true"]')) event.preventDefault();
        }}
        onCancel={(event) => { event.preventDefault(); dismissDrawer(); }}
        onClick={(event) => closeOnBackdrop(event, dismissDrawer)}>
        {sidebar}
      </dialog>}
      {!desktop && <div className="drawer-scrim" ref={scrim} aria-hidden="true" />}
      <QuickSwitcher active={activeNote?.id} notes={visibleById} recent={recentIds} desktop={desktop}
        disabled={!!creating || busy || searchOpen || (!desktop && drawerOpen)}
        onSwitch={target => {
          prepare(target);
          if (!editor.current) { openNote(target); return; }
          void editor.current.leave(saved => {
            updateList(saved);
            if (!desktop) journey.current = [...journey.current,{page:saved.id}].slice(-32);
            openNote(target);
          });
        }}/>
      {dailyOpen && <DailyOptions value={daily} notes={destinations} templates={templates} close={()=>setDailyOpen(false)}
        change={next=>{
          setDaily(next);
          localStorage.setItem(optionsKey+'-parent',next.parent);
          localStorage.setItem(optionsKey+'-template',next.template);
        }}/>}
      {taskPrompt && <NameDialog label={t("Nowe zadanie")} close={() => setTaskPrompt(false)} save={async task => {
        const inbox = taskInbox();
        if (activeNote?.id === inbox && editor.current && !await editor.current.leave(updateList)) throw new Error('Pending write');
        const selected = await addQuickTask(notebookId, inbox, task);
        setNotes(current => [...(current ?? []).filter(n => n.id !== selected.id),selected].sort(compareNotes));
        if (activeNote?.id === selected.id) { setSelection(selected); setEditorVersion(v => v+1); }
      }}/>}
      {moveTarget && notes && <DestinationDialog recent={recentIds} root close={() => setMoveTarget(undefined)}
        notes={moveDestinations} choose={async target => {
          const next = target ? moveNote(notes,moveTarget.id,{kind:'inside',id:target.id}) :
            notes.map(n => n.id === moveTarget.id ? {...n,parentId:null, position:Math.min(0,...visibleNotes.map(v => v.position))-1} : n);
          await applyLayout(next);
        }}/>}
      <NoteSearch commandMode={commandsOpen} quick={quickSwitch} commands={commands} restore={returnSearch} index={index} archiveIds={archiveIds} open={searchOpen} session={searchSession} notes={searchable.length ? searchable : emptyNotes} draft={searchDraft}
        recentIds={recentIds} onOpen={openSearchResult} onClose={() => setSearchOpen(false)} />
      {desktop && context && <NoteContextMenu target={context} actions={noteActions(context.note)} onClose={() => setContext(null)} />}
      {pickerOpen && drawerReady && (demo ? <demo.Options close={() => setPickerOpen(false)} /> : <NotebookPicker notebooks={registry.notebooks} activeId={registry.activeId}
        server={preferredConnection(registry)?.server} recoverable={recoverableNotebooks(registry)}
        syncStatus={syncMessage} syncError={syncError && !syncing} onClose={() => setPickerOpen(false)} />)}
      {websiteId && config && <Suspense fallback={null}><WebsiteDialog key={websiteId} id={websiteId} connection={config}
        onClose={() => setWebsiteId(undefined)} onSync={async () => {
          // A sync already in flight may predate the final local edit or the new server-side rows.
          await running.current;
          return runSync();
        }} /></Suspense>}
      {templatePicker && <TemplatePicker {...templateActions} onClose={() => setTemplatePicker(undefined)} onUse={template => {
        setTemplatePicker(undefined);
        createNote(templatePicker.parentId, templatePicker.values, template);
      }} />}
      {recovery && <div className="recovery-notice" role="status">
        {recovery.copy ? t("Zachowano obie wersje.") : t("Przywrócono jako kopię.")}
        {recovery.copy && <Button onClick={() => { selectNote(recovery.copy!); setRecovery(undefined); }}>{t("Pokaż kopię")}</Button>}
        <Button className="icon-button" aria-label={t("Zamknij")} onClick={() => setRecovery(undefined)}><X size={15} /></Button>
      </div>}
      {deleteTarget && <DeleteNoteDialog note={deleteTarget} busy={busy} error={deleteError}
        descendantCount={deleteIds ? deleteIds.size - 1 : 0}
        onCancel={() => setDeleteTarget(null)} onDelete={confirmDelete} />}
      {Capacitor.getPlatform() === 'android' && <QuickCapture notebooks={registry.notebooks} activeId={notebook?.id}
        ready={drawerReady} onSave={captureShare} />}
    </div>
  );
}

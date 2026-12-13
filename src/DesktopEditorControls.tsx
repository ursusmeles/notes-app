import { t } from './language';
import type { Ctx } from '@milkdown/kit/ctx';
import { editorViewCtx } from '@milkdown/kit/core';
import { NodeSelection, TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { EditingActions } from './editing';
import { currentStyle } from './textStyle';
import { TextPalette } from './TextPalette';
import { ArrowRight, FilePlus2, GalleryHorizontal, Highlighter, Paperclip, Table2, Columns2, ChevronDown, ClipboardCopy, Database, FileCode, FileSymlink, Image, Smile, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { calloutPalette, setCallout, type CalloutColor } from './callouts';
import { changeDesktopHeading, changeDesktopList, changeDesktopTextBlock } from './desktopBlockCommands';
import { DesktopBlockSelection } from './desktopBlockSelection';
import { editorCommandGroups } from './editorCommands';
import { insertImageBlock } from './imageBlocks';
import { pageLinkAt } from './pageLinks';
import { Button } from './ui';

type Entry = { label: string; keywords?: string; icon?: LucideIcon; marker?: string; color?: CalloutColor;
  command?: (ctx: Ctx) => void; action?: () => void };
type Slash = { from: number; to: number; query: string };
const [bold, italic, link, quote, divider, code, image] = editorCommandGroups[0];
const [bullet, numbered, task, decreaseIndent, increaseIndent] = editorCommandGroups[1];
const [underline, strike, inlineCode, clear] = editorCommandGroups[3];
const inlineMarks = ['strong', 'emphasis', 'underline', 'strike_through', 'inlineCode', 'link'];
const inlineCommands = [bold, italic, underline, strike, inlineCode, link, clear, decreaseIndent, increaseIndent];
const headings = [0, 1, 2, 3, 4, 5, 6];
const blockOptions = (): Entry[] => [
  ...headings.map(level => ({
    label: level ? t("Nagłówek {0}", level) : t("Akapit"), keywords: level ? `heading h${level}` : 'paragraph text',
    marker: level ? `H${level}` : '¶', command: (ctx: Ctx) => changeDesktopHeading(ctx, level, false),
  })),
  { ...quote, label: t(quote.label), keywords: 'blockquote quote', command: ctx => changeDesktopTextBlock(ctx, 'quote') },
  ...calloutPalette.map(([color, label]) => ({ label: t("Wyróżnienie · {0}", t(label)), keywords: `callout ${color}`,
    color, command: (ctx: Ctx) => setCallout(ctx, color) })),
  { ...code, label: t(code.label), keywords: 'code snippet', command: ctx => changeDesktopTextBlock(ctx, 'code') },
  { ...image, label: t(image.label), keywords: 'image picture zdjęcie' },
  { ...divider, label: t(divider.label), keywords: 'divider horizontal rule' },
  { ...bullet, label: t(bullet.label), keywords: 'bullet list', command: ctx => changeDesktopList(ctx, 'bullet') },
  { ...numbered, label: t(numbered.label), keywords: 'numbered ordered list', command: ctx => changeDesktopList(ctx, 'ordered') },
  { ...task, label: t(task.label), keywords: 'task todo checklist', command: ctx => changeDesktopList(ctx, 'task') },
  ...headings.map(level => ({
    label: level ? t("Nagłówek zwijany {0}", level) : t("Akapit zwijany"), keywords: `toggle collapse t${level || ''}`,
    marker: `T${level || ''}`, command: (ctx: Ctx) => changeDesktopHeading(ctx, level, true),
  })),
];

export function slashAt(state: EditorState): Slash | null {
  if (pageLinkAt(state)) return null;
  const { selection } = state;
  const { $from } = selection;
  if (!selection.empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, '', '\uFFFC');
  const query = /(?:^|\s)\/([^/\n\uFFFC]*)$/u.exec(before)?.[1];
  return query === undefined ? null : { from: $from.pos - query.length - 1, to: $from.pos, query };
}

function searchable(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/ł/g, 'l');
}

export function withBlockText(view: EditorView) {
  const { state } = view;
  const { selection } = state;
  if (!(selection instanceof NodeSelection)) return true;
  const node = selection.node;
  let span = node.isTextblock ? { from: selection.from + 1, to: selection.to - 1 } : undefined;
  if (!span) node.descendants((child, pos) => {
    if (span || !child.isTextblock) return;
    span = { from: selection.from + 2 + pos, to: selection.from + pos + child.nodeSize };
    return false;
  });
  if (!span) return false;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, span.from, span.to)));
  return true;
}

export const convertibleBlocks = () => blockOptions().filter(entry => entry.command !== image.command && entry.command !== divider.command);

export function DesktopEditorControls({ view, state, covered, slashOnly, format, openCover, openIcon, openPageLink, makeDatabase, copy, actions = {} }: {
  actions?: EditingActions;
  view: EditorView; state: EditorState; covered: boolean;
  slashOnly?: boolean;
  format: (command: (ctx: Ctx) => void) => void;
  openCover: () => void; openIcon: () => void; openPageLink: () => void; makeDatabase: () => void; copy: (markdown: boolean) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [anchor, setAnchor] = useState<{ left: number; top: number; bottom: number; viewportBottom: number }>();
  const [menu, setMenu] = useState<false | 'style' | 'block'>(false);
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  const selecting = useRef(false);
  const remeasure = useRef(() => {});
  const trigger = slashAt(state);
  const slash = trigger?.from === dismissed ? null : trigger;
  const selected = !slashOnly && !state.selection.empty;
  const additions: Entry[] = [
    { label: t("Nowa notatka"), keywords: 'note new note subnote podnotatka nowa notatka', icon: FilePlus2, action: actions.subnote },
    { label: t("Tabela"), keywords: 'table simple table tabela prosta', icon: Table2, command: actions.table },
    { label: t("Połącz widok bazy"), keywords: 'linked database view baza danych widok połączona baza', icon: Database, action: actions.linked },
    { label: t("Galeria"), keywords: 'gallery images zdjęcia', icon: GalleryHorizontal, command: actions.gallery },
    { label: t("Plik"), keywords: 'file upload załącznik', icon: Paperclip, command: actions.file },
    { label: t("Dwie kolumny"), keywords: 'columns two columns split', icon: Columns2, command: actions.columns },
  ];
  const pageActions: Entry[] = [
    ...additions.filter(item => item.action || item.command),
    { label: t("Połącz stronę"), keywords: 'page internal link note notatka link do notatki', icon: FileSymlink, action: openPageLink },
    { label: covered ? t("Zmień okładkę") : t("Dodaj okładkę"), keywords: 'cover', icon: Image, action: openCover },
    { label: t("Zmień ikonę"), keywords: 'icon', icon: Smile, action: openIcon },
    { label: t("Zamień w bazę danych"), keywords: 'database table', icon: Database, action: makeDatabase },
    { label: t("Kopiuj jako Markdown"), keywords: 'copy md markdown', icon: FileCode, action: () => copy(true) },
    { label: t("Kopiuj jako zwykły tekst"), keywords: 'copy plaintext plain text', icon: ClipboardCopy, action: () => copy(false) },
  ];
  const words = searchable(slash?.query ?? '').trim().split(/\s+/);
  const blocks = blockOptions();
  const selectionActions: Entry[] = [
    { label: t("Zamień w notatkę"), icon: FilePlus2, action: actions.extract },
    { label: t("Przenieś do…"), icon: ArrowRight, action: actions.move },
  ];
  const entries = slash ? [...blocks, ...pageActions].filter(entry =>
    words.every(word => searchable(entry.label + ' ' + (entry.keywords ?? '')).includes(word))) : [...selectionActions.filter(entry => entry.action), ...blocks];
  const active = Math.min(index, Math.max(0, entries.length - 1));

  function run(entry: Entry, expectedSlash?: Slash) {
    if (expectedSlash) {
      const current = slashAt(view.state);
      if (!current || current.from !== expectedSlash.from || current.to !== expectedSlash.to) return;
      view.dispatch(view.state.tr.delete(current.from, current.to));
    }
    setMenu(false);
    const { action, command } = entry;
    if (action) action();
    else if (command) format(ctx => {
      const editor = ctx.get(editorViewCtx);
      if (command === insertImageBlock) insertImageBlock(ctx, !editor.state.selection.empty);
      else if (command === divider.command || withBlockText(editor)) command(ctx);
    });
  }

  useLayoutEffect(() => {
    if (trigger?.from !== dismissed && dismissed !== undefined) setDismissed(undefined);
  }, [dismissed, trigger?.from]);

  useLayoutEffect(() => { setIndex(0); }, [slash?.query, slash?.from]);
  useLayoutEffect(() => {
    if (slash) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId, slash?.query, slash?.from]);

  remeasure.current = () => {
    if (view.isDestroyed || selecting.current || (!view.hasFocus() && !panel.current?.contains(document.activeElement))) {
      setAnchor(undefined);
      return;
    }
    const { selection } = view.state;
    if (selection instanceof DesktopBlockSelection) { setAnchor(undefined); return; }
    if (!slash && (selection.empty || slashOnly)) { setAnchor(undefined); return; }
    // Keep the floating selection menu clear of the language picker and code actions.
    const node = !slash && (selection instanceof NodeSelection ? view.nodeDOM(selection.from) :
      selection.$from.parent.type.spec.code && view.nodeDOM(selection.$from.before()));
    const box = node instanceof HTMLElement ? node.getBoundingClientRect() : view.coordsAtPos(slash ? selection.head : selection.from);
    const left = Math.max(8, Math.min(box.left, window.innerWidth - (slash ? 288 : 514)));
    const viewport = window.visualViewport;
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    setAnchor(previous => box.bottom < 0 || box.top > window.innerHeight ? undefined :
      previous?.left === left && previous.top === box.top && previous.bottom === box.bottom && previous.viewportBottom === viewportBottom ? previous :
        { left, top: box.top, bottom: box.bottom, viewportBottom });
  };
  useLayoutEffect(() => {
    if (!selected) setMenu(false);
    remeasure.current();
  }, [view, state, selected, slash?.from, slash?.to]);
  useLayoutEffect(() => {
    function down(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (panel.current?.contains(event.target)) return;
      selecting.current = (view.dom.contains(event.target) || Boolean(event.target.parentElement?.closest('.desktop-block-gutter'))) &&
        !event.target.parentElement?.closest('input,button,select');
      setAnchor(undefined);
      setMenu(false);
    }
    function up() { selecting.current = false; remeasure.current(); }
    const later = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; remeasure.current(); });
    };
    let frame = 0;
    const viewport = window.visualViewport;
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointerup', up);
    document.addEventListener('focusin', later);
    window.addEventListener('scroll', later, { capture: true, passive: true });
    window.addEventListener('resize', later);
    viewport?.addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('focusin', later);
      window.removeEventListener('scroll', later, true);
      window.removeEventListener('resize', later);
      viewport?.removeEventListener('resize', later);
    };
  }, [view]);

  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.isComposing || !anchor || !view.hasFocus()) return;
      if (event.key === 'Escape') {
        if (slash) setDismissed(slash.from);
        else if (menu) setMenu(false);
        else return;
      } else if (slash && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
        if (entries.length) setIndex((active + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length);
      } else if (slash && event.key === 'Enter' && entries[active]) {
        run(entries[active], slash);
      } else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    view.dom.addEventListener('keydown', key, true);
    return () => view.dom.removeEventListener('keydown', key, true);
  });

  if (!anchor || (!slash && !selected)) return null;
  function pressed(index: number) {
    const name = inlineMarks[index];
    if (!name) return undefined;
    if (name === 'underline') return !!currentStyle(state).u;
    const type = state.schema.marks[name];
    return !!type && state.doc.rangeHasMark(state.selection.from, state.selection.to, type);
  }
  const remaining = anchor.viewportBottom - anchor.bottom;
  const above = slash || menu ? remaining < 268 && anchor.top > remaining : anchor.top > 105;
  const placement = above ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 };
  return <div ref={panel} className="desktop-editor-menu" data-slash={Boolean(slash)} style={{ left: anchor.left, ...placement }}
    onMouseDown={event => { if (event.target instanceof Element && event.target.closest('button')) event.preventDefault(); }} onKeyDown={event => {
      if (event.key !== 'Escape') return;
      if (slash) setDismissed(slash.from);
      setMenu(false);
      view.focus();
    }}>
    {!slash && <div className="desktop-editor-tools" role="toolbar" aria-label={t("Formatowanie zaznaczenia")}>
      {inlineCommands.map(({ label, icon: Icon, command }, index) =>
        <Button key={label} aria-label={t(label)} title={t(label)} aria-pressed={pressed(index)} onClick={() => run({ label, command })}><Icon size={16} aria-hidden="true" /></Button>)}
      <Button aria-label={t("Kolor i tło tekstu")} title={t("Kolor i tło tekstu")} aria-expanded={menu === 'style'}
        onClick={() => setMenu(menu === 'style' ? false : 'style')}><Highlighter size={16} aria-hidden /></Button>
      <Button aria-label={t("Połącz stronę")} title={t("Połącz stronę")} onClick={openPageLink}><FileSymlink size={16} aria-hidden="true" /></Button>
      <Button className="desktop-change-block" aria-expanded={menu === 'block'} aria-controls={menu === 'block' ? listId : undefined}
        onClick={() => setMenu(menu === 'block' ? false : 'block')}>{t("Zmień na")} <ChevronDown size={13} aria-hidden="true" /></Button>
    </div>}
    {menu === 'style' && <TextPalette state={state} format={format} close={() => setMenu(false)} />}
    {(slash || menu === 'block') && <div id={listId} className="desktop-editor-options" role="group" aria-label={slash ? t("Polecenia edytora") : t("Zmień typ bloku")}
      style={slashOnly ? { maxBlockSize: Math.min(230, Math.max(65, (above ? anchor.top : remaining) - 16)) } : undefined}>
      {entries.map((entry, i) => <Button key={entry.label} id={`${listId}-${i}`}
        data-active={slash && i === active || undefined} onMouseEnter={() => { if (slash) setIndex(i); }}
        onClick={() => run(entry, slash ?? undefined)}>
        {entry.color ? <span className="callout-swatch" data-color={entry.color} aria-hidden="true" />
          : entry.icon ? <entry.icon size={16} aria-hidden="true" /> : <span className="desktop-command-marker" aria-hidden="true">{entry.marker}</span>}
        {entry.label}
      </Button>)}
      {!entries.length && <span className="desktop-command-empty" role="status">{t("Brak pasujących poleceń.")}</span>}
    </div>}
  </div>;
}

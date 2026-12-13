import type { EditorView } from '@milkdown/kit/prose/view';
import type { EditorState } from '@milkdown/kit/prose/state';
import { undoDepth, redoDepth } from '@milkdown/kit/prose/history';
import { t } from './language';
import { EditorKeyboard } from './editorKeyboard';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import type { Ctx } from '@milkdown/kit/ctx';
import { editorViewCtx } from '@milkdown/kit/core';
import type { EditingActions } from './editing';
import { currentStyle } from './textStyle';
import { TextPalette } from './TextPalette';
import { copyBlocks, editBlocks, selectForAction } from './blockEditing';
import { convertibleBlocks, withBlockText } from './DesktopEditorControls';
import { ArrowDown, ArrowRight, ArrowRightLeft, ArrowUp, Columns2, Copy, CopyPlus, Ellipsis, FilePlus2, GalleryHorizontal, Highlighter, Paperclip, Scissors, Table2, Trash2, ChevronDown, FileSymlink, MessageSquare } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { calloutPalette, setCallout } from './callouts';
import { editorCommandGroups } from './editorCommands';
import { changeHeading, type HeadingStyle } from './toggleHeading';
import { Button } from './ui';

function keepSelection(event: MouseEvent) {
  event.preventDefault();
}

export function keepCaretVisible(view: EditorView) {
  if (view.isDestroyed || !view.hasFocus() || !view.state.selection.empty) return;
  const dock = document.querySelector('.editor-dock');
  if (!dock) return;
  const caret = view.coordsAtPos(view.state.selection.head);
  const bottom = Math.min(dock.getBoundingClientRect().top, window.innerHeight);
  const margin = Math.min(42, bottom * .12);
  const overlap = caret.bottom + margin - bottom;
  if (overlap > 0) window.scrollBy({ top: overlap, behavior: 'instant' });
}

export function useEditorDock(view?: EditorView) {
  const native = Capacitor.isNativePlatform();
  const android = Capacitor.getPlatform() === 'android';
  const [keyboard, setKeyboard] = useState(false);
  const [offset, setOffset] = useState(0);
  const editor = useRef(view);
  editor.current = view;
  const touch = window.matchMedia('(pointer: coarse)').matches;

  useEffect(() => {
    const viewport = window.visualViewport;
    let keyboardWasOpen = false;
    function updateFocus(open: boolean) {
      if (keyboardWasOpen && !open) {
        const field = document.activeElement;
        if (field instanceof HTMLElement && field.matches('.note-title, .editor-root [contenteditable="true"], .db-dialog :is(input,textarea)')) {
          field.blur();
        }
      }
      keyboardWasOpen = open;
    }
    let frame = 0, caretFrame = 0;
    let nativeOffset: number | undefined;
    function measure() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
        cancelAnimationFrame(caretFrame);
        caretFrame = requestAnimationFrame(() => {
          if (editor.current && (touch || native)) keepCaretVisible(editor.current);
        });
      });
    }
    function update() {
      const gap = viewport && viewport.scale === 1
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      const covered = nativeOffset ?? gap;
      if (covered > 0) document.documentElement.style.setProperty('--keyboard-cover', covered + 'px');
      else document.documentElement.style.removeProperty('--keyboard-cover');
      if (android) document.documentElement.style.setProperty('--ime-offset', covered + 'px');
      else setOffset(gap);
      if (!native && touch) updateFocus(gap > 120);
    }
    viewport?.addEventListener('resize', measure, { passive: true });
    window.addEventListener('resize', measure, { passive: true });
    measure();

    let active = true;
    let receivedVisibility = false;
    function updateKeyboard(visible: boolean, keyboardVisible = visible) {
      if (!active) return;
      measure();
      setKeyboard(visible);
      updateFocus(keyboardVisible);
    }

    const listeners = native && !android ? [
      Keyboard.addListener('keyboardWillShow', () => updateKeyboard(true)),
      Keyboard.addListener('keyboardDidShow', () => updateKeyboard(true)),
      Keyboard.addListener('keyboardWillHide', () => setKeyboard(false)),
      Keyboard.addListener('keyboardDidHide', () => updateKeyboard(false)),
    ] : [];
    if (android) {
      const listener = EditorKeyboard.addListener('visibilityChange', ({ visible, keyboardVisible, offset }) => {
        nativeOffset = offset;
        receivedVisibility = true;
        updateKeyboard(visible, keyboardVisible);
      });
      listeners.push(listener);
      void listener.then(() => EditorKeyboard.getVisibility()).then(({ visible, keyboardVisible, offset }) => {
        if (receivedVisibility) return;
        nativeOffset = offset;
        updateKeyboard(visible, keyboardVisible);
      }).catch(console.error);
    }

    return () => {
      active = false;
      viewport?.removeEventListener('resize', measure);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(caretFrame);
      document.documentElement.style.removeProperty('--ime-offset');
      document.documentElement.style.removeProperty('--keyboard-cover');
      window.removeEventListener('resize', measure);
      for (const listener of listeners) void listener.then((handle) => handle.remove()).catch(console.error);
    };
  }, [native, android, touch]);

  return { visible: native ? keyboard : !touch || offset > 120, offset };
}

const [bold, italic, link, quote, divider, code, image] = editorCommandGroups[0];
const [bullet, numbered, task, outdent, indent] = editorCommandGroups[1];
const [undo, redo] = editorCommandGroups[2];
const [underline, strike, inlineCode, clear] = editorCommandGroups[3];

export function EditorToolbar({ state, offset, format, headingStyle, onOpenMenu, onPageLink, actions = {} }: {
  actions?: EditingActions;
  state: EditorState;
  offset: number;
  format: (command: (ctx: Ctx) => void) => void;
  headingStyle: HeadingStyle;
  onOpenMenu: () => void;
  onPageLink: () => void;
}) {
  const [menu, setMenu] = useState<'heading' | 'callout' | 'color' | 'blocks' | 'convert' | null>(null);
  const dock = useRef<HTMLDivElement>(null);
  const headingLabel = headingStyle && !headingStyle.toggle ? (headingStyle.level ? `H${headingStyle.level}` : 'P') : 'H1';
  const toggleLabel = headingStyle?.toggle ? (headingStyle.level ? `T${headingStyle.level}` : 'T') : 'T1';
  const menuLevel = headingStyle?.level;
  const levels = menuLevel && menuLevel > 3 ? [1, 2, 3, menuLevel, 0] : [1, 2, 3, 0];

  const { $from, from, to } = state.selection;
  const active = (name: string) => {
    const mark = state.schema.marks[name];
    return !!mark && (from === to ? !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, mark));
  };
  const path = Array.from({ length: $from.depth }, (_, i) => $from.node($from.depth - i));
  const item = path.find(node => node.type.name === 'list_item');
  const list = path.find(node => ['bullet_list', 'ordered_list'].includes(node.type.name));
  const checked = typeof item?.attrs.checked === 'boolean';
  const pressed = new Map<(typeof editorCommandGroups)[number][number], boolean>([
    [underline, !!currentStyle(state).u], [strike, active('strike_through')], [inlineCode, active('inlineCode')],
    [bold, active('strong')], [italic, active('emphasis')], [link, active('link')],
    [bullet, !checked && list?.type.name === 'bullet_list'], [numbered, list?.type.name === 'ordered_list'],
    [task, checked], [quote, path.some(node => node.type.name === 'blockquote')], [code, !!$from.parent.type.spec.code],
  ]);
  function tool(entry: (typeof editorCommandGroups)[number][number]) {
    const { label, icon: Icon, command } = entry;
    const disabled = entry === undo ? !undoDepth(state) : entry === redo ? !redoDepth(state) :
      (entry === indent || entry === outdent) && !item;
    return <Button className="format-button" key={label} aria-label={t(label)} title={t(label)}
      disabled={disabled} aria-pressed={pressed.get(entry)} onMouseDown={keepSelection}
      onClick={() => { format(command); setMenu(null); }}>
      <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
    </Button>;
  }

  function insert(label: string, Icon: typeof Table2, command?: (ctx: Ctx) => void) {
    if (!command) return null;
    return <Button className="format-button" aria-label={t(label)} title={t(label)} onMouseDown={keepSelection}
      onClick={() => { format(command); setMenu(null); }}><Icon size={18} aria-hidden /></Button>;
  }
  function blockAction(label: string, Icon: typeof Copy, command: (ctx: Ctx) => void) {
    return <Button aria-label={t(label)} onMouseDown={keepSelection}
      onClick={() => { setMenu(null); format(command); }}><Icon size={16} aria-hidden />{t(label)}</Button>;
  }
  function copyBlock(ctx: Ctx, cut: boolean) {
    void copyBlocks(ctx, cut).catch(() => actions.report?.(t('Nie udało się skopiować elementu.')));
  }

  function toggleMenu(next: NonNullable<typeof menu>) {
    if (menu !== next) onOpenMenu();
    setMenu(menu === next ? null : next);
  }

  useEffect(() => {
    if (!menu) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !dock.current?.contains(event.target)) setMenu(null);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menu]);

  return (
    <div ref={dock} className="editor-dock"
      style={{ bottom: `var(--ime-offset, max(${offset}px, var(--safe-bottom)))` }}
      onKeyDown={(event) => { if (event.key === 'Escape') setMenu(null); }}>
      {menu === 'blocks' ? <div className="heading-menu block-actions" role="group" aria-label={t("Opcje bloku")}>
        <Button onMouseDown={keepSelection} onClick={() => setMenu('convert')}><ArrowRightLeft size={16} aria-hidden />{t("Zamień na...")}</Button>
        {actions.extract && blockAction('Zamień w notatkę', FilePlus2, ctx => selectForAction(ctx.get(editorViewCtx), actions.extract!))}
        {actions.move && blockAction('Przenieś do…', ArrowRight, ctx => selectForAction(ctx.get(editorViewCtx), actions.move!))}
        {blockAction('Przesuń w górę', ArrowUp, ctx => editBlocks(ctx.get(editorViewCtx), 'up'))}
        {blockAction('Przesuń w dół', ArrowDown, ctx => editBlocks(ctx.get(editorViewCtx), 'down'))}
        {blockAction('Duplikuj', CopyPlus, ctx => editBlocks(ctx.get(editorViewCtx), 'duplicate'))}
        {blockAction('Kopiuj', Copy, ctx => copyBlock(ctx, false))}
        {blockAction('Wytnij', Scissors, ctx => copyBlock(ctx, true))}
        {blockAction('Usuń', Trash2, ctx => editBlocks(ctx.get(editorViewCtx), 'delete'))}
      </div> : menu === 'convert' ? <div className="heading-menu block-actions" role="group" aria-label={t("Zmień typ bloku")}>
        {convertibleBlocks().map(({label, icon: Icon, marker, color, command}) =>
          <Button key={label} onMouseDown={keepSelection} onClick={() => {
            setMenu(null);
            format(ctx => { if (withBlockText(ctx.get(editorViewCtx))) command?.(ctx); });
          }}>
            {color ? <span className="callout-swatch" data-color={color} aria-hidden />
              : Icon ? <Icon size={16} aria-hidden /> : <span className="desktop-command-marker" aria-hidden>{marker}</span>}
            {label}
          </Button>)}
      </div> : menu === 'color' ? <div className="heading-menu">
        <TextPalette state={state} format={format} close={() => setMenu(null)} />
      </div> : menu === 'callout' ? <div className="heading-menu callout-palette" id="callout-colors" role="group" aria-label={t("Kolor wyróżnienia")}>
        {calloutPalette.map(([color, label]) => <Button key={color} aria-label={t(label)} title={t(label)}
          onMouseDown={keepSelection} onClick={() => { format(ctx => setCallout(ctx, color)); setMenu(null); }}>
          <span className="callout-swatch" data-color={color} aria-hidden="true" />
        </Button>)}
      </div> : menu ? (
        <div className="heading-menu block-styles" id="heading-options" role="group" aria-label={t("Styl tekstu")}>
          {levels.map(level => <div key={level} className="style-pair">
            {[false, true].map(toggle => {
              const name = toggle ? (level ? t("Nagłówek zwijany {0}", level) : t("Akapit zwijany"))
                : (level ? t("Nagłówek {0}", level) : t("Akapit"));
              return <Button className="heading-option" key={String(toggle)} aria-label={name}
                aria-pressed={menuLevel === level && headingStyle?.toggle === toggle} onMouseDown={keepSelection}
                onClick={() => { format(ctx => changeHeading(ctx, level, toggle)); setMenu(null); }}>
                <span className="format-label">{toggle ? 'T' : level ? 'H' : 'P'}{level || ''}</span>
                <span>{name}</span>
              </Button>;
            })}
          </div>)}
        </div>
      ) : null}
      <div className="format-bar" role="group" aria-label={t("Formatowanie")} onScroll={() => setMenu(null)}>
        <div className="format-group">
          {tool(undo)}
          <Button className="format-button format-select" aria-label={t("Styl tekstu")} aria-expanded={menu === 'heading'}
            aria-controls={menu === 'heading' ? 'heading-options' : undefined} onMouseDown={keepSelection}
            onClick={() => toggleMenu('heading')}>
            <span className="format-label">{headingStyle?.toggle ? toggleLabel : headingLabel}</span><ChevronDown size={11} aria-hidden="true" />
          </Button>
          {[bold, task, outdent, indent].map(tool)}
          <Button className="format-button" aria-label={t("Opcje bloku")} aria-expanded={menu === 'blocks' || menu === 'convert'}
            onMouseDown={keepSelection} onClick={() => toggleMenu('blocks')}><Ellipsis size={18} aria-hidden /></Button>
          {[bullet, numbered].map(tool)}
        </div>
        <div className="format-group">
          {[redo, italic, link, underline, strike, inlineCode].map(tool)}
          <Button className="format-button" aria-label={t("Kolor i tło tekstu")} aria-expanded={menu === 'color'}
            onMouseDown={keepSelection} onClick={() => toggleMenu('color')}><Highlighter size={18} aria-hidden /></Button>
          {tool(clear)}
          <Button className="format-button" aria-label={t("Wyróżnienie")} aria-expanded={menu === 'callout'}
            aria-controls={menu === 'callout' ? 'callout-colors' : undefined} onMouseDown={keepSelection}
            onClick={() => toggleMenu('callout')}><MessageSquare size={18} aria-hidden="true" /></Button>
          <Button className="format-button" aria-label={t("Połącz stronę")} onMouseDown={keepSelection}
            onClick={() => { setMenu(null); onPageLink(); }}><FileSymlink size={18} aria-hidden="true" /></Button>
        </div>
        <div className="format-group">
          {[quote, code, divider, image].map(tool)}
          {insert("Nowa notatka", FilePlus2, actions.subnote)}
          {insert("Tabela", Table2, actions.table)}
          {insert("Dwie kolumny", Columns2, actions.columns)}
          {insert("Galeria", GalleryHorizontal, actions.gallery)}
          {insert("Plik", Paperclip, actions.file)}
        </div>
      </div>
    </div>
  );
}

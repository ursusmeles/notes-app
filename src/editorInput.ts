import { closeHistory } from '@milkdown/kit/prose/history';
import { $prose } from '@milkdown/kit/utils';
import { AllSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { undoInputRule } from '@milkdown/kit/prose/inputrules';
import { undoLinkConversion } from './richLinks';
import { rememberPaste } from './plainPaste';
import { divider, selectLine, undoSymbol, wrapSelection } from './typing';
import { editBlocks } from './blockEditing';
import { toggleStyle, changeStyle, currentStyle } from './textStyle';

// Android WebView does not reliably send a double- or triple-click after a sequence of taps.
// Wait for the native click/selection update and never take over a drag, long press or composition.
function touchSelection(view: EditorView) {
  let previous: { x: number; y: number; time: number; count: number } | undefined;
  let down: PointerEvent | undefined;
  let frame = 0;
  function start(event: PointerEvent) {
    down = event.pointerType === 'touch' && event.isPrimary && event.target instanceof Element &&
      !event.target.closest('button,input,textarea,a,[contenteditable="false"],.label-wrapper') ? event : undefined;
    if (!down) previous = undefined;
  }
  function finish(event: PointerEvent) {
    if (!down || down.pointerId !== event.pointerId || view.composing) return;
    const { clientX: x, clientY: y, timeStamp: time } = event;
    if (time - down.timeStamp > 290 || Math.hypot(x - down.clientX, y - down.clientY) > 10) {
      previous = undefined;
      return;
    }
    const count = previous && time - previous.time < 340 && Math.hypot(x - previous.x, y - previous.y) < 22
      ? previous.count + 1 : 1;
    previous = count === 3 ? undefined : { x, y, time, count };
    if (count < 2) return;
    const hit = view.posAtCoords({ left: x, top: y });
    if (!hit) return;
    const { doc } = view.state;
    const pos = doc.resolve(hit.pos);
    if (!pos.parent.isTextblock || !pos.parent.content.size) return;
    let from = pos.start(), to = pos.end();
    if (count === 2) {
      if (!Intl.Segmenter) return;
      const text = pos.parent.textBetween(0, pos.parent.content.size, '', '\uFFFC');
      const segments = new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text);
      let word = segments.containing(pos.parentOffset);
      if (!word?.isWordLike) word = segments.containing(pos.parentOffset - 1);
      if (!word?.isWordLike) return;
      from += word.index;
      to = from + word.segment.length;
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (view.isDestroyed || !view.editable || view.composing || view.state.doc !== doc) return;
      const next = TextSelection.create(doc, from, to);
      if (!view.state.selection.eq(next)) view.dispatch(view.state.tr.setSelection(next));
    });
  }
  const screen = view.dom.closest<HTMLElement>('main.editor-screen');
  function focusEnd(event: MouseEvent) {
    const target = event.target;
    if (!view.editable || view.composing || event.button || event.shiftKey || event.defaultPrevented ||
        !(target instanceof HTMLElement) || !(target === view.dom || target === screen ||
        target.matches('.paper, .editor-root, .child-layout-body, .milkdown'))) return;
    let last = view.dom.lastElementChild;
    while (last?.matches('[hidden], .section-folded, .ProseMirror-widget')) last = last.previousElementSibling;
    if (!last || event.clientY < last.getBoundingClientRect().bottom) return;
    const index = Array.prototype.indexOf.call(view.dom.childNodes, last);
    const end = view.posAtDOM(view.dom, index + 1);
    if (end <= 0) return;
    const { tr, doc, schema } = view.state;
    const previous = doc.resolve(end).nodeBefore;
    if (!previous) return;
    // Lists, galleries, folded toggles and tables may have no editable line below them yet.
    if (!previous.isTextblock) tr.insert(end, schema.nodes.paragraph!.create());
    const caret = previous.isTextblock ? end - 1 : end + 1;
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
    view.focus();
  }
  screen?.addEventListener('click', focusEnd);
  view.dom.addEventListener('pointerdown', start);
  view.dom.addEventListener('pointerup', finish);
  return { destroy() {
    cancelAnimationFrame(frame);
    screen?.removeEventListener('click', focusEnd);
    view.dom.removeEventListener('pointerdown', start);
    view.dom.removeEventListener('pointerup', finish);
  }};
}

function writingShortcut(view: EditorView, event: KeyboardEvent) {
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  if (key === 'v' && mod && !event.altKey) rememberPaste(view, event.shiftKey);
  if (!view.editable || event.isComposing || view.composing) return false;
  if (!mod && !event.altKey && wrapSelection(view, event.key)) return true;
  if (!mod && !event.altKey && !event.shiftKey && key === 'enter') {
    const tr = divider(view.state);
    if (tr) {
      view.dispatch(tr.setMeta(recent, true).scrollIntoView());
      return true;
    }
  }
  if (!mod && event.altKey && !event.shiftKey && (key === 'arrowup' || key === 'arrowdown')) {
    editBlocks(view, key === 'arrowup' ? 'up' : 'down');
    return true;
  }
  if (key === 'escape' && view.state.selection.empty) {
    const { selection, storedMarks, tr } = view.state;
    if ((storedMarks ?? selection.$from.marks()).length) {
      view.dispatch(tr.setStoredMarks([]));
      return true;
    }
  }
  if (!mod && !event.altKey && !event.shiftKey && key === 'arrowright') {
    const { selection, storedMarks, tr } = view.state;
    const { $from, empty } = selection;
    if (empty && storedMarks?.some(mark => mark.type.spec.code)) {
      view.dispatch(tr.setStoredMarks(storedMarks.filter(mark => !mark.type.spec.code)));
      return true;
    }
    if (empty && !storedMarks && $from.marks().some(mark => !mark.isInSet($from.nodeAfter?.marks ?? []))) {
      // A single press exits an active mark at the end of a run without skipping the next character.
      view.dispatch(tr.setStoredMarks($from.marks().filter(mark => mark.isInSet($from.nodeAfter?.marks ?? []))));
      return true;
    }
  }
  if (!mod || event.altKey) return false;
  if (event.shiftKey) {
    if (key === 'x') return toggleStyle(view, 'strike_through');
    if (key === 'h') {
      changeStyle(view, 'bg', currentStyle(view.state).bg ? '' : 'amber');
      return true;
    }
    if (key === 'backspace' || key === 'delete') {
      if (!event.repeat) editBlocks(view, 'delete');
      return true;
    }
  } else {
    if (key === 'l') return selectLine(view);
    if (key === 'u') return toggleStyle(view, 'underline');
    if (key === 'e') return toggleStyle(view, 'inlineCode');
    if (key === '\\') return toggleStyle(view, 'clear');
    if (key === 'd') {
      if (!event.repeat) editBlocks(view, 'duplicate');
      return true;
    }
  }
  return false;
}

export function blockSelectionShortcut() {
  let selected: EditorView['state']['selection'] | undefined;
  return (view: EditorView, event: KeyboardEvent) => {
    if (writingShortcut(view, event)) return true;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing ||
        view.composing || event.key.toLowerCase() !== 'a') return false;
    if (event.repeat) return true;
    const { selection, doc, tr } = view.state;
    const { $head } = selection;
    let depth = $head.depth;
    for (let d = depth; d > 0; d--) {
      if ($head.node(d).type.name === 'note_callout') { depth = d; break; }
    }
    // Compare identity so even an empty paragraph has a first step. Moving the caret resets it.
    if (selection === selected || !depth || selection instanceof AllSelection) {
      // The trailing layout node stores the order of child pages and is invisible to the writer.
      const last = doc.lastChild;
      selected = last?.type.name === 'child_note_layout' && doc.childCount > 1
        ? TextSelection.between(Selection.atStart(doc).$from, doc.resolve(doc.content.size - last.nodeSize))
        : new AllSelection(doc);
    } else {
      selected = TextSelection.between(doc.resolve($head.start(depth)), doc.resolve($head.end(depth)));
    }
    view.dispatch(tr.setSelection(selected));
    return true;
  };
}

// Milkdown appends a blank paragraph after lists. That extra transaction
// invalidates ProseMirror's input-rule history before Backspace can use it.
type Shortcut = { root: Transaction; steps: Transaction[]; from: number; to: number; text: string };
const recent = new PluginKey<Shortcut | null>('recent-block-shortcut');

// ProseMirror groups adjacent typing for undo. A clipboard operation has its
// own boundary on both sides, including native text, links and table pastes.
function clipboardBoundary(view: EditorView) {
  if (!view.editable || view.composing) return false;
  view.dispatch(closeHistory(view.state.tr));
  queueMicrotask(() => {
    if (!view.isDestroyed) view.dispatch(closeHistory(view.state.tr));
  });
  return false;
}

export const blockShortcuts = $prose(() => new Plugin<Shortcut | null>({
  key: recent,
  view: touchSelection,
  props: {
    dragCopies: event => event.altKey || event.ctrlKey,
    handleDOMEvents: { paste: clipboardBoundary, cut: clipboardBoundary },
    handleTextInput(view, from, to, text) {
      const { selection, storedMarks } = view.state;
      if (from !== selection.from || to !== selection.to || view.composing) return false;
      if (from !== to) return wrapSelection(view, text);
      // A manually enabled code mark should survive more than one keystroke.
      // Markdown-created spans still have their normal closed right boundary.
      if (!storedMarks?.some(mark => mark.type.spec.code)) return false;
      view.dispatch(view.state.tr.insertText(text, from, to).setStoredMarks(storedMarks).scrollIntoView());
      return true;
    },
  },
  state: {
    init: () => null,
    apply(tr, previous, state) {
      if (tr.getMeta(recent)) {
        const { from, to } = state.selection;
        return { root: tr, steps: [tr], from, to, text: '' };
      }
      if (previous && tr.getMeta('appendedTransaction') === previous.root)
        return { ...previous, steps: [...previous.steps, tr] };
      if (!tr.docChanged) return tr.selectionSet && !tr.selection.eq(state.selection) ? null : previous;
      for (const plugin of state.plugins) {
        if (!plugin.spec.isInputRules) continue;
        const rule = tr.getMeta(plugin);
        if (rule?.transform !== tr) continue;
        const start = state.doc.resolve(rule.from);
        const typed = start.parent.textContent.slice(0, start.parentOffset) + rule.text;
        if (/^(?:\[\]|#{1,6} |[-*+] |\d+[.)] )$/.test(typed))
          return { root: tr, steps: [tr], from: rule.from, to: rule.to, text: rule.text };
      }
      return null;
    },
  },
}));

export function undoShortcut(view: EditorView) {
  if (!view.state.selection.empty || view.composing) return false;
  if (undoSymbol(view) || undoLinkConversion(view)) return true;
  const shortcut = recent.getState(view.state);
  if (!shortcut) return undoInputRule(view.state, view.dispatch);
  const tr = closeHistory(view.state.tr);
  for (const change of [...shortcut.steps].reverse()) {
    for (let i = change.steps.length - 1; i >= 0; i--) tr.step(change.steps[i]!.invert(change.docs[i]!));
  }
  tr.insertText(shortcut.text, shortcut.from, shortcut.to);
  tr.setSelection(TextSelection.create(tr.doc, shortcut.from + shortcut.text.length));
  view.dispatch(tr.scrollIntoView());
  return true;
}

// Prevent the list node view's synthetic click from committing a second change.
export function taskPress(container: HTMLElement, toggle: (content: Element) => void) {
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  let press: { label: HTMLElement; id: number; x: number; y: number; timer: number } | undefined;
  function cancel() {
    if (!press) return;
    clearTimeout(press.timer);
    press.label.removeAttribute('data-pressed');
    press = undefined;
  }
  function task(target: EventTarget | null) {
    const label = target instanceof Element && target.closest<HTMLElement>('.label-wrapper');
    return label && label.querySelector('.label:is(.checked, .unchecked)') ? label : null;
  }
  function activate(label: HTMLElement) {
    const content = label.parentElement?.querySelector(':scope > .children > [data-content-dom]');
    if (content) toggle(content);
  }
  function labelState(label: HTMLElement) {
    const box = label.querySelector('.label:is(.checked,.unchecked)');
    if (!box) {
      if (label.getAttribute('role') === 'checkbox')
        for (const attr of ['role', 'tabindex', 'aria-checked', 'aria-label']) label.removeAttribute(attr);
      return;
    }
    label.setAttribute('role', 'checkbox');
    label.tabIndex = 0;
    label.setAttribute('aria-checked', String(box.classList.contains('checked')));
    const text = label.parentElement?.querySelector('.children p')?.textContent;
    if (text) label.setAttribute('aria-label', text);
    else label.removeAttribute('aria-label');
  }
  const labels = new MutationObserver(changes => {
    const dirty = new Set<HTMLElement>();
    for (const change of changes) {
      const element = change.target instanceof HTMLElement ? change.target : change.target.parentElement;
      const label = element?.closest('li')?.querySelector<HTMLElement>(':scope > .label-wrapper');
      if (label) dirty.add(label);
      for (const child of change.addedNodes) if (child instanceof HTMLElement)
        child.querySelectorAll<HTMLElement>('.label-wrapper').forEach(item => dirty.add(item));
    }
    dirty.forEach(labelState);
  });
  labels.observe(container, { subtree: true, childList: true, characterData: true, attributeFilter: ['class'] });
  container.addEventListener('keydown', event => {
    const label = task(event.target);
    if (!label || (event.key !== ' ' && event.key !== 'Enter')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) activate(label);
  }, options);
  container.addEventListener('pointerdown', event => {
    cancel();
    const label = task(event.target);
    if (!label || event.button || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    label.dataset.pressed = '';
    press = { label, id: event.pointerId, x: event.clientX, y: event.clientY, timer: window.setTimeout(cancel, 500) };
  }, options);
  function moved(event: PointerEvent) {
    return press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10;
  }
  window.addEventListener('pointermove', event => { if (moved(event)) cancel(); }, options);
  window.addEventListener('pointerup', event => {
    if (!press || event.pointerId !== press.id) return;
    const { label } = press;
    const inside = !moved(event) && task(document.elementFromPoint(event.clientX, event.clientY)) === label;
    cancel();
    if (inside) activate(label);
  }, options);
  window.addEventListener('pointercancel', cancel, options);
  window.addEventListener('scroll', cancel, options);
  window.addEventListener('blur', cancel, options);
  container.addEventListener('click', event => {
    const label = task(event.target);
    if (!label) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.detail) activate(label);
  }, options);
  return () => { cancel(); labels.disconnect(); events.abort(); };
}

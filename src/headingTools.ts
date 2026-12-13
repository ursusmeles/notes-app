import { Clipboard } from '@capacitor/clipboard';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { toolButton } from './blockTools';
import { structure } from './noteNavigation';
import { headingAnchor, hrefFor } from './noteReferences';
import { t } from './language';

type Range = { at: number; from: number; to: number };
type FoldState = { folded: Range[]; marks: DecorationSet };
const key = new PluginKey<FoldState>('heading-tools');
const includes = (section: Range, pos: number) => section.from <= pos && pos < section.to;

// Each parent owns a separate outline. A heading in the left column, for example,
// cannot collapse content in the right column or below the column group.
function sections(doc: ProseNode) {
  const ranges: Range[] = [];
  function visit(parent: ProseNode, start: number) {
    if (parent.isLeaf || parent.isTextblock || parent.type.name === 'child_note_layout') return;
    const pending: { section: Range; level: number }[] = [];
    parent.forEach((node, offset, index) => {
      const at = start + offset;
      const heading = node.type.name === 'toggle_section' ? node.firstChild : node;
      if (heading?.type.name === 'heading' && !(index === 0 && parent.type.name === 'toggle_section')) {
        const level = Number(heading.attrs.level);
        while (pending.length && pending.at(-1)!.level >= level) pending.pop()!.section.to = at;
        if (node === heading && node.textContent.trim()) {
          const section = { at, from: at + node.nodeSize, to: start + parent.content.size };
          ranges.push(section);
          pending.push({ section, level });
        }
      }
      visit(node, at + 1);
    });
  }
  visit(doc, 0);
  return ranges;
}

function headingControls(canFold: boolean, folded: boolean) {
  return (view: EditorView, position: () => number | undefined) => {
    const tools = document.createElement('span');
    tools.className = 'heading-tools';
    tools.contentEditable = 'false';
    const target = () => {
      const pos = position();
      return pos !== undefined ? view.state.doc.resolve(pos).before() : undefined;
    };
    if (canFold) {
      const toggle = toolButton(folded ? 'Rozwiń sekcję' : 'Zwiń sekcję', '');
      toggle.classList.add('heading-fold');
      toggle.setAttribute('aria-expanded', String(!folded));
      toggle.onclick = () => {
        const at = target();
        if (at === undefined) return;
        const { tr, selection, doc } = view.state;
        if (!folded) {
          const range = sections(doc).find(item => item.at === at);
          if (range && (includes(range, selection.from) || includes(range, selection.to)))
            tr.setSelection(TextSelection.create(doc, range.from - 1));
        }
        view.dispatch(tr.setMeta(key, { toggle: at }).setMeta('addToHistory', false));
      };
      tools.append(toggle);
    }
    const copy = toolButton('Kopiuj link do nagłówka', '');
    copy.classList.add('heading-copy');
    copy.onclick = async () => {
      const id = view.dom.closest<HTMLElement>('[data-current-note]')?.dataset.currentNote;
      const at = target();
      if (!id || at === undefined) return;
      const { headings } = structure(view.state.doc);
      const index = headings.findIndex(section => section.at === at);
      if (index < 0) return;
      const href = hrefFor(id, headingAnchor(headings[index]!, index));
      if (!href) return;
      try {
        await Clipboard.write({ string: href });
        copy.title = t('Skopiowano link.');
        copy.dataset.status = '✓';
      } catch {
        copy.title = t('Nie udało się skopiować linku.');
        copy.dataset.status = '!';
      }
      window.setTimeout(() => {
        delete copy.dataset.status;
        copy.title = t('Kopiuj link do nagłówka');
      }, 1350);
    };
    tools.append(copy);
    return tools;
  };
}

function decorate(doc: ProseNode, closed = new Set<number>()): FoldState {
  const marks: Decoration[] = [];
  const folded: Range[] = [];
  for (const section of sections(doc)) {
    const { at, from, to } = section;
    const body = from < to;
    const hidden = body && closed.has(at);
    if (hidden) folded.push(section);
    if (folded.some(other => includes(other, at))) continue;
    marks.push(Decoration.widget(from - 1, headingControls(body, hidden), {
      side: 1, key: 'heading-' + body + '-' + hidden, ignoreSelection: true, stopEvent: () => true,
    }));
    if (hidden) doc.nodesBetween(from, to, (node, pos) => {
      if (pos < from) return;
      marks.push(Decoration.node(pos, pos + node.nodeSize, { class: 'section-folded' }));
      return false;
    });
  }
  return { folded, marks: DecorationSet.create(doc, marks) };
}

// Folds are temporary reading state, never changes to a note or its undo history.
export const headingTools = $prose(() => new Plugin<FoldState>({
  key,
  state: {
    init: (_, state) => decorate(state.doc),
    apply(tr, previous) {
      const action = tr.getMeta(key) as { toggle?: number; reveal?: number } | undefined;
      const reveal = action?.reveal ?? (tr.selectionSet && tr.selection.empty && !action ? tr.selection.head : undefined);
      if (!tr.docChanged && !action && (reveal === undefined || !previous.folded.some(item => includes(item, reveal)))) return previous;
      const closed = new Set<number>();
      for (const section of previous.folded) {
        const position = tr.mapping.mapResult(section.at);
        if (!position.deleted && (reveal === undefined || !includes(section, reveal))) closed.add(position.pos);
      }
      const at = action?.toggle;
      if (at !== undefined) {
        if (closed.has(at)) closed.delete(at);
        else closed.add(at);
      }
      return decorate(tr.doc, closed);
    },
  },
  props: { decorations: state => key.getState(state)?.marks },
  view(view) {
    function reveal(at: number) {
      if (!view.isDestroyed && key.getState(view.state)?.folded.some(item => includes(item, at))) {
        view.dispatch(view.state.tr.setMeta(key, { reveal: at }).setMeta('addToHistory', false));
      }
    }
    const onJump = (event: Event) => reveal((event as CustomEvent<number>).detail);
    const onFind = () => queueMicrotask(() => {
      const hit = view.dom.querySelector('.find-current');
      if (hit && !view.isDestroyed) reveal(view.posAtDOM(hit, 0));
    });
    view.dom.addEventListener('notes-reveal-section', onJump);
    view.dom.addEventListener('notes-find-update', onFind);
    return { destroy() {
      view.dom.removeEventListener('notes-reveal-section', onJump);
      view.dom.removeEventListener('notes-find-update', onFind);
    } };
  },
}));

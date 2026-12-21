import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { bulletListSchema, orderedListSchema } from '@milkdown/kit/preset/commonmark';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, Selection, TextSelection, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { destroyTools, showTools, toolButton, type ToolAction } from './blockTools';
import { formatListItem, isList } from './listItemDrag';

// These options belong to one checklist. Other lists keep their normal Markdown.
const checklistLayout = (listSchema: typeof bulletListSchema | typeof orderedListSchema): MilkdownPlugin => ctx => {
  const ordered = listSchema === orderedListSchema;
  ctx.update(listSchema.key, base => context => {
    const schema = base(context);
    return {
      ...schema,
      attrs: {
        ...schema.attrs,
        count: { default: false, validate: 'boolean' },
        hide: { default: false, validate: 'boolean' },
        bottom: { default: false, validate: 'boolean' },
      },
      parseMarkdown: {
        match: node => node.type === 'containerDirective' && node.name === 'checklist'
          ? !!node.children?.[0]?.ordered === ordered : schema.parseMarkdown.match(node),
        runner: (state, node, type) => {
          if (node.type !== 'containerDirective') return schema.parseMarkdown.runner(state, node, type);
          const attrs = (node.attributes ?? {}) as Record<string, string>;
          const list = node.children?.[0];
          if (list?.type !== 'list') return state.next(node.children ?? []);
          state.openNode(type, {
            count: attrs.count === 'true', hide: attrs.hide === 'true', bottom: attrs.bottom === 'true',
            spread: list.spread ?? false,
            ...(ordered ? { order: list.start ?? 1, delimiter: list.delimiter ?? null } : { marker: list.marker ?? null }),
          });
          state.next(list.children ?? []).closeNode();
          state.next(node.children?.slice(1) ?? []);
        },
      },
      toMarkdown: {
        ...schema.toMarkdown,
        runner: (state, node) => {
          const attributes: Record<string, string> = {};
          for (const key of ['count', 'hide', 'bottom']) if (node.attrs[key]) attributes[key] = 'true';
          const custom = !!Object.keys(attributes).length && node.content.content.some(item => item.attrs.checked != null);
          if (custom) state.openNode('containerDirective', undefined, { name: 'checklist', attributes });
          schema.toMarkdown.runner(state, node);
          if (custom) state.closeNode();
        },
      },
    };
  });
  return () => {};
};

export function sortChecklist(tr: Transaction, at: number) {
  const list = tr.doc.nodeAt(at);
  if (!list?.attrs.bottom) return;
  const items = [...list.content.content];
  const sorted = items.slice().sort((a, b) => Number(a.attrs.checked === true) - Number(b.attrs.checked === true));
  if (sorted.every((item, index) => items[index] === item)) return;
  const { $head, empty } = tr.selection;
  const index = $head.pos > at && $head.pos < at + list.nodeSize ? tr.doc.resolve(at + 1).depth : -1;
  let caret: number | undefined;
  if (empty && index >= 0 && $head.node(index) === list) {
    const i = $head.index(index);
    const order = sorted.indexOf(items[i]!);
    const start = sorted.slice(0, order).reduce((pos, item) => pos + item.nodeSize, at + 1);
    caret = start + $head.pos - $head.before(index + 1);
  }
  tr.replaceWith(at + 1, at + 1 + list.content.size, sorted);
  if (caret !== undefined && tr.doc.resolve(caret).parent.inlineContent) tr.setSelection(TextSelection.create(tr.doc, caret));
}

function actions(view: EditorView, list: ProseNode, at: number): ToolAction[] {
  const ordered = list.type.name === 'ordered_list';
  const tasks = list.content.content.some(item => item.attrs.checked != null);
  const position = view.state.doc.resolve(at);
  let continuation: number | undefined;
  for (let i = position.index() - 1; i >= 0; i--) {
    const prev = position.parent.child(i);
    if (prev.type.name === 'ordered_list') {
      continuation = prev.attrs.order + prev.childCount;
      break;
    }
  }
  const dispatch = (tr: Transaction) => {
    if (view.editable && !view.isDestroyed && view.state.doc.nodeAt(at) === list) view.dispatch(tr);
  };
  const convert = (kind: 'ordered' | 'bullet' | 'task', order = 1) => {
    const type = view.state.schema.nodes[kind === 'ordered' ? 'ordered_list' : 'bullet_list']!;
    const parent = type.create({ spread: list.attrs.spread, order });
    const children = list.content.content.map((item, index) => {
      const checked = kind === 'task' ? (item.attrs.checked ?? false) : null;
      const formatted = formatListItem(item, parent, order + index);
      return item.type.create({ ...formatted.attrs, checked }, item.content, item.marks);
    });
    const { tr, selection } = view.state;
    tr.replaceWith(at, at + list.nodeSize, type.create(parent.attrs, children));
    if (selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, selection.anchor, selection.head));
    else tr.setSelection(Selection.near(tr.doc.resolve(at)));
    dispatch(tr);
  };
  const result: ToolAction[] = [
    { label: 'Lista punktowana', active: !tasks && !ordered, run: () => { if (tasks || ordered) convert('bullet'); } },
    { label: 'Lista numerowana', active: !tasks && ordered, run: () => { if (tasks || !ordered) convert('ordered'); } },
    { label: 'Lista zadań', active: tasks, run: () => { if (!tasks) convert('task'); } },
  ];
  if (ordered && !tasks) result.push(
    { label: 'Numeruj od początku', group: true, disabled: list.attrs.order === 1, run: () => convert('ordered') },
    { label: 'Kontynuuj numerację', disabled: continuation === undefined, run: () => convert('ordered', continuation) },
  );
  if (tasks) {
    const toggle = (key: string) => () => {
      const tr = view.state.tr.setNodeAttribute(at, key, !list.attrs[key]);
      if (key === 'bottom') sortChecklist(tr, at);
      dispatch(tr);
    };
    result.push(
      { label: 'Pokaż licznik', group: true, active: list.attrs.count, run: toggle('count') },
      { label: 'Ukryj ukończone', active: list.attrs.hide, run: toggle('hide') },
      { label: 'Ukończone na końcu', active: list.attrs.bottom, run: toggle('bottom') },
      { label: 'Odznacz wszystkie', run: () => {
        const tr = view.state.tr;
        list.forEach((item, offset) => {
          if (item.attrs.checked === true) tr.setNodeAttribute(at + 1 + offset, 'checked', false);
        });
        if (tr.docChanged) dispatch(tr);
      } },
    );
  }
  return result;
}

function decorate(doc: ProseNode) {
  const decorations: Decoration[] = [];
  doc.descendants((node, at) => {
    if (node.isTextblock) return false;
    if (!isList(node)) return;
    let done = 0;
    let total = 0;
    node.forEach((item, offset) => {
      if (item.attrs.checked == null) return;
      total++;
      if (item.attrs.checked) {
        done++;
        if (node.attrs.hide) decorations.push(Decoration.node(at + 1 + offset, at + 1 + offset + item.nodeSize, { class: 'completed-hidden' }));
      }
    });
    const collapsed = node.attrs.hide && done === node.childCount;
    const label = (collapsed || node.attrs.count) && total ? done + '/' + total : '';
    decorations.push(Decoration.node(at, at + node.nodeSize, { class: collapsed ? 'managed-list list-collapsed' : 'managed-list' }));
    decorations.push(Decoration.widget(at + 1, (view, getPos) => {
      const widget = document.createElement('span');
      widget.className = 'list-tools';
      widget.contentEditable = 'false';
      widget.dataset.progress = label;
      const button = toolButton('Opcje listy');
      button.dataset.editTool = '';
      button.onclick = () => {
        const pos = getPos();
        if (pos === undefined || !view.editable) return;
        const list = view.state.doc.nodeAt(pos - 1);
        if (list && isList(list)) showTools(button, actions(view, list, pos - 1));
      };
      widget.append(button);
      return widget;
    }, {
      key: 'list-tools-' + label, side: -1, ignoreSelection: true, stopEvent: () => true,
      destroy: dom => {
        const button = (dom as HTMLElement).querySelector('button');
        if (button) destroyTools(button);
      },
    }));
  });
  return DecorationSet.create(doc, decorations);
}

const listTools = $prose(() => new Plugin<DecorationSet>({
  state: {
    init: (_, state) => decorate(state.doc),
    apply: (tr, previous) => tr.docChanged ? decorate(tr.doc) : previous,
  },
  props: { decorations(state) { return this.getState(state); } },
}));

export const listToolPlugins = [checklistLayout(bulletListSchema), checklistLayout(orderedListSchema), listTools];

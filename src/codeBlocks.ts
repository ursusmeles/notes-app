import { Clipboard } from '@capacitor/clipboard';
import { destroyTools, showTools, toolButton } from './blockTools';
import { subscribeLanguage, t } from './language';
import { languages } from '@codemirror/language-data';
import { classHighlighter, highlightTree } from '@lezer/highlight';
import { codeBlockSchema } from '@milkdown/kit/preset/commonmark';
import type { Node } from '@milkdown/kit/prose/model';
import { ReplaceStep } from '@milkdown/kit/prose/transform';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView, type NodeViewConstructor } from '@milkdown/kit/prose/view';
import { $prose, $view } from '@milkdown/kit/utils';

const languageOptions = [...languages].sort((a, b) => a.name.localeCompare(b.name)).map(description => ({
  description,
  tag: description.name.toLowerCase().replace(/\s+/g, '-'),
}));
const byTag = new Map(languageOptions.flatMap(option => option.description.extensions.map(ext => [ext.toLowerCase(), option] as const)));
for (const option of languageOptions) {
  for (const alias of [...option.description.alias, option.tag]) byTag.set(alias.toLowerCase(), option);
}
const languageFor = (tag: string) => byTag.get(tag.toLowerCase());
const plainText = /^(?:plain(?:text)?|text|txt)?$/i;

// Detection is local, conservative and never rewrites an unlabelled Markdown fence.
function guessLanguage(node: Node) {
  const sample = node.textContent.slice(0, 2048).trimStart();
  if (/^(?:<!doctype html|<(?:html|head|body|div|script|section|p)\b)/i.test(sample)) return 'html';
  if (/^<\?xml\b/.test(sample)) return 'xml';
  if (/^(?:\{\s*"[^"]+"\s*:|\[\s*\{\s*")/.test(sample)) return 'json';
  if (/^(?:#!.*\b(?:bash|sh|zsh)|(?:sudo |npm |git |curl |cd |export \w+=))/m.test(sample)) return 'shell';
  if (/^(?:SELECT\s+[\s\S]+?\s+FROM|INSERT INTO|CREATE TABLE|ALTER TABLE|UPDATE .+ SET)\b/i.test(sample)) return 'sql';
  if (/^(?:#!.*python|from [\w.]+ import |def \w+\(.*\):|print\(|if __name__ ==)/m.test(sample)) return 'python';
  if (/^(?:(?:export )?(?:interface|type|enum) \w+|(?:const|let) \w+: [\w[]+)/m.test(sample)) return 'typescript';
  if (/^(?:(?:export |async )?(?:const |let |var |function \w+\()|import .+ from |console\.|document\.)/m.test(sample)) return 'javascript';
  if (/^#include\s*[<"]/.test(sample)) return 'cpp';
  if (/^fn \w+\(.*\)\s*(?:-> .+ )?\{/m.test(sample)) return 'rust';
  if (/^package main\b/.test(sample)) return 'go';
  if (/^<\?php/.test(sample)) return 'php';
  if (/^[.#\w][^{]*\{\s*[\w-]+\s*:/.test(sample)) return 'css';
  return '';
}
const guesses = new WeakMap<Node, string>();
function detected(node: Node) {
  if (node.attrs.language) return languageFor(node.attrs.language);
  let tag = guesses.get(node);
  if (tag === undefined) {
    tag = guessLanguage(node);
    guesses.set(node, tag);
  }
  return languageFor(tag);
}

type CodeDisplay = { lines: boolean; wrap: boolean };
const displayKey = 'notes-code-display';
function readDisplay(): CodeDisplay {
  try {
    const saved = JSON.parse(localStorage.getItem(displayKey) || '{}');
    return { lines: saved.lines === true, wrap: saved.wrap === true };
  } catch { return { lines: false, wrap: false }; }
}

function indentCode(view: EditorView, event: KeyboardEvent) {
  if (!view.editable || event.key !== 'Tab' || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
  const { selection, tr } = view.state;
  const { $from, $to } = selection;
  if ($from.parent.type.name !== 'code_block' || !$from.sameParent($to)) return false;
  event.preventDefault();
  const text = $from.parent.textContent;
  const start = $from.start();
  let i = text.lastIndexOf('\n', $from.parentOffset - 1) + 1;
  if (!$from.parentOffset) i = 0;
  if (selection.empty && !event.shiftKey) {
    tr.insertText(' '.repeat(2 - ($from.parentOffset - i) % 2));
  } else {
    do {
      const current = start + i;
      const remove = /^(?:\t| {1,2})/.exec(text.slice(i, i + 2))?.[0].length ?? 0;
      if (!event.shiftKey) tr.insertText('  ', tr.mapping.map(current));
      else if (remove) tr.delete(tr.mapping.map(current), tr.mapping.map(current + remove));
      i = text.indexOf('\n', i) + 1;
    } while (i > 0 && i < $to.parentOffset);
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(selection.anchor), tr.mapping.map(selection.head)));
  }
  if (tr.docChanged) view.dispatch(tr.scrollIntoView());
  return true;
}

// Native selects consume the first press before a double click can reach the label.
// Keep the select as the source of truth and expose its options through the editor popover.
function searchLanguage(select: HTMLSelectElement) {
  if (select.disabled) return;
  if (select.hasAttribute('aria-expanded')) {
    document.querySelector<HTMLInputElement>('.code-language-search input')?.focus({ preventScroll: true });
    return;
  }
  const panel = document.createElement('div');
  panel.className = 'code-language-search';
  const field = document.createElement('input');
  field.type = 'search';
  field.placeholder = t('Szukaj...');
  field.setAttribute('aria-label', t('Język kodu'));
  const list = document.createElement('div');
  const empty = document.createElement('div');
  empty.textContent = t('Brak wyników.');
  empty.setAttribute('role','status');
  panel.append(field, list, empty);
  const items = Array.from(select.options).filter(option => !option.disabled).map(option => {
    const language = languageFor(option.value)?.description;
    const terms = [option.text, ...(language?.alias ?? []), ...(language?.extensions ?? [])];
    const button = toolButton(option.text,'');
    button.firstElementChild!.textContent = option.text;
    button.setAttribute('aria-pressed', String(option.selected));
    button.onclick = () => {
      select.value = option.value;
      select.dispatchEvent(new Event('change'));
      select.focus({preventScroll:true});
    };
    return { terms: terms.map(s => s.toLowerCase()), button };
  });
  let results = items;
  let index = 0;
  function highlight(i: number) {
    results[index]?.button.removeAttribute('data-current');
    index = i;
    const active = results[index]?.button;
    active?.setAttribute('data-current', '');
    active?.scrollIntoView({block:'nearest'});
  }
  function search() {
    results[index]?.button.removeAttribute('data-current');
    const query = field.value.trim().toLowerCase();
    const matches = (entry: typeof items[number]) => entry.terms.some(term => term.includes(query));
    results = query ? items.filter(matches).sort((a,b) => Number(b.terms.includes(query)) - Number(a.terms.includes(query))) : items;
    list.replaceChildren(...results.map(entry => entry.button));
    empty.hidden = results.length > 0;
    highlight(query ? 0 : Math.max(0, results.findIndex(entry => entry.button.getAttribute('aria-pressed') === 'true')));
  }
  field.oninput = search;
  field.onkeydown = event => {
    if (event.isComposing || !results.length) return;
    if (event.key === 'Enter') results[index]?.button.click();
    else if (event.key === 'ArrowDown') highlight((index + 1) % results.length);
    else if (event.key === 'ArrowUp') highlight((index + results.length - 1) % results.length);
    else return;
    event.preventDefault();
  };
  search();
  showTools(select, [], panel);
  field.focus({ preventScroll:true });
  highlight(index);
}

const codeBlockView = $view(codeBlockSchema.node, (): NodeViewConstructor => (node, view, getPos) => {
  const dom = document.createElement('div');
  dom.className = 'note-code-block';
  const select = document.createElement('select');
  select.className = 'code-language';
  select.contentEditable = 'false';
  const auto = new Option('', '');
  const plain = new Option('', 'text');
  select.add(auto);
  select.add(plain);
  const translate = () => {
    select.setAttribute('aria-label', t("Język kodu"));
    const plainLabel = t("Zwykły tekst");
    if (plain.text !== plainLabel) plain.text = plainLabel;
    const guess = !node.attrs.language && detected(node)?.description.name;
    const autoLabel = guess ? t('Auto · {0}', guess) : t('Automatycznie');
    if (auto.text !== autoLabel) auto.text = autoLabel;
  };
  translate();
  const unsubscribe = subscribeLanguage(translate);
  for (const { description, tag } of languageOptions) select.add(new Option(description.name, tag));
  const unrecognized = new Option();
  unrecognized.disabled = true;
  const pre = document.createElement('pre');
  const contentDOM = document.createElement('code');
  pre.append(contentDOM);
  const strip = document.createElement('div');
  strip.className = 'code-tools';
  strip.contentEditable = 'false';
  const lines = toolButton('Numery wierszy', '#');
  const wrap = toolButton('Zawijaj wiersze', '↵');
  const copy = toolButton('Kopiuj kod', '');
  copy.classList.add('copy-code');
  const copyFace = copy.firstElementChild as HTMLElement;
  let feedback: number | undefined;
  copy.onclick = async () => {
    try {
      await Clipboard.write({ string: node.textContent });
      copyFace.dataset.mark = '✓';
      copy.title = t('Skopiowano');
    } catch {
      copyFace.dataset.mark = '!';
      copy.title = t('Nie udało się skopiować kodu');
    }
    window.clearTimeout(feedback);
    feedback = window.setTimeout(() => {
      copyFace.dataset.mark = '';
      copy.title = t('Kopiuj kod');
    }, 1400);
  };
  const display = () => {
    const prefs = readDisplay();
    lines.setAttribute('aria-pressed', String(prefs.lines));
    wrap.setAttribute('aria-pressed', String(prefs.wrap));
    dom.dataset.wrap = String(prefs.wrap);
    dom.dataset.lines = String(prefs.lines);
  };
  display();
  const change = (key: keyof CodeDisplay) => {
    const prefs = readDisplay();
    try { localStorage.setItem(displayKey, JSON.stringify({ ...prefs, [key]: !prefs[key] })); }
    catch { return; }
    view.dom.dispatchEvent(new Event('notes-code-display'));
    view.dispatch(view.state.tr.setMeta(highlightKey, true));
  };
  view.dom.addEventListener('notes-code-display', display);
  lines.onclick = () => change('lines');
  wrap.onclick = () => change('wrap');
  strip.append(select, lines, wrap, copy);
  dom.append(strip, pre);
  let shownLanguage: string | undefined;

  function showLanguage(tag: string) {
    select.disabled = !view.editable;
    translate();
    if (shownLanguage === tag) return;
    shownLanguage = tag;
    const option = languageFor(tag);
    unrecognized.remove();
    if (option || plainText.test(tag)) select.value = option?.tag ?? (tag ? 'text' : '');
    else {
      unrecognized.text = tag;
      unrecognized.value = tag;
      select.add(unrecognized);
      select.value = tag;
    }
  }
  showLanguage(node.attrs.language ?? '');
  select.onmousedown = e => { if (!e.button) e.preventDefault(); };
  select.onclick = select.ondblclick = e => {
    e.preventDefault();
    if (view.editable) searchLanguage(select);
  };
  select.onkeydown = e => {
    if (['Enter',' ','ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault();
      if (view.editable) searchLanguage(select);
    }
  };
  select.addEventListener('change', () => {
    const pos = getPos();
    if (view.editable && pos !== undefined) view.dispatch(view.state.tr.setNodeAttribute(pos, 'language', select.value));
  });
  return {
    dom, contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      showLanguage(next.attrs.language ?? '');
      return true;
    },
    stopEvent: event => strip.contains(event.target as globalThis.Node),
    ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy() {
      destroyTools(select);
      unsubscribe();
      window.clearTimeout(feedback);
      view.dom.removeEventListener('notes-code-display', display);
    },
  };
});

const highlightKey = new PluginKey<DecorationSet>('code-block-highlight');
type Language = (typeof languages)[number];
type Token = { from: number; to: number; classes: string };

const highlightCodeBlocks = $prose(ctx => {
  const type = codeBlockSchema.type(ctx);
  const cache = new WeakMap<Node, Token[]>();
  const requested = new Set<Language>();

  function decorate(doc: Node) {
    const decorations: Decoration[] = [];
    const { lines } = readDisplay();
    doc.descendants((node, pos) => {
      if (node.type !== type) return !node.isTextblock;
      if (lines) {
        const text = node.textContent;
        let offset = 0;
        let line = 1;
        do {
          const label = String(line++);
          decorations.push(Decoration.widget(pos + 1 + offset, () => {
            const number = document.createElement('span');
            number.className = 'code-line-number';
            number.dataset.number = label;
            number.setAttribute('aria-hidden', 'true');
            return number;
          }, { side: -1, key: 'code-' + label, ignoreSelection: true }));
          offset = text.indexOf('\n', offset) + 1;
        } while (offset > 0);
      }
      const parser = detected(node)?.description.support?.language.parser;
      if (!parser) return false;
      let tokens = cache.get(node);
      if (!tokens) {
        const ranges: Token[] = [];
        highlightTree(parser.parse(node.textContent), classHighlighter, (from, to, classes) => {
          ranges.push({ from, to, classes });
        });
        cache.set(node, ranges);
        tokens = ranges;
      }
      for (const { from, to, classes } of tokens) decorations.push(Decoration.inline(pos + 1 + from, pos + 1 + to, { class: classes }));
      return false;
    });
    return DecorationSet.create(doc, decorations);
  }

  function loadLanguages(view: EditorView) {
    view.state.doc.descendants(node => {
      if (node.type !== type) return !node.isTextblock;
      const language = detected(node)?.description;
      if (language && !language.support && !requested.has(language)) {
        requested.add(language);
        void language.load().then(() => {
          if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(highlightKey, true));
        }).catch(console.error);
      }
      return false;
    });
  }

  return new Plugin({
    key: highlightKey,
    state: {
      init: (_, state) => decorate(state.doc),
      apply(tr, previous) {
        if (tr.getMeta(highlightKey)) return decorate(tr.doc);
        if (!tr.docChanged) return previous;
        // A text edit within one prose block only shifts later code samples.
        // Keep their tokens and line numbers instead of recreating every widget.
        const [step] = tr.steps;
        if (tr.steps.length === 1 && step instanceof ReplaceStep &&
            !step.slice.openStart && !step.slice.openEnd && step.slice.content.content.every(n => n.isInline)) {
          const start = tr.before.resolve(step.from);
          if (start.parent.isTextblock && start.parent.type !== type && step.to <= start.end())
            return previous.map(tr.mapping, tr.doc);
        }
        return decorate(tr.doc);
      },
    },
    props: { handleDOMEvents: { keydown: indentCode }, decorations: state => highlightKey.getState(state) },
    view(view) {
      loadLanguages(view);
      return { update: (next, previous) => { if (next.state.doc !== previous.doc) loadLanguages(next); } };
    },
  });
});

export const codeBlockPlugins = [codeBlockView, highlightCodeBlocks];

import { Clipboard } from '@capacitor/clipboard';
import { closeHistory } from '@milkdown/kit/prose/history';
import type { Node as DocNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { Check, Copy, ExternalLink, Link2Off, Pencil, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from './language';
import { bareWebUrl, linkIconTitle, webUrl } from './linkModel';
import { openWebLink } from './webLinks';
import { Button, closeOnBackdrop, dismissModal, useModal, ModalTab } from './ui';

const modes = { url: 'URL', text: 'Tekst', icon: 'Z ikoną', preview: 'Podgląd', bookmark: 'Karta' } as const;
type Mode = keyof typeof modes;
type Target = {
  doc: DocNode; from: number; to: number; href: string; label: string;
  mode: Mode; existing: boolean; title?: string;
};

function targetFor(view: EditorView, anchor?: HTMLAnchorElement): Target | undefined {
  const { doc, selection, schema } = view.state;
  let { from, to } = selection;
  if (anchor?.parentElement) {
    from = view.posAtDOM(anchor.parentElement, Array.prototype.indexOf.call(anchor.parentElement.childNodes, anchor));
    if (from < 0) return;
    to = from;
  }
  const pos = doc.resolve(from);
  if (!pos.parent.inlineContent || !pos.parent.type.allowsMarkType(schema.marks.link!)) return;
  const atom = pos.nodeAfter;
  if (atom?.type.name === 'rich_link' && to <= from + 1) {
    return { doc, from, to: from + 1, href: atom.attrs.href, label: atom.attrs.label,
      mode: atom.attrs.bookmark ? 'bookmark' : 'preview', existing: true };
  }
  const mark = schema.marks.link?.isInSet(atom?.marks ?? []);
  if (mark && webUrl(mark.attrs.href)) {
    let first = pos.index(), last = first + 1;
    while (first && mark.isInSet(pos.parent.child(first - 1).marks)) first--;
    while (last < pos.parent.childCount && mark.isInSet(pos.parent.child(last).marks)) last++;
    const start = pos.posAtIndex(first), end = pos.posAtIndex(last);
    if (to <= end) {
      const label = doc.textBetween(start, end);
      return { doc, from: start, to: end, href: mark.attrs.href, label,
        mode: mark.attrs.title === linkIconTitle ? 'icon' : label === mark.attrs.href ? 'url' : 'text', title: mark.attrs.title, existing: true };
    }
  }
  if (anchor || !pos.sameParent(doc.resolve(to))) return;
  const text = doc.textBetween(from, to, '', '\uFFFC');
  if (text.includes('\uFFFC')) return;
  const url = bareWebUrl(text);
  return { doc, from, to, href: url?.href ?? '', label: text, mode: url ? 'url' : 'text', existing: false };
}

function updateLink(view: EditorView, target: Target, mode: Mode, label: string, url?: URL) {
  if (view.isDestroyed || !view.editable || view.state.doc !== target.doc) return false;
  const { doc, from, to } = target;
  const { tr, schema } = view.state;
  const type = schema.marks.link!;
  if (mode === 'url' && url) label = url.href;
  const keepRuns = from < to && doc.textBetween(from, to, '', '\uFFFC') === label;
  const marks = type.removeFromSet(doc.resolve(from).nodeAfter?.marks ?? []);
  if (url && (mode === 'preview' || mode === 'bookmark')) {
    tr.replaceWith(from, to, schema.nodes.rich_link!.create({
      href: url.href, label: bareWebUrl(label)?.href === url.href ? '' : label, bookmark: mode === 'bookmark',
    }));
  } else {
    const text = label || url?.href || target.href;
    const title = mode === 'icon' ? linkIconTitle : target.title === linkIconTitle ? null : target.title;
    if (keepRuns) tr.removeMark(from, to, type);
    else tr.replaceWith(from, to, schema.text(text, marks));
    if (url) tr.addMark(from, from + text.length, type.create({ href: url.href, title }));
  }
  view.dispatch(closeHistory(tr).scrollIntoView());
  return true;
}

type Props = { view: EditorView; report?: (message: string) => void };

export function ExternalLinks({ view, report }: Props) {
  const [target, setTarget] = useState<Target>();
  const [hover, setHover] = useState<HTMLAnchorElement>();
  useEffect(() => {
    let timer: number | undefined;
    function anchor(event: Event) {
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
      return link && view.editable && view.dom.contains(link) && webUrl(link.getAttribute('href') ?? '') ? link : undefined;
    }
    function context(event: MouseEvent) {
      const link = anchor(event);
      if (!link) return;
      const item = targetFor(view, link);
      if (!item) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setTarget(item);
      setHover(undefined);
    }
    const hide = () => setHover(undefined);
    function over(event: PointerEvent) {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(timer);
      if (event.target instanceof Element && event.target.closest('.link-edit-hover')) return;
      const link = anchor(event);
      if (link) setHover(link);
      else timer = window.setTimeout(hide, 125);
    }
    function edit() { setTarget(targetFor(view)); }
    window.addEventListener('contextmenu', context, true);
    document.addEventListener('pointerover', over);
    window.addEventListener('scroll', hide, true);
    view.dom.addEventListener('notes-edit-link', edit);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('contextmenu', context, true);
      document.removeEventListener('pointerover', over);
      window.removeEventListener('scroll', hide, true);
      view.dom.removeEventListener('notes-edit-link', edit);
    };
  }, [view]);

  if (target && view.editable) return <LinkDialog view={view} target={target} report={report} close={() => {
    setTarget(undefined);
    if (!view.isDestroyed) view.focus();
  }} />;
  if (!hover?.isConnected || !view.editable) return null;
  const box = hover.getBoundingClientRect();
  return <Button className="link-edit-hover" aria-label={t('Edytuj link')} title={t('Edytuj link')}
    style={{ left: Math.max(4, Math.min(box.right - 28, innerWidth - 38)), top: box.top > 92 ? box.top - 30 : box.bottom + 2 }}
    onMouseDown={event => event.preventDefault()} onClick={() => {
      if (hover.isConnected) setTarget(targetFor(view, hover));
      setHover(undefined);
    }}><Pencil size={14} aria-hidden /></Button>;
}

function LinkDialog({ view, target, close, report }: Props & { target: Target; close: () => void }) {
  const dialog = useModal(true);
  const [label, setLabel] = useState(target.label);
  const [address, setAddress] = useState(target.href);
  const [mode, setMode] = useState(target.mode);
  const [copied, setCopied] = useState(false);
  const url = bareWebUrl(address.trim());
  function save(remove = false) {
    if (!remove && !url) return;
    if (!updateLink(view, target, mode, label.trim(), remove ? undefined : url!)) report?.(t("Link uległ zmianie."));
    close();
  }
  const dismiss = () => dismissModal(dialog.current,close);
  return <dialog ref={dialog} className="link-dialog" aria-label={t('Link')} onCancel={event => {event.preventDefault();dismiss();}}
    onClick={event => closeOnBackdrop(event, dismiss)}>
    <form onSubmit={event => { event.preventDefault(); save(); }}>
      <div className="link-dialog-actions">
        <input aria-label={t('Adres linku')} placeholder={t("Wklej link…")} autoFocus value={address} type="text" inputMode="url"
          spellCheck={false} autoComplete="off" onChange={event => { setAddress(event.currentTarget.value); setCopied(false); }} />
        <Button aria-label={t('Zamknij')} onClick={dismiss}><X size={16} aria-hidden /></Button>
      </div>
      <input aria-label={t('Tekst linku')} placeholder={t('Tekst linku')} value={mode === 'url' ? address : label} disabled={mode === 'url'}
        onChange={event => setLabel(event.currentTarget.value)} />
      <div className="link-dialog-modes" role="group" aria-label={t('Wygląd linku')}>
        {(Object.keys(modes) as Mode[]).map(key => <ModalTab key={key} aria-pressed={key === mode}
          onClick={() => setMode(key)}>{t(modes[key])}</ModalTab>)}
      </div>
      <div className="link-dialog-actions">
        <Button disabled={!url} aria-label={t('Otwórz link')} title={t('Otwórz link')}
          onClick={() => url && void openWebLink(url).catch(() => report?.(t('Nie udało się otworzyć linku.')))}>
          <ExternalLink size={16} aria-hidden /></Button>
        <Button disabled={!url} aria-label={t('Kopiuj adres')} title={t('Kopiuj adres')} onClick={() => {
          if (url) void Clipboard.write({ string: url.href }).then(() => setCopied(true))
            .catch(() => report?.(t('Nie udało się skopiować elementu.')));
        }}>{copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}</Button>
        {target.existing && <Button aria-label={t('Usuń link')} title={t('Usuń link')} onClick={() => save(true)}>
          <Link2Off size={16} aria-hidden /></Button>}
        <Button type="submit" disabled={!url}>{t("Zapisz")}</Button>
      </div>
    </form>
  </dialog>;
}

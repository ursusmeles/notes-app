import { t } from './language';
import { CrepeBuilder } from '@milkdown/crepe/builder';
import { listItem } from '@milkdown/crepe/feature/list-item';
import { useEffect, useRef, useState } from 'react';
import { calloutPlugins } from './callouts';
import { childNoteLayoutPlugins } from './childNoteLayout';
import { codeBlockPlugins } from './codeBlocks';
import { readCover } from './coverModel';
import { writingBlockPlugins } from './writingBlocks';
import { editingPlugins } from './editing';
import { imageBlockPlugins } from './imageBlocks';
import { webUrl } from './linkModel';
import { NoteCover } from './NoteCover';
import { NoteIcon } from './NoteIcon';
import type { SharedNote } from './noteSharing';
import { pageLinkPlugins } from './pageLinks';
import { richLinkPlugins } from './richLinks';
import { SharedDatabase } from './SharedDatabase';
import { toggleHeadingPlugins } from './toggleHeading';
import './prose.css';
import './noteSharing.css';

function ReadOnlyContent({ markdown }: { markdown: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = root.current!;
    let active = true;
    setFailed(false);
    const view = new CrepeBuilder({ root: container, defaultValue: markdown, preserveSource: true })
      .addFeature(listItem).setReadonly(true);
    view.editor.use(toggleHeadingPlugins).use(childNoteLayoutPlugins).use(richLinkPlugins)
      .use(codeBlockPlugins).use(imageBlockPlugins).use(writingBlockPlugins).use(editingPlugins).use(calloutPlugins).use(pageLinkPlugins);
    const creating = view.create().catch(() => { if (active) setFailed(true); });

    function openLink(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link) return;
      event.preventDefault();
      const url = webUrl(link.getAttribute('href') ?? '');
      if (url) window.open(url.href, '_blank', 'noopener,noreferrer');
    }

    container.addEventListener('click', openLink);
    return () => {
      active = false;
      container.removeEventListener('click', openLink);
      void creating.then(() => view.destroy()).catch(console.error);
    };
  }, [markdown]);

  return <><div className="editor-root" ref={root} />
    {failed && <p className="library-message" role="alert">{t("Nie udało się wyświetlić treści notatki.")}</p>}</>;
}

export default function SharedNoteScreen({ code }: { code: string }) {
  const [note, setNote] = useState<SharedNote>();
  const [message, setMessage] = useState("Wczytywanie notatki…");
  useEffect(() => {
    const abort = new AbortController();
    let pending = false;
    let unavailable = false;
    async function refresh() {
      if (pending || unavailable || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const response = await fetch('/api/shares/' + code, { cache: 'no-store', credentials: 'omit', redirect: 'error',
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]) });
        if (response.status === 404) {
          unavailable = true;
          setNote(undefined);
          setMessage("Link do notatki jest niedostępny.");
        } else if (response.ok) {
          const current = await response.json() as SharedNote;
          if (!abort.signal.aborted) setNote(current);
        } else {
          throw new Error('Unable to fetch shared note');
        }
      } catch {
        if (!abort.signal.aborted) setMessage("Nie udało się połączyć. Notes spróbuje ponownie.");
      } finally { pending = false; }
    }

    void refresh();
    const interval = window.setInterval(() => void refresh(), 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      abort.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [code]);

  const cover = readCover(note?.coverData);
  return <main className="screen editor-screen shared-note" data-note-font={note?.font} data-database={Boolean(note?.view) || undefined}>
    <header className="editor-nav">
      <div className="editor-nav-inner shared-note-header"><span>Notes</span><span>{t("Do odczytu")}</span></div>
    </header>
    {note ? <article className="paper">
      {cover && <NoteCover cover={cover} />}
      <div className="note-heading">
        <NoteIcon value={note.icon ?? (note.view ? 'icon:database' : null)} size={29} />
        <h1 className="note-title">{note.title.trim() || t("Bez tytułu")}</h1>
      </div>
      {note.view ? <SharedDatabase view={note.view} /> : note.markdown && <ReadOnlyContent markdown={note.markdown} />}
    </article> : <p className="paper shared-note-message" role="status">{t(message)}</p>}
  </main>;
}

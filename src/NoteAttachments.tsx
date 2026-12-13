import type { Ctx } from '@milkdown/kit/ctx';
import { Download, Eye, FileText, Trash2 } from 'lucide-react';
import { lazy, Suspense, useRef, useState } from 'react';
import { attachmentBlob, saveAttachment } from './attachments';
import type { Attachment } from '../shared/attachments.mjs';
import { locale, t, useLanguage } from './language';
import { mediaCtx, type MediaContext } from './mediaContext';
import { markdownWithFiles } from './mediaFiles';
import type { Connection } from './notebooks';
import { Button } from './ui';

const PdfAttachment = lazy(() => import('./PdfAttachment'));

export function useEditorMedia(options: MediaContext & { files: Attachment[] }) {
  const latest = useRef(options);
  latest.current = options;
  return {
    configure: (ctx: Ctx) => ctx.set(mediaCtx.key, () => ({
      notebookId: latest.current.notebookId, connection: latest.current.connection,
    })),
    initialMarkdown: (markdown: string) => markdownWithFiles(markdown, latest.current.files),
  };
}

function fileSize(bytes: number) {
  const mb = bytes >= 1024 * 1024;
  const amount = mb ? bytes / (1024 * 1024) : Math.max(1, Math.round(bytes / 1024));
  return amount.toLocaleString(locale(), { maximumFractionDigits: 1 }) + (mb ? ' MB' : ' KB');
}

export function AttachmentRow({ notebookId, connection, file, onRemove }: {
  notebookId?: string; connection?: Connection; file: Attachment; onRemove?: () => Promise<void> | void;
}) {
  useLanguage();
  const [preview, setPreview] = useState<Blob>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pdf = file.type === 'application/pdf';

  async function run(task: () => Promise<unknown> | void) {
    setBusy(true);
    setError('');
    try { await task(); }
    catch (issue) { setError(issue instanceof Error ? issue.message : t("Nie udało się otworzyć pliku.")); }
    finally { setBusy(false); }
  }

  return <div className="attachment-item">
    <div className="attachment-row" title={notebookId ? undefined : t("Plik jest dostępny tylko w notesie.")}>
      <FileText size={17} aria-hidden="true" />
      <span className="attachment-name" title={file.name}>{file.name}</span>
      <span className="attachment-size">{fileSize(file.size)}</span>
      {notebookId && pdf && <Button className="icon-button" disabled={busy} aria-expanded={Boolean(preview)}
        aria-label={t("Podgląd PDF")} title={t("Podgląd PDF")} onClick={() => preview ? setPreview(undefined) :
          void run(async () => setPreview(await attachmentBlob(notebookId, file, connection)))}>
        <Eye size={16} aria-hidden="true" />
      </Button>}
      {notebookId && <Button className="icon-button" disabled={busy} aria-label={t("Pobierz: {0}", file.name)} title={t("Pobierz")}
        onClick={() => void run(async () => saveAttachment(file, await attachmentBlob(notebookId, file, connection)))}>
        <Download size={16} aria-hidden="true" />
      </Button>}
      {onRemove && <Button className="icon-button note-action-delete" disabled={busy} aria-label={t("Usuń załącznik: {0}", file.name)}
        onClick={() => void run(onRemove)}><Trash2 size={16} aria-hidden="true" /></Button>}
    </div>
    {error && <p className="attachment-error" role="alert">{error}</p>}
    {preview && <Suspense fallback={<p className="attachment-status" role="status">{t("Wczytywanie PDF…")}</p>}>
      <PdfAttachment file={preview} name={file.name} />
    </Suspense>}
  </div>;
}

// Database notes have no document body in which to place file blocks.
export function NoteAttachments({ notebookId, connection, files, onRemove }: {
  notebookId: string; connection?: Connection; files: Attachment[]; onRemove: (file: Attachment) => Promise<void>;
}) {
  if (!files.length) return null;
  return <ul className="note-attachments" aria-label={t("Załączniki")}>
    {files.map(file => <li key={file.id + ':' + file.name}><AttachmentRow file={file} notebookId={notebookId}
      connection={connection} onRemove={() => onRemove(file)} /></li>)}
  </ul>;
}

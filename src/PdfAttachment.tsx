import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from './language';
import { Button } from './ui';

GlobalWorkerOptions.workerSrc = worker;

export default function PdfAttachment({ file, name }: { file: Blob; name: string }) {
  const [document, setDocument] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    let loading: ReturnType<typeof getDocument> | undefined;
    void file.arrayBuffer().then(buffer => {
      if (!active) return;
      loading = getDocument({ data: new Uint8Array(buffer), enableXfa: false, useWasm: false });
      return loading.promise;
    }).then(pdf => { if (active && pdf) setDocument(pdf); }).catch(() => { if (active) setError(true); });
    return () => { active = false; void loading?.destroy().catch(() => {}); };
  }, [file]);

  useEffect(() => {
    const element = canvas.current;
    if (!document || !element) return;
    let active = true;
    let render: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    void document.getPage(page).then(content => {
      if (!active) return;
      const base = content.getViewport({ scale: 1 });
      const scale = Math.min(1100 / base.width, 1600 / base.height, 1.65);
      const viewport = content.getViewport({ scale });
      element.width = Math.ceil(viewport.width);
      element.height = Math.ceil(viewport.height);
      render = content.render({ canvas: element, viewport });
      return render.promise;
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; render?.cancel(); };
  }, [document, page]);

  if (error) return <p className="attachment-error" role="status">{t("Nie udało się wyświetlić PDF.")}</p>;
  if (!document) return <p className="attachment-status" role="status">{t("Wczytywanie PDF…")}</p>;
  return <div className="pdf-preview">
    {document.numPages > 1 && <div className="pdf-pages">
      <Button className="icon-button" disabled={page === 1} aria-label={t("Poprzednia strona PDF")} onClick={() => setPage(current => current - 1)}>
        <ChevronLeft size={16} aria-hidden="true" />
      </Button>
      <span>{page} / {document.numPages}</span>
      <Button className="icon-button" disabled={page >= document.numPages} aria-label={t("Następna strona PDF")} onClick={() => setPage(current => current + 1)}>
        <ChevronRight size={16} aria-hidden="true" />
      </Button>
    </div>}
    <canvas ref={canvas} aria-label={t("{0}, strona {1}", name, page)} role="img" />
  </div>;
}

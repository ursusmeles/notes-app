import { ArrowDownToLine, Check, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { dateFormatter, t } from './language';
import { Button } from './ui';
import type { Comparison, Difference } from './website';

export type Review = Comparison & { code: string; copyRevision: string; time: number };

function label(item: Difference) {
  switch (item.kind) {
    case 'field': case 'block': return item.label;
    case 'title': return t("Tytuł");
    case 'intro': return t("Wstęp");
    case 'markdown': return t("Treść wpisu");
    case 'date': return t("Data");
    case 'cover': return t("Okładka wpisu");
    case 'new': return t("Dodaj jako szkic");
    case 'local': return t("Tylko w Notes");
    case 'draft': return t("Slug zajęty w Notes");
  }
}

export function WebsiteCheck({ review, busy, onCheck }: {
  review?: Review; busy: boolean; onCheck: () => void;
}) {
  const count = review?.differences.length;
  return <div className="website-check">
    <span role="status">
      {review && <>{count ? t("Różnice · {0}", count) : <><Check size={15} aria-hidden="true"/>{t("Treść aktualna")}</>}
        <small>{dateFormatter({ timeStyle: 'short' }).format(review.time)}</small></>}
    </span>
    <Button className="db-action" disabled={busy} onClick={onCheck}>
      <RefreshCw size={14} aria-hidden="true"/>{t("Sprawdź zmiany")}
    </Button>
  </div>;
}

export function WebsitePreview({ review, busy, onCancel, onPull }: {
  review: Review; busy: boolean; onCancel: () => void; onPull: (selected: number[]) => void;
}) {
  const [selected, select] = useState<number[]>([]);
  const changes = review.differences;
  const available = changes.flatMap((item, i) => item.kind === 'local' || item.kind === 'draft' ? [] : [i]);
  const all = available.length === selected.length;
  return <>
    <div className="website-actions">
      <strong>{t("Różnice · {0}", changes.length)}</strong>
      {available.length > 1 && <Button className="db-action" disabled={busy} onClick={() => select(all ? [] : available)}>
        {all ? t("Odznacz wszystko") : t("Zaznacz wszystko")}
      </Button>}
    </div>
    <div className="website-diffs">
      {changes.map((item, i) => {
        const checked = selected.includes(i);
        const title = item.language.toUpperCase() + ' · ' + item.title;
        return <section key={i} data-selected={checked || undefined}>
          <label>
            {available.includes(i) && <input type="checkbox" checked={checked} disabled={busy}
              onChange={() => select(checked ? selected.filter(n => n !== i) : [...selected, i])} />}
            <strong>{title}</strong><small>{label(item)}</small>
          </label>
          <div className="website-values">
            <div><small>Notes</small><span>{item.before || '—'}</span></div>
            <div><small>{t("Witryna")}</small><span>{item.after || '—'}</span></div>
          </div>
        </section>;
      })}
    </div>
    {available.length > 0 && <p>{t("Wybrane wartości z witryny zastąpią treść w Notes.")}</p>}
    <div className="website-actions">
      <Button className="db-action" disabled={busy} onClick={onCancel}>{t("Wstecz")}</Button>
      {available.length > 0 && <Button className="primary-button" disabled={busy || !selected.length} onClick={() => onPull(selected)}>
        <ArrowDownToLine size={15} aria-hidden="true"/>{t("Pobierz z witryny")} · {selected.length}
      </Button>}
    </div>
  </>;
}

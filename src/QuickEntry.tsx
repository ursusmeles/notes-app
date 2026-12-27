import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { useContext, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { EntryHost } from './EntryActions';
import { draftValues, encodeDatabaseData, entryValues, type Database, type Row, type Values, type View } from './databaseModel';
import { t } from './language';
import type { Note } from './noteModel';

export function isQuickEntry(row: Row): row is Row & { quickTitle: ReactElement } {
  return 'quickTitle' in row;
}

// Apply unambiguous filter defaults first. A specific lane or day takes precedence.
function initialValues(config: Database, view: View, placement: Values) {
  const values = entryValues(config);
  for (const { property, op, value } of view.filters) {
    const field = config.properties.find(field => field.id === property);
    if (!field || field.type === 'formula' || field.type === 'rollup') continue;
    if (op === 'empty') values[property] = null;
    else if (op === 'eq' && value != null && value !== '') values[property] = value;
    else if (op === 'ne' && field.type === 'checkbox') values[property] = !value;
    else if (op === 'contains' && (field.type === 'tags' || field.type === 'relation') && typeof value === 'string' && value) {
      const current = values[property];
      values[property] = [...new Set([...(Array.isArray(current) ? current : []), value])];
    } else continue;
    if (view.filterJoin === 'any') break;
  }
  return draftValues({ ...values, ...placement });
}

function QuickTitle({ save, cancel }: { save: (title: string) => Promise<void>; cancel: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    const field = input.current!;
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (Capacitor.getPlatform() === 'android' && document.activeElement === field) void Keyboard.show().catch(() => {});
  }, []);

  async function finish(discard = false) {
    if (finished.current) return;
    finished.current = true;
    const field = input.current!;
    const title = field.value.trim();
    if (discard || !title) return cancel();
    field.readOnly = true;
    setFailed(false);
    try {
      await save(title);
    } catch {
      finished.current = false;
      field.readOnly = false;
      setFailed(true);
      field.focus();
    }
  }

  return <form className="db-quick-title" onSubmit={event => {
    event.preventDefault();
    event.stopPropagation();
    void finish();
  }}>
    <input ref={input} aria-label={t('Nowy wpis')} placeholder={t('Tytuł')} enterKeyHint="done" autoComplete="off"
      onBlur={() => void finish()} onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          void finish(event.key === 'Escape');
        }
      }}/>
    {failed && <span role="alert" className="db-error">{t('Nie udało się utworzyć notatki.')}</span>}
  </form>;
}

export function useQuickEntry(source: string, entries: Note[], config: Database, view: View, readOnly: boolean) {
  const host = useContext(EntryHost);
  const [draft, setDraft] = useState<{ view: string; row: Row }>();
  if (!host || readOnly) return {};
  function start(placement: Values = {}) {
    const values = initialValues(config, view, placement);
    const note: Note = {
      id: crypto.randomUUID(), parentId: source, title: '', markdown: '', icon: null, font: 'sans',
      archivedAt: null, updatedAt: Date.now(), position: entries.reduce((min, n) => Math.min(min, n.position), 0) - 1,
      databaseData: Object.keys(values).length ? encodeDatabaseData({ values }) : undefined,
    };
    setDraft({ view: view.id, row: { note, values } });
  }
  if (!draft || draft.view !== view.id || draft.row.note.parentId !== source) return { start };
  const cancel = () => setDraft(current => current === draft ? undefined : current);
  const save = async (title: string) => {
    await host.insert({ ...draft.row.note, title, updatedAt: Date.now() });
    cancel();
  };
  return { start, row: { ...draft.row, quickTitle: <QuickTitle key={draft.row.note.id} save={save} cancel={cancel}/> } };
}

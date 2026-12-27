import { UsersRound } from 'lucide-react';
import { t } from './language';
import { setLiveName, useLiveName } from './live';
import './live.css';

export function LiveControls({ id }: { id: string }) {
  const value = useLiveName(id);
  return <div className="live-controls">
    <label className="db-action"><UsersRound size={15} aria-hidden="true" />{t("Wspólna edycja na żywo")}
      <input type="checkbox" checked={value !== null}
        onChange={event => setLiveName(id, event.target.checked ? '' : null)} />
    </label>
    {value !== null && <input key={value} className="db-input" aria-label={t("Wyświetlana nazwa")} maxLength={32}
      defaultValue={value} onBlur={event => {
        const name = event.currentTarget.value.trim();
        event.currentTarget.value = name;
        if (name !== value) setLiveName(id, name);
      }}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      placeholder={t("Wyświetlana nazwa (opcjonalnie)")} />}
  </div>;
}

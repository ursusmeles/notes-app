import { Languages, SunMoon } from 'lucide-react';
import { useId, useRef, useSyncExternalStore } from 'react';
import { CheckForUpdates } from './androidUpdates';
import { version } from '../package.json';
import { currentLanguagePreference, setLanguage, t, type LanguagePreference } from './language';
import { currentTheme, setTheme, subscribeTheme, themeLabels, type Theme } from './theme';

const languageLabels = { system: 'System', pl: 'Polski', en: 'English' } as const;

export type NotebookOptions = { tasks:boolean; daily:boolean };
export function NotesMenu({ headingId, options, toggle, configure }: { headingId: string; configure:()=>void; options: NotebookOptions; toggle:(key:keyof NotebookOptions)=>void }) {
  const selected = useSyncExternalStore(subscribeTheme, currentTheme);
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const trigger = <button className="notes-menu-trigger" type="button" popoverTarget={id} onClick={event => {
    const bounds = event.currentTarget.getBoundingClientRect();
    menu.current?.style.setProperty('--notes-menu-x', bounds.left + 'px');
    menu.current?.style.setProperty('--notes-menu-y', bounds.bottom + 'px');
  }}>Notes</button>;

  return <>
    <h1 id={headingId}>{trigger}</h1>
    <div className="note-actions-menu notes-menu" popover="auto" id={id} ref={menu} role="group" aria-label={t("Ustawienia Notes")}>
      <div className="notes-menu-label"><SunMoon size={17} aria-hidden="true" />{t("Motyw")}</div>
      <fieldset className="notes-menu-options">
        <legend className="visually-hidden">{t("Motyw")}</legend>
        {(Object.keys(themeLabels) as Theme[]).map(theme => <label key={theme}>
          <input className="visually-hidden" type="radio" name={id + '-theme'} checked={selected === theme} onChange={() => setTheme(theme)} />
          <span>{t(themeLabels[theme])}</span>
        </label>)}
      </fieldset>
      <div className="notes-menu-label"><Languages size={17} aria-hidden="true" />{t("Język")}</div>
      <fieldset className="notes-menu-options">
        <legend className="visually-hidden">{t("Język")}</legend>
        {(Object.keys(languageLabels) as LanguagePreference[]).map(language => <label key={language}>
          <input className="visually-hidden" type="radio" name={id + '-language'} checked={currentLanguagePreference() === language}
            onChange={() => setLanguage(language)} />
          <span lang={language === 'system' ? undefined : language}>{languageLabels[language]}</span>
        </label>)}
      </fieldset>
      {(['tasks','daily'] as const).map(key => <label key={key} className="notebook-option">
        {key === 'tasks' ? t("Wszystkie zadania") : t("Notatki dzienne")}
        <input type="checkbox" checked={options[key]} onChange={() => toggle(key)}/>
      </label>)}
      {options.daily && <button className="daily-options" onClick={()=>{menu.current?.hidePopover();configure();}}>
        {t("Ustawienia notatek dziennych…")}</button>}
      <CheckForUpdates onAvailable={() => menu.current?.hidePopover()} />
      <p className="notes-menu-version">{t("Wersja")} {version}</p>
    </div>
  </>;
}

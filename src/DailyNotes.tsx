import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, List, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { dailyDate, dailyId, localDateKey } from './dailyModel';
import { dateFormatter, t } from './language';
import { noteTitle, type Note } from './noteModel';
import { notebookStorageKey } from './notes';
import type { Entry } from './searchCache';
import { Button, SidebarButton } from './ui';
import './daily.css';

type Day = { key: string; note: Note };
type Open = (note: Note) => void;

function groupDays(notes: Note[]) {
  const months = new Map<string,Day[]>();
  const byDate = new Map<string,Note>();
  for (const note of notes) {
    const key = dailyDate(note.id);
    if (key) byDate.set(key,note);
  }
  for (const key of [...byDate.keys()].sort().reverse()) {
    const month = key.slice(0,7);
    if (!months.has(month)) months.set(month,[]);
    months.get(month)!.push({key,note:byDate.get(key)!});
  }
  return {months, byDate};
}

function useToday() {
  const [today,setToday] = useState(localDateKey);
  useEffect(() => {
    let timer: number;
    function refresh() {
      const now = new Date();
      setToday(localDateKey(now));
      const midnight = new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
      clearTimeout(timer);
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime() + 50);
    }
    refresh();
    document.addEventListener('visibilitychange',refresh);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange',refresh); };
  },[]);
  return today;
}

// Treat ISO keys as civil dates. Calendar arithmetic is independent of DST.
function monthLabel(month: string) {
  return dateFormatter({month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01'));
}

function relativeMonth(month: string, delta: number) {
  const date = new Date(month+'-01');
  date.setUTCMonth(date.getUTCMonth()+delta);
  return date;
}

function Month({month,today,byDate,move,open,add}:{
  month:string; today:string; byDate:Map<string,Note>; move:(month:string)=>void; open:Open; add?:()=>void;
}) {
  const start = relativeMonth(month,0);
  const offset = (start.getUTCDay()+6)%7;
  const last = relativeMonth(month,1);
  last.setUTCDate(0);
  const current = today.slice(0,7);
  const weekday = dateFormatter({weekday:'short',timeZone:'UTC'});
  const full = dateFormatter({dateStyle:'full',timeZone:'UTC'});
  return <section className="daily-calendar">
    <header>
      <h2 aria-live="polite">{monthLabel(month)}</h2>
      {current !== month && <Button className="daily-reset" onClick={()=>move(current)}>{t("Dzisiaj")}</Button>}
      <Button className="icon-button" aria-label={t("Poprzedni miesiąc")} onClick={()=>move(relativeMonth(month,-1).toISOString().slice(0,7))}>
        <ChevronLeft size={17}/>
      </Button>
      <Button className="icon-button" aria-label={t("Następny miesiąc")} onClick={()=>move(relativeMonth(month,1).toISOString().slice(0,7))}>
        <ChevronRight size={17}/>
      </Button>
    </header>
    <div className="daily-grid">
      {Array.from({length:7},(_,i) => <span className="daily-weekday" key={i}>
        {weekday.format(Date.UTC(start.getUTCFullYear(),start.getUTCMonth(),1-offset+i))}
      </span>)}
      {Array.from({length:last.getUTCDate()},(_,i) => {
        const key = month+'-'+String(i+1).padStart(2,'0');
        const note = byDate.get(key);
        const create = key === today && !note && add;
        const label = full.format(new Date(key));
        const title = note ? noteTitle(note) : '';
        return <Button key={key} className="daily-cell" style={i===0 ? {gridColumnStart:offset+1} : undefined}
          data-note-open-id={note?.id} disabled={!note && !create} aria-current={key===today ? 'date' : undefined}
          aria-label={note ? label+' · '+title : create ? label+' · '+t("Dodaj dzisiejszą notatkę") : label}
          title={title || label} onClick={()=>note ? open(note) : create && create()}>
          <time dateTime={key}>{i+1}</time>
          {note && <span className="daily-cell-title">{title}</span>}
          {create && <Plus size={12} aria-hidden="true"/>}
        </Button>;
      })}
    </div>
  </section>;
}

export function DailyNotes({notebook,notes,entries,archiveIds,tabs,expanded,sidebar,open,showToday,busy,error,month,move}:{
  notebook:string; notes:Note[]; entries:Map<string,Entry>; archiveIds:Set<string>; tabs:ReactNode; expanded?:boolean;
  sidebar:()=>void; open:Open; showToday:()=>void; busy:boolean; error:string; month?:string; move:(month:string)=>void;
}) {
  const key = notebookStorageKey(notebook,'notes-daily-view');
  const [calendar,setCalendar] = useState(() => localStorage.getItem(key)==='calendar');
  const today = useToday();
  const {months,byDate} = useMemo(()=>groupDays(notes),[notes]);
  const existing = byDate.get(today);
  const archived = archiveIds.has(dailyId(today));
  const weekday = dateFormatter({weekday:'short',timeZone:'UTC'});
  function switchView(value: boolean) {
    setCalendar(value);
    try { localStorage.setItem(key,value?'calendar':'list'); } catch { /* Optional display preference. */ }
  }

  return <main className="screen daily-screen">{tabs}
    <header className="editor-nav"><div className="editor-nav-inner">
      <SidebarButton expanded={expanded} onClick={sidebar}/>
      <Button className="daily-today" disabled={busy} onClick={showToday} data-note-open-id={existing?.id}>
        {existing || archived ? <ArrowUpRight size={16}/> : <Plus size={16}/>}
        {archived ? t("Dzisiaj w archiwum") : existing ? t("Otwórz dzisiejszą notatkę") : t("Dodaj dzisiejszą notatkę")}
      </Button>
    </div></header>
    <section className="paper">
      <div className="daily-title">
        <h1>{t("Notatki dzienne")}</h1>
        <div className="daily-switch" role="group" aria-label={t("Widok")}>
          <Button aria-label={t("Lista")} title={t("Lista")} aria-pressed={!calendar} onClick={()=>switchView(false)}><List size={16}/></Button>
          <Button aria-label={t("Kalendarz")} title={t("Kalendarz")} aria-pressed={calendar} onClick={()=>switchView(true)}><CalendarDays size={16}/></Button>
        </div>
      </div>
      {error && <p className="library-message" role="alert">{error}</p>}
      {calendar ? <Month month={month ?? today.slice(0,7)} today={today} byDate={byDate} move={move} open={open}
        add={busy || archived ? undefined : showToday}/> : <>
        {!months.size && <p className="daily-empty">{t("Brak notatek dziennych.")}</p>}
        {[...months].map(([month,days]) => <section key={month} className="daily-month">
          <h2>{monthLabel(month)}</h2>
          {days.map(({key,note})=>{
            const entry = entries.get(note.id);
            const excerpt = entry?.updatedAt === note.updatedAt ? entry.display.slice(0,180) : '';
            return <Button key={key} className="daily-row" data-note-open-id={note.id} aria-current={key===today?'date':undefined}
              onClick={()=>open(note)}>
              <time dateTime={key}><b>{Number(key.slice(-2))}</b>{weekday.format(new Date(key))}</time>
              <span className="daily-text">
                <strong>{noteTitle(note)}</strong>
                {excerpt && <span>{excerpt}</span>}
              </span>
              {key === today && <small>{t("Dzisiaj")}</small>}
              <ChevronRight size={15} aria-hidden="true"/>
            </Button>;
          })}
        </section>)}
      </>}
    </section>
  </main>;
}

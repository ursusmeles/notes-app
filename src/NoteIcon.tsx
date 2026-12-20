import type { Note } from './noteModel';
import { readDatabaseData } from './databaseModel';
import { t } from './language';
import {
  Aperture, Archive, BookOpen, Bookmark, BriefcaseBusiness, CalendarDays, Camera, CircleCheck,
  ClipboardList, CodeXml, Compass, Database, Feather, FileText, Flag, FlaskConical, Folder, Globe,
  Heart, House, Image, Leaf, Lightbulb, Link, ListTodo, Map, Mic, Moon, Mountain, Music2,
  NotebookPen, Palette, PenLine, Pin, Search, Sparkles, Star, Sun, Tag, Wallet, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button, closeOnBackdrop, dismissModal, useModal, ModalTab } from './ui';

const icons = {
  file: [FileText, 'Notatka'], database: [Database, 'Baza danych'], book: [BookOpen, 'Książka'], bookmark: [Bookmark, 'Zakładka'],
  notebook: [NotebookPen, 'Notatnik'], pen: [PenLine, 'Pióro'], clipboard: [ClipboardList, 'Schowek'],
  check: [CircleCheck, 'Gotowe'], todos: [ListTodo, 'Zadania'], calendar: [CalendarDays, 'Kalendarz'],
  pin: [Pin, 'Pinezka'], tag: [Tag, 'Etykieta'], folder: [Folder, 'Folder'], archive: [Archive, 'Archiwum'],
  link: [Link, 'Link'], search: [Search, 'Szukaj'], home: [House, 'Dom'], case: [BriefcaseBusiness, 'Praca'],
  wallet: [Wallet, 'Portfel'], idea: [Lightbulb, 'Pomysł'], code: [CodeXml, 'Kod'], flask: [FlaskConical, 'Nauka'],
  palette: [Palette, 'Paleta'], image: [Image, 'Obraz'], aperture: [Aperture, 'Przysłona'],
  camera: [Camera, 'Aparat'], mic: [Mic, 'Mikrofon'], music: [Music2, 'Muzyka'], star: [Star, 'Gwiazda'],
  heart: [Heart, 'Serce'], sparkles: [Sparkles, 'Iskry'], energy: [Zap, 'Energia'], sun: [Sun, 'Słońce'],
  moon: [Moon, 'Księżyc'], leaf: [Leaf, 'Liść'], feather: [Feather, 'Piórko'], mountain: [Mountain, 'Góry'],
  map: [Map, 'Mapa'], compass: [Compass, 'Kompas'], globe: [Globe, 'Świat'], flag: [Flag, 'Flaga'],
} satisfies Record<string, [LucideIcon, string]>;

let emojis: typeof import('./EmojiPicker').default | undefined;
export function prepareEmojis() {
  return import('./EmojiPicker').then(module => emojis = module.default);
}

export function noteIcon(note?: Note, database?: boolean) {
  return note?.icon ?? (note && (database ?? readDatabaseData(note).config?.enabled) ? 'icon:database' : null);
}

export function NoteIcon({ value, size = 22 }: { value: string | null; size?: number }) {
  if (value?.startsWith('emoji:')) {
    return <span aria-hidden="true" className="page-emoji" style={{ fontSize: size }}>{value.slice(6)}</span>;
  }
  const key = value?.slice(5) ?? 'file';
  const Icon: LucideIcon = Object.hasOwn(icons, key) ? icons[key as keyof typeof icons][0] : FileText;
  return <Icon size={size} strokeWidth={1.6} aria-hidden="true" />;
}

export function IconPicker({ value, onClose, onSelect }: {
  value: string | null;
  onClose: () => void;
  onSelect: (value: string | null) => void;
}) {
  const dialog = useModal(true);
  const dismiss = () => dismissModal(dialog.current, onClose);
  const headingId = useId();
  const [tab, setTab] = useState(value?.startsWith('icon:') ? 'icons' : 'emojis');
  const [EmojiPicker, setPicker] = useState(() => emojis);
  useEffect(() => {
    if (tab !== 'emojis' || EmojiPicker) return;
    let live = true;
    void prepareEmojis().then(picker => { if (live) setPicker(() => picker); }).catch(console.error);
    return () => { live = false; };
  }, [tab, EmojiPicker]);

  return (
    <dialog ref={dialog} className="icon-picker" data-tab={tab} aria-labelledby={headingId}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={(event) => closeOnBackdrop(event, dismiss)}>
      <header className="picker-header">
        <h2 id={headingId}>{t("Ikona notatki")}</h2>
        <Button className="icon-button" aria-label={t("Zamknij wybór ikony")} onClick={dismiss}>
          <X size={19} aria-hidden="true" />
        </Button>
      </header>
      <div className="picker-tabs" role="group" aria-label={t("Rodzaj ikony")}>
        <ModalTab aria-pressed={tab === 'emojis'} onClick={() => setTab('emojis')}>Emoji</ModalTab>
        <ModalTab aria-pressed={tab === 'icons'} onClick={() => setTab('icons')}>{t("Ikony")}</ModalTab>
      </div>
      {tab === 'emojis' ? (
        EmojiPicker ? <EmojiPicker value={value} onSelect={onSelect} />
          : <p className="emoji-status" role="status">{t("Wczytywanie emoji…")}</p>
      ) : (
        <div className="icon-grid">
          {Object.entries(icons).map(([id, [, label]]) => {
            const icon = id === 'file' ? null : `icon:${id}`;
            return (
              <Button className="icon-button" aria-label={t(label)} aria-pressed={value === icon}
                key={id} title={t(label)} onClick={() => onSelect(icon)}>
                <NoteIcon value={icon} />
              </Button>
            );
          })}
        </div>
      )}
    </dialog>
  );
}

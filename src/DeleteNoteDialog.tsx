import { t } from './language';
import { noteTitle, type Note } from './noteModel';
import { Button, closeOnBackdrop, dismissModal, useModal } from './ui';

export function DeleteNoteDialog({ note, descendantCount, busy, error, onCancel, onDelete }: {
  note: Note | null;
  descendantCount: number;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const dialog = useModal(Boolean(note));
  const dismiss = () => dismissModal(dialog.current, onCancel);
  return (
    <dialog ref={dialog} className="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-message"
      onCancel={(event) => { event.preventDefault(); if (!busy) dismiss(); }}
      onClick={(event) => { if (!busy) closeOnBackdrop(event, dismiss); }}>
      <header><h2 id="delete-title">{t("Usunąć notatkę?")}</h2></header>
      <p id="delete-message">{note ? t("Notatka „{0}” zostanie trwale usunięta.", noteTitle(note)) : null}
        {descendantCount ? t(" Obejmuje to wszystkie notatki podrzędne ({0}).", descendantCount) : ''}</p>
      {error ? <p className="dialog-error" role="alert">{error}</p> : null}
      <footer>
        <Button className="dialog-button" autoFocus disabled={busy} onClick={dismiss}>{t("Anuluj")}</Button>
        <Button className="dialog-button danger-button" disabled={busy} onClick={onDelete}>{t("Usuń")}</Button>
      </footer>
    </dialog>
  );
}

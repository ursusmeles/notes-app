import { dateFormatter, t } from './language';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { useRef, useState, type ComponentProps, type CSSProperties, type TouchEvent } from 'react';
import { noteMenuFromKeyboard, noteMenuFromMouse, type OpenNoteMenu } from './NoteContextMenu';
import { NoteIcon, noteIcon } from './NoteIcon';
import { noteTitle, type Note } from './noteModel';
import { Button } from './ui';

export type RowSide = 'start' | 'end';
const axisThreshold = 10;
const revealThreshold = 42;
const clickCooldown = 300;

export function NoteRowContents({ note, showDate = true, database }: { note: Note; showDate?: boolean; database?: boolean }) {
  return <><NoteIcon value={noteIcon(note, database)} size={19} />
    <span className="note-row-title">{noteTitle(note)}</span>
    {database ? <span className="note-row-type">{t("baza danych")}</span>
      : showDate ? <time dateTime={new Date(note.updatedAt).toISOString()}>
        {dateFormatter({ month: 'short', day: 'numeric' }).format(note.updatedAt)}
      </time> : null}</>;
}

function RowActionButton({ className, visible, active, onAction, children, disabled }: {
  className: string;
  visible: boolean;
  active: boolean;
  disabled: boolean;
  onAction: () => void;
  children: ComponentProps<typeof Button>['children'];
}) {
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  return (
    <Button className={`row-action ${className}`} data-visible={visible}
      aria-hidden={!active} tabIndex={active ? 0 : -1} disabled={disabled}
      onPointerDown={(event) => {
        if (event.pointerType === 'touch' && event.isPrimary && active && !disabled) {
          press.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }
      }}
      onPointerCancel={() => { press.current = null; }}
      onPointerUp={(event) => {
        const start = press.current;
        press.current = null;
        if (!start || start.id !== event.pointerId || !active || disabled) return;
        const { clientX: x, clientY: y } = event;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (Math.hypot(x - start.x, y - start.y) <= axisThreshold &&
          x >= left && x < right && y >= top && y < bottom) onAction();
      }}
      onClick={(event) => {
        // A touch release uses the button's bounds instead of the browser's adjusted tap position.
        const native = event.nativeEvent;
        if (active && !disabled && !(native instanceof PointerEvent && native.pointerType === 'touch')) onAction();
      }}>
      {children}
    </Button>
  );
}

export function NoteListRow({ note, side, mode, disabled, dragging, branch, database, onOpen, onReveal, onPrimaryAction, onDelete, buttonProps, onMenu }: {
  note: Note;
  side: RowSide | null;
  mode: 'archive' | 'restore';
  disabled: boolean;
  dragging?: boolean;
  branch?: { expanded: boolean; toggle: () => void };
  database: boolean;
  onOpen: () => void;
  onReveal: (side: RowSide | null) => void;
  onPrimaryAction: () => void;
  onDelete: () => void;
  onMenu?: OpenNoteMenu;
  buttonProps?: ComponentProps<typeof Button>;
}) {
  const swipe = useNoteSwipe(side, disabled || !!dragging || !!onMenu, onReveal);
  const [caretMoved, setCaretMoved] = useState(false);
  const PrimaryIcon = mode === 'archive' ? Archive : ArchiveRestore;
  const primaryLabel = mode === 'archive' ? t("Archiwizuj") : t("Przywróć");
  return (
    <div className={onMenu ? 'desktop-note-row' : 'row-slide'}>
      <div className="row-cover" data-action={side} data-swiping={swipe.moving} data-branch={!!branch || undefined} style={swipe.style}>
        <Button {...buttonProps} className="note-row swipe-note" data-note-open-id={note.id}
          aria-keyshortcuts={onMenu ? 'Shift+F10' : 'Alt+ArrowRight Alt+ArrowLeft'}
          aria-haspopup={onMenu ? 'menu' : undefined} disabled={disabled}
          onClick={onMenu ? onOpen : () => swipe.open(onOpen)}
          onContextMenu={event => noteMenuFromMouse(event, note, onMenu)}
          onTouchStart={(event) => { swipe.begin(event); buttonProps?.onTouchStart?.(event); }}
          onTouchMove={swipe.move} onTouchEnd={swipe.end} onTouchCancel={swipe.cancel}
          onKeyDown={(event) => {
            if (noteMenuFromKeyboard(event, note, onMenu)) return;
            if (!onMenu && event.altKey && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
              event.preventDefault();
              onReveal(event.key === 'ArrowRight' ? 'start' : 'end');
            } else buttonProps?.onKeyDown?.(event);
          }}>
          <NoteRowContents note={note} showDate={!branch} database={database} />
        </Button>
        {branch ? <Button className="tree-branch-button" aria-label={`${branch.expanded ? t("Zwiń") : t("Rozwiń")}: ${noteTitle(note)}`}
          aria-expanded={branch.expanded} data-moved={caretMoved || undefined} disabled={disabled || !!dragging || swipe.moving || !!side}
          onClick={() => { setCaretMoved(true); branch.toggle(); }}>
          <svg className="tree-branch-caret" viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
            <path d={branch.expanded ? 'M3.5 10.5L8 6L12.5 10.5' : 'M3.5 6L8 10.5L12.5 6'}
              stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Button> : null}
        {onMenu && !dragging && <div className="desktop-row-actions">
          <Button className="desktop-row-action" aria-label={primaryLabel} title={primaryLabel} disabled={disabled}
            onClick={onPrimaryAction}><PrimaryIcon size={15} aria-hidden="true" /></Button>
          <Button className="desktop-row-action note-action-delete" aria-label={t("Usuń")} title={t("Usuń")} disabled={disabled}
            onClick={onDelete}><Trash2 size={15} aria-hidden="true" /></Button>
        </div>}
      </div>
      {!onMenu && <><RowActionButton className={`row-${mode}`} visible={swipe.visible === 'start'} active={side === 'start'}
        disabled={disabled} onAction={onPrimaryAction}>
        <PrimaryIcon size={16} aria-hidden="true" /> {primaryLabel}
      </RowActionButton></>}
      <RowActionButton className="row-delete" visible={swipe.visible === 'end'} active={side === 'end'}
        disabled={disabled} onAction={onDelete}>
        <Trash2 size={16} aria-hidden="true" /> {t("Usuń")}
      </RowActionButton>
    </div>
  );
}

type Swipe = {
  id: number;
  x: number;
  y: number;
  width: number;
  base: number;
  axis: 'horizontal' | 'vertical' | null;
};

function useNoteSwipe(side: RowSide | null, disabled: boolean, reveal: (side: RowSide | null) => void) {
  const swipe = useRef<Swipe | null>(null);
  const ignoreClickUntil = useRef(0);
  const [offset, setOffset] = useState<number | null>(null);

  function begin(event: TouchEvent) {
    const touch = event.touches[0];
    if (disabled || event.touches.length !== 1 || !touch) return;
    const row = event.currentTarget.closest('.row-slide');
    const width = row?.querySelector('.row-action')?.getBoundingClientRect().width ?? 0;
    const base = side === 'start' ? width : side === 'end' ? -width : 0;
    swipe.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY, width, base, axis: null };
  }

  function move(event: TouchEvent) {
    const current = swipe.current;
    if (!current || disabled || event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (touch?.identifier !== current.id || current.axis === 'vertical') return;
    const dx = touch.clientX - current.x;
    const dy = touch.clientY - current.y;
    if (!current.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= axisThreshold) {
      current.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'horizontal' : 'vertical';
    }
    if (current.axis === 'horizontal') setOffset(Math.max(-current.width, Math.min(current.width, current.base + dx)));
  }

  function end(event: TouchEvent) {
    const current = swipe.current;
    swipe.current = null;
    setOffset(null);
    if (!current || current.axis !== 'horizontal' || disabled) return;
    const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === current.id);
    if (!touch) return;
    ignoreClickUntil.current = performance.now() + clickCooldown;
    const distance = current.base + touch.clientX - current.x;
    reveal(distance >= revealThreshold ? 'start' : distance <= -revealThreshold ? 'end' : null);
  }

  function cancel() {
    swipe.current = null;
    setOffset(null);
  }

  const moving = !disabled && offset !== null;
  const visible = moving ? (offset > 0 ? 'start' : offset < 0 ? 'end' : null) : side;
  return {
    visible,
    moving,
    style: (moving ? { '--row-follow': `${offset}px` } : undefined) as CSSProperties | undefined,
    begin, move, end, cancel,
    open(onOpen: () => void) {
      if (disabled || performance.now() < ignoreClickUntil.current) return;
      if (side) reveal(null);
      else onOpen();
    },
  };
}

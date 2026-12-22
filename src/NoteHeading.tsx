import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { useLayoutEffect, useRef } from 'react';
import { t } from './language';
import { NoteIcon, prepareEmojis } from './NoteIcon';
import { Button } from './ui';

// Transfer input from the lightweight heading if the editor bundle is still loading.
export type TitleRequest = { id: string; value: string; next?: boolean; caret?: number; consumed?: boolean };
export function NoteHeading({ icon, title, change, next, openIcon, request }: {
  icon: string | null; title: string; change?: (value: string) => void; next?: () => void;
  openIcon?: () => void; request?: TitleRequest;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = field.current!;
    if (!request || request.next) return;
    let live = true;
    queueMicrotask(() => {
      if (!live || !input.isConnected || input.closest('[inert]') || document.querySelector('dialog[open]')) return;
      input.focus({ preventScroll: true });
      const caret = request.caret ?? input.value.length;
      input.setSelectionRange(caret, caret);
      if (Capacitor.getPlatform() === 'android' && document.activeElement === input)
        void Keyboard.show().catch(() => {});
    });
    return () => { live = false; };
  }, []);
  useLayoutEffect(() => {
    if (CSS.supports('field-sizing: content')) return;
    const input = field.current!;
    let width = 0;
    const size = () => {
      width = input.clientWidth;
      input.style.height = 'auto';
      input.style.height = input.scrollHeight + 'px';
    };
    size();
    const observer = new ResizeObserver(() => { if (input.clientWidth !== width) size(); });
    observer.observe(input.parentElement!);
    input.addEventListener('input', size);
    return () => { observer.disconnect(); input.removeEventListener('input', size); };
  }, [title]);
  useLayoutEffect(() => {
    const input = field.current!;
    const ime = (event: InputEvent) => {
      if (event.isComposing || !['insertLineBreak', 'insertParagraph'].includes(event.inputType)) return;
      event.preventDefault();
      advance();
    };
    input.addEventListener('beforeinput', ime);
    return () => input.removeEventListener('beforeinput', ime);
  });
  function advance() {
    if (next) next();
    else if (request) request.next = true;
  }
  return <div className="note-heading">
    <Button className="page-icon-button" aria-label={t("Zmień ikonę notatki")} aria-haspopup="dialog"
      disabled={!openIcon} onPointerDown={() => {
        if (!icon?.startsWith('icon:')) void prepareEmojis().catch(console.error);
      }} onClick={openIcon}><NoteIcon value={icon} size={29} /></Button>
    <textarea ref={field} rows={1} className="note-title" autoCorrect="off" aria-label={t("Tytuł notatki")} placeholder={t("Bez tytułu")}
      enterKeyHint={next || request ? 'next' : 'done'} readOnly={!change && !request}
      value={change || !request ? title : undefined} defaultValue={!change && request ? request.value : undefined}
      onChange={({ currentTarget: input }) => {
        const value = input.value.replace(/[\r\n]+/g, ' ');
        if (input.value !== value) input.value = value;
        if (request) { request.value = value; request.caret = input.selectionStart; }
        change?.(value);
      }}
      onKeyDown={event => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        advance();
      }} />
  </div>;
}

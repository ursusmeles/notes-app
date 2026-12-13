import type { EditorView } from '@milkdown/kit/prose/view';
import { TextSelection } from '@milkdown/kit/prose/state';
import { closeHistory } from '@milkdown/kit/prose/history';
import { CalendarClock } from 'lucide-react';
import { useLayoutEffect, useState, type CSSProperties } from 'react';
import { todayDateKey } from './DatabaseCalendar';
import { DatabaseDialog } from './DatabaseCells';
import { dateTrigger, mentionAt, type Mention } from './dateMentions';
import { locale,t } from './language';
import { Button } from './ui';

function DateDialog({mention,save,close}:{mention:Mention;save:(value:string)=>void;close:()=>void}) {
  const [day,setDay]=useState(mention.day);
  const [time,setTime]=useState(mention.time);
  return <DatabaseDialog label={t("Data i godzina")} className="mention-dialog" onClose={close}>
    <form className="db-form" onSubmit={event=>{
      event.preventDefault();
      const date=locale()==='pl-PL'?day.split('-').reverse().join('.'):day;
      save('@'+date+(time?' '+time:''));
    }}>
      <label>{t("Data")}<input type="date" lang={locale()} value={day} min="1000-01-01" max="9999-12-31" required autoFocus
        onChange={event=>setDay(event.currentTarget.value)}/></label>
      <label>{t("Godzina")}<input type="time" value={time} onChange={event=>setTime(event.currentTarget.value)}/></label>
      <footer className="db-dialog-actions">
        {mention.to>mention.from+1 && <Button className="db-action db-danger" onClick={()=>save('')}>{t("Usuń")}</Button>}
        <Button type="submit" className="db-action db-primary">{t("Zapisz")}</Button>
      </footer>
    </form>
  </DatabaseDialog>;
}

export function DateMentionControl({view,trigger}:{view:EditorView;trigger?:number}) {
  const [edit,setEdit]=useState<Mention>();
  const [style,position]=useState<CSSProperties>();
  useLayoutEffect(()=>{
    function click(event:MouseEvent) {
      const element=event.target instanceof Element && event.target.closest('.date-mention');
      if (!element || element.closest('a') || !view.editable || !view.state.selection.empty) return;
      const mention=mentionAt(view,element);
      if (mention) { event.preventDefault(); setEdit(mention); }
    }
    view.dom.addEventListener('click',click);
    return ()=>view.dom.removeEventListener('click',click);
  },[view]);
  const choose=()=>{
    const from=dateTrigger(view.state);
    if (from===undefined || !view.editable) return;
    position(undefined);
    setEdit({from,to:from+1,day:todayDateKey(),time:''});
  };
  useLayoutEffect(()=>{
    if (trigger===undefined || !view.hasFocus() || !view.editable) {position(undefined);return;}
    let dismissed=false;
    function dismiss() { dismissed=true; position(undefined); }
    function anchor() {
      if (dismissed || view.isDestroyed || trigger===undefined || dateTrigger(view.state)!==trigger) return;
      const caret=view.coordsAtPos(trigger);
      const bottom=(window.visualViewport?.height ?? innerHeight)-56;
      position({left:Math.max(8,Math.min(innerWidth-200,caret.left)),top:caret.bottom+56>bottom?caret.top-52:caret.bottom+6});
    }
    function key(event:KeyboardEvent) {
      if (dismissed || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !view.hasFocus()) return;
      if (event.key!=='Enter' && event.key!=='Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      if (event.key==='Enter') choose();
    }
    anchor();
    view.dom.addEventListener('keydown',key,true);
    view.dom.addEventListener('blur',dismiss);
    window.addEventListener('scroll',anchor);
    window.visualViewport?.addEventListener('resize',anchor);
    return ()=>{
      view.dom.removeEventListener('keydown',key,true);
      view.dom.removeEventListener('blur',dismiss);
      window.removeEventListener('scroll',anchor);
      window.visualViewport?.removeEventListener('resize',anchor);
    };
  },[trigger,view]);
  function close() {
    setEdit(undefined);
    requestAnimationFrame(()=>{ if (!view.isDestroyed && view.editable) view.focus(); });
  }
  if (edit) return <DateDialog mention={edit} close={close} save={value=>{
    const {from,to}=edit;
    if (view.editable && !view.isDestroyed && view.state.doc.textBetween(from,to).startsWith('@')) {
      const tr=closeHistory(view.state.tr).insertText(value,from,to);
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc,from+value.length)).scrollIntoView());
    }
    close();
  }}/>;
  return style && <Button className="date-suggestion" style={style} onMouseDown={event=>event.preventDefault()} onClick={choose}>
    <CalendarClock size={16}/>{t("Data i godzina")}
  </Button>;
}

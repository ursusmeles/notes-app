import type { EditorView } from '@milkdown/kit/prose/view';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { closeHistory } from '@milkdown/kit/prose/history';
import { useEffect, useState } from 'react';
import { Clipboard } from '@capacitor/clipboard';
import { ArrowUpRight, Copy, Link2Off, Pencil } from 'lucide-react';
import { DatabaseDialog } from './DatabaseCells';
import { Button } from './ui';
import { noteTitle, type Note } from './noteModel';
import type { Entry } from './searchCache';
import { t } from './language';
import type { PageLinkRequest } from './pageLinks';

type Target = {from:number;node:ProseNode;label:string;href:string};
export function ReferencePreview({view,notes,entries,follow,edit,report}:{
  view:EditorView; notes:Note[];entries:Map<string,Entry>;follow:(id:string,anchor:string)=>void;
  edit:(request:PageLinkRequest)=>void;report:(message:string)=>void;
}) {
  const [target,set] = useState<Target>();
  useEffect(() => {
    let timer:number|undefined, blockClickUntil=0;
    let x=0,y=0;
    function anchor(event:Event) {
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('.note-page-link');
      return link && view.dom.contains(link) ? link : undefined;
    }
    function preview(link:HTMLAnchorElement) {
      if (!link.parentElement || view.isDestroyed) return;
      const from = view.posAtDOM(link.parentElement,Array.prototype.indexOf.call(link.parentElement.childNodes,link));
      const node = from>=0 && view.state.doc.nodeAt(from);
      if (!node || node.type.name!=='note_page_link') return;
      blockClickUntil=performance.now()+700;
      set({from,node,label:link.querySelector('.note-page-link-label')?.textContent ?? node.textContent,href:link.href});
    }
    function stop() { clearTimeout(timer); }
    function begin(event:PointerEvent) {
      stop();
      const link = anchor(event);
      if (!link || event.pointerType==='mouse' || !event.isPrimary) return;
      x=event.clientX; y=event.clientY;
      timer=window.setTimeout(()=>preview(link),410);
    }
    function move(event:PointerEvent) {
      if (Math.hypot(event.clientX-x,event.clientY-y)>9) stop();
    }
    function context(event:MouseEvent) {
      const link = anchor(event);
      if (!link) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      stop();
      preview(link);
    }
    function guard(event:MouseEvent) {
      if (performance.now()<blockClickUntil && anchor(event)) {event.preventDefault();event.stopImmediatePropagation();}
    }
    const controller = new AbortController();
    const opts = {capture:true,signal:controller.signal};
    view.dom.addEventListener('pointerdown',begin,opts);
    view.dom.addEventListener('pointermove',move,opts);
    window.addEventListener('pointerup',stop,opts);
    window.addEventListener('pointercancel',stop,opts);
    window.addEventListener('contextmenu',context,opts);
    window.addEventListener('click',guard,opts);
    return () => {stop();controller.abort();};
  },[view]);
  if (!target) return null;
  const {node,from,href,label} = target;
  const to = from+node.nodeSize;
  const {id,anchor} = node.attrs;
  const destination = notes.find(n=>n.id===id);
  const close = () => set(undefined);
  const valid = () => !view.isDestroyed && view.editable && from < view.state.doc.content.size && view.state.doc.nodeAt(from)===node;
  return <DatabaseDialog label={destination ? noteTitle(destination) : t("Brak notatki")} onClose={close} className="reference-preview">
    {destination && <p>{entries.get(id)?.display}</p>}
    <div>
      {destination && <Button onClick={()=>{close();follow(id,anchor);}}><ArrowUpRight size={16}/>{t("Otwórz")}</Button>}
      <Button onClick={()=>{
        close();
        void Clipboard.write({string:href}).then(()=>report(t("Skopiowano link.")),()=>report(t("Nie udało się skopiować linku.")));
      }}><Copy size={16}/>{t("Kopiuj link")}</Button>
      {view.editable && <>
        <Button onClick={()=>{
          close();
          if (valid()) edit({from,to,doc:view.state.doc,label:''});
        }}><Pencil size={16}/>{t("Zmień cel")}</Button>
        <Button onClick={()=>{
          close();
          if (valid()) view.dispatch(closeHistory(view.state.tr.insertText(label,from,to)));
        }}><Link2Off size={16}/>{t("Usuń link")}</Button>
      </>}
    </div>
  </DatabaseDialog>;
}

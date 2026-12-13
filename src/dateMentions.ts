import type { Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type EditorState } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { t } from './language';

const key = new PluginKey<DecorationSet>('date-mentions');
const pattern = /(?<![\p{L}\d_@])@(?:([0-9]{4})-(\d\d)-(\d\d)|(\d{1,2})\.(\d{1,2})\.(\d{4}))(?:[T \u00a0](\d{1,2}):(\d\d))?(?![\p{L}\d_]|[ \u00a0]\d{1,2}:)/gu;
const pad = (n:number) => String(n).padStart(2,'0');
export type Mention = {from:number;to:number;day:string;time:string};

export function dateTrigger(state:EditorState) {
  const {empty,$from} = state.selection;
  if (!empty || !$from.parent.isTextblock || !$from.parentOffset) return;
  const before = $from.parent.textBetween(Math.max(0,$from.parentOffset-2),$from.parentOffset,'','\uFFFC');
  if (/(?:^|[\s([{„])@$/.test(before)) return $from.pos-1;
}

// Midnight is a calendar operation. The previous day can be 23 or 25 hours long.
function inBlock(node:Node, pos:number, now:number) {
  const found:Decoration[] = [];
  if (!node.textContent.includes('@')) return found;
  for (const match of node.textBetween(0,node.content.size,'','\uFFFC').matchAll(pattern)) {
    const year = Number(match[1] ?? match[6]);
    const month = Number(match[2] ?? match[5])-1;
    const day = Number(match[3] ?? match[4]);
    const hour = Number(match[7] ?? 0);
    const minute = Number(match[8] ?? 0);
    const local = new Date(year,month,day,hour,minute);
    if (local.getFullYear()!==year || local.getMonth()!==month || local.getDate()!==day ||
        local.getHours()!==hour || local.getMinutes()!==minute) continue;
    const start = new Date(year,month,day-1).getTime();
    const end = match[7] ? local.getTime() : new Date(year,month,day+1).getTime();
    const status = now < start ? 'future' : now < end ? 'soon' : 'past';
    const next = now < start ? start : now < end ? end : Infinity;
    const from = pos + 1 + match.index!;
    const to = from + match[0].length;
    const data:Mention = { from,to,day:year+'-'+pad(month+1)+'-'+pad(day), time:match[7] ? pad(hour)+':'+pad(minute) : '' };
    found.push(Decoration.inline(from,to,{
      class:'date-mention', 'data-due':status,
      title:status==='past' ? t("Po terminie") : status==='soon' ? t("Bliski termin") : t("Data i godzina"),
    },{data,next}));
  }
  return found;
}

function refresh(doc:Node, old=DecorationSet.empty, from=0, to=doc.content.size) {
  const now=Date.now();
  const added:Decoration[]=[];
  let marks=old;
  doc.nodesBetween(from,to,(node,pos)=>{
    if (node.type.name==='child_note_layout') return false;
    if (!node.isTextblock) return;
    if (marks!==DecorationSet.empty) marks = marks.remove(marks.find(pos+1,pos+node.nodeSize-1));
    added.push(...inBlock(node,pos,now));
    return false;
  });
  return marks.add(doc,added);
}

export function mentionAt(view:EditorView, element:Element) {
  const pos=view.posAtDOM(element,0);
  const mark=key.getState(view.state)?.find(pos,pos).find(m=>m.from<=pos && m.to>pos);
  return mark ? {...mark.spec.data,from:mark.from,to:mark.to} as Mention : undefined;
}

// Store ordinary editable text. Only the changed blocks need to be parsed while typing.
export const dateMentions = $prose(()=>new Plugin<DecorationSet>({
  key,
  state:{
    init:(_,state)=>refresh(state.doc),
    apply(tr,old,state) {
      if (tr.getMeta(key)) return refresh(tr.doc);
      if (!tr.docChanged) return old;
      const start = state.doc.content.findDiffStart(tr.doc.content);
      if (start===null) return old;
      const end = state.doc.content.findDiffEnd(tr.doc.content)?.b ?? start;
      return refresh(tr.doc,old.map(tr.mapping,tr.doc),start,Math.max(start,end));
    },
  },
  props:{decorations:state=>key.getState(state)},
  view(view) {
    let timer:number|undefined;
    let last:DecorationSet|undefined;
    function tick() {
      if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key,true).setMeta('addToHistory',false));
    }
    function schedule() {
      const current=key.getState(view.state);
      if (last===current) return;
      last=current;
      clearTimeout(timer);
      const next=current?.find().reduce((min,d)=>Math.min(min,d.spec.next),Infinity);
      if (next && Number.isFinite(next)) timer=window.setTimeout(tick,Math.min(2_000_000_000,Math.max(1,next-Date.now())));
    }
    function resume() { if (last!==DecorationSet.empty && !document.hidden) tick(); }
    schedule();
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('focus',resume);
    return {update:schedule,destroy() {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('focus',resume);
    }};
  },
}));

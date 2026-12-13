import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $ctx, $nodeSchema, $view } from '@milkdown/kit/utils';
import { validView } from '../shared/notebookArchive.mjs';
import type { View } from './databaseModel';

type Block = { source:string; layout:string };
export type MountedDatabase = Block & {
  element:HTMLElement; key:number; change:(view:View | null)=>void;
};
type Mount = (item:MountedDatabase,remove?:boolean)=>void;
export const linkedViewCtx = $ctx<Mount,'linkedViewMount'>(()=>{},'linkedViewMount');

export function decodeLayout(layout: string) {
  try {
    const view = JSON.parse(decodeURIComponent(layout));
    return validView(view) ? view : undefined;
  } catch { return undefined; }
}

const block = $nodeSchema('linked_database',()=>({
  group:'block', atom:true, isolating:true, draggable:true,
  attrs:{ source:{default:''}, layout:{default:''} },
  parseDOM:[{tag:'div[data-linked-database]',getAttrs:el=>({source:el.dataset.linkedDatabase,layout:el.dataset.layout})}],
  toDOM:node=>['div',{'data-linked-database':node.attrs.source,'data-layout':node.attrs.layout}],
  parseMarkdown:{
    match:node=>node.type==='leafDirective' && node.name==='notesDatabase',
    runner:(state,node,type)=>{
      const attrs = node.attributes as Partial<Block> | undefined;
      state.addNode(type,{source:String(attrs?.source ?? ''),layout:String(attrs?.layout ?? '')});
    },
  },
  toMarkdown:{
    match:node=>node.type.name==='linked_database',
    runner:(state,node)=>state.addNode('leafDirective',undefined,undefined,{
      name:'notesDatabase', attributes:{source:node.attrs.source,layout:node.attrs.layout},
    }),
  },
}));

let sequence = 0;
const renderer = $view(block.node,ctx=>(node,editor,getPos)=>{
  const mount = ctx.get(linkedViewCtx.key);
  const element = document.createElement('div');
  element.className = 'linked-database';
  element.contentEditable = 'false';
  const key = ++sequence;
  function change(layout:View|null) {
    if (editor.isDestroyed || !editor.editable) return;
    const pos = getPos();
    if (pos===undefined || editor.state.doc.nodeAt(pos)!==node) throw new Error('View is no longer available');
    const tr = editor.state.tr;
    editor.dispatch(layout ? tr.setNodeAttribute(pos,'layout',encodeURIComponent(JSON.stringify(layout)))
      : tr.delete(pos,pos+node.nodeSize));
  }
  const item = ():MountedDatabase=>({key,change,element,source:node.attrs.source,layout:node.attrs.layout});
  mount(item());
  return {
    dom:element,
    update(next:ProseNode) {
      if (next.type!==node.type) return false;
      node = next;
      mount(item());
      return true;
    },
    stopEvent:()=>true, ignoreMutation:()=>true,
    destroy:()=>mount(item(),true),
  };
});

export const linkedViewPlugins = [linkedViewCtx,block,renderer].flat();

export function insertLinkedDatabase(editor:EditorView,source:string,view:View,name:string) {
  const {schema,tr} = editor.state;
  if (!editor.editable || !schema.nodes.linked_database) return;
  const layout = encodeURIComponent(JSON.stringify({...view,id:crypto.randomUUID(),name}));
  const node = schema.nodes.linked_database.create({source,layout});
  tr.replaceSelectionWith(node,false);
  if (tr.doc.lastChild===node) tr.insert(tr.doc.content.size,schema.nodes.paragraph!.create());
  editor.dispatch(tr.scrollIntoView());
}

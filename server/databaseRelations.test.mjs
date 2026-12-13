import assert from 'node:assert/strict';
import test from 'node:test';
import { databaseProperties, indexRelations, readCell, rowWithFormulas, viewColumns, viewRows } from '../shared/databaseRows.mjs';
import { makeNotebookArchive, readNotebookArchive, validView } from '../shared/notebookArchive.mjs';
import { makeSharedView, projectSharedView, usesPrivateFilter } from '../shared/shareView.mjs';

const view = { id: 'list', type: 'table', name: 'Tabela', columns: [], filters: [], sorts: [], filterJoin: 'all' };
const field = (id, type, extra = {}) => ({ id, name: id, type, ...extra });
const source = { enabled: true, views: [view], properties: [
  field('cost', 'number'), field('done', 'checkbox'),
  field('half', 'number', { formula: { operator: '/', left: { field: 'cost' }, right: 2 } }),
] };
const relation = field('items', 'relation', { databaseId:'products' });
const measure = (aggregate, targetId) => field(aggregate, 'rollup', { relationId:relation.id, aggregate, targetId });
const progress = field('progress', 'progress', { display:'ring' });
const fields = [relation, measure('count'), measure('sum','cost'), measure('average','half'), measure('min','cost'),
  measure('max','cost'), measure('checked','done'), measure('percent','done'), progress];
const config = { enabled:true, properties:fields, views:[view] };
const note = (id, parentId, data) => ({ id, title:id, parentId, databaseData:JSON.stringify(data), markdown:'',
  font:'sans', icon:null, archivedAt:null, updatedAt:1, position:1 });
const products = note('products',null,{ config:source });
const a = note('a','products',{ values:{ cost:4, done:true } });
const b = note('b','products',{ values:{ cost:6, done:false } });
const unrelated = note('other',null,{ values:{ cost:100 } });
const main = note('main','orders',{ values:{ items:['a','b','a','other','missing'], progress:72 } });

test('relations resolve current entry IDs only and do not write calculated or filtered values back', () => {
  const sources = indexRelations([products, a, b, unrelated]);
  assert.deepEqual(rowWithFormulas(main, fields, sources).values, {
    items:['a','b'], count:2, sum:10, average:2.5, min:4, max:6, checked:1, percent:50, progress:72,
  });
  const archived = indexRelations([products, a, { ...b, archivedAt:2 }]);
  assert.equal(rowWithFormulas(main, fields, archived).values.sum,4);
  assert.equal(rowWithFormulas(main, fields, sources).values.sum,10);
  assert.deepEqual(rowWithFormulas(main, fields, new Map()).values.items,[]);
  assert.equal(rowWithFormulas(main, fields, new Map()).values.count,null);
  assert.equal(rowWithFormulas(main, fields.slice(1), sources).values.sum,null);
  assert.equal(rowWithFormulas(main, fields, indexRelations([products])).values.count,0);
  assert.equal(rowWithFormulas(main, fields, indexRelations([products])).values.average,null);
  assert.deepEqual(JSON.parse(main.databaseData).values.items,['a','b','a','other','missing']);
});

test('relation filters use IDs and sorts use titles, rollups and progress sort numerically', () => {
  const sources = indexRelations([products,{ ...a, title:'Zulu' },{ ...b, title:'Alfa' }]);
  const first = note('1','orders',{ values:{ items:['a'], progress:9 } });
  const second = note('2','orders',{ values:{ items:['b'], progress:40 } });
  const ids = (filters, property = 'items') => viewRows([first,second],fields,
    { ...view, sorts:[{property,direction:'asc'}],filters },sources).map(row => row.note.id);
  assert.deepEqual(ids([]),['2','1']);
  assert.deepEqual(ids([{property:'items',op:'contains',value:'a'}]),['1']);
  assert.deepEqual(ids([{property:'items',op:'excludes',value:'a'}]),['2']);
  assert.deepEqual(ids([], 'sum'),['1','2']);
  assert.deepEqual(ids([{property:'sum',op:'gt',value:5}]),['2']);
  assert.deepEqual(ids([], 'progress'),['1','2']);
  assert.deepEqual(ids([{property:'progress',op:'lte',value:9}]),['1']);
  assert.equal(readCell({values:{progress:101}},progress),null);
});

test('archives validate new properties and linked layouts and preserve IDs', () => {
  const views = ['gallery','timeline','board','table','list'].map(type => ({ ...view, type, id:type,
    groupBy:'items', subGroupBy:'progress', dateId:'start', endDateId:'end' }));
  const db = note('orders', null, {config:{ ...config, views }});
  const archive = makeNotebookArchive('Notes',[db,products,main,a,b]);
  assert.deepEqual(readNotebookArchive(archive).notes[0],db);
  for (const cardView of views.slice(0,2)) {
    assert.deepEqual(viewColumns(cardView,databaseProperties(config)).filter(column => !column.hidden).map(column => column.id),
      ['icon','title']);
  }
  assert.equal(validView({...view, type:'unknown'}),false);
  assert.equal(validView({...view, subGroupBy:{}}),false);
  for (const invalid of [{...relation,databaseId:null},{...measure('count'),aggregate:'invalid'},{...progress,display:'unknown'}]) {
    const bad = note('orders',null,{config:{...config,properties:[invalid]}});
    assert.throws(() => makeNotebookArchive('Notes',[bad]),/Invalid note/);
  }
});

test('public database projections omit private relations, IDs and rollups, including stale shares', () => {
  const policy = makeSharedView(config,view);
  assert.deepEqual(policy.fields.map(field => field.id), ['icon','title','progress']);
  const data = projectSharedView(config, policy, [main]);
  assert.deepEqual(data.rows, [[null,'main',72]]);
  assert.equal(data.fields.at(-1).property.display,'ring');
  assert.equal(usesPrivateFilter({...view,filters:[{property:'items'}]},fields),true);
  assert.equal(usesPrivateFilter({...view,filters:[{property:'sum'}]},fields),true);
  assert.equal(usesPrivateFilter({...view,filters:[{property:'progress'}]},fields),false);
  const board = { ...view, type:'board', groupBy:'items', columns:[{id:'secret',width:112,hidden:true}] };
  const existing = { ...config, properties:[...fields,field('secret','status')] };
  assert.deepEqual(makeSharedView(existing, board).fields.map(field => field.id), ['icon','title','progress']);
  const stale = {...policy,filters:[{property:'sum',op:'empty',value:null}]};
  assert.equal(projectSharedView(config, stale, [main]),undefined);
});

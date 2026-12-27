import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeNotes, mergeText } from '../shared/mergeNotes.mjs';

const start = Object.freeze({ id:'n', title:'Plan', markdown:'First\nLast', icon:null, font:'sans',
  parentId:null, position:0, updatedAt:1, archivedAt:null });
const data = (contents, updatedAt = 1) => ({...start, databaseData:JSON.stringify(contents), updatedAt});
const mergeData = (base, a, b) => JSON.parse(mergeNotes(data(base),data(a, 2),data(b, 3)).databaseData);

test('merge different paragraphs and words while preserving Markdown and whitespace', () => {
  const cases = [
    ['one\ntwo\nthree', 'first\ntwo\nthree', 'one\ntwo\nlast', 'first\ntwo\nlast'],
    ['one\ntwo\nthree', 'one\nthree', 'one\ntwo\nthree\nfour', 'one\nthree\nfour'],
    ['one\ntwo\n', 'one\nextra\ntwo\n', 'one\nTWO\n', 'one\nextra\nTWO\n'],
    ['one two three', 'one 🌛 two three', 'one two Łódź three', 'one 🌛 two Łódź three'],
    ['a\tb  c\r\n', '**a**\tb  c\r\n', 'a\tb  *c*\r\n', '**a**\tb  *c*\r\n'],
    ['- [ ] apple\n- [ ] pear','- [x] apple\n- [ ] pear','- [ ] apples\n- [x] pear','- [x] apples\n- [x] pear'],
    ['a\nb\nc\nd','a\nL\nC\nd','a\nb\nC\nD','a\nL\nC\nD'],
    ['a b c d e','A b c D e','a B c d E','A B c D E'],
    ['one','one','',''],
  ];
  for (const [base, a, b, expected] of cases) {
    assert.equal(mergeText(base, a, b), expected);
    assert.equal(mergeText(base, b, a), expected);
  }
});

test('reject direct conflicts, deletion of edited text and divergent inserts at the same offset', () => {
  for (const [base, a, b] of [
    ['a\nb\nc','a\nc','a\nB\nc'], ['one', '', 'one two'], ['one', '', 'two one'],
    ['yes', 'no', 'maybe'], ['tea with milk', 'tea with mint', 'tea with honey'],
    ['line','line\nA','line\nB'], ['a b','a x b','a y b'], ['','left','right'],
  ]) {
    assert.equal(mergeText(base, a, b), null);
    assert.equal(mergeText(base, b, a), null);
  }
  assert.equal(mergeText('Plan','Plan\nA','Plan\nA'), 'Plan\nA');
});

test('bounded work permits distant edits on long documents and stops expensive rewrites', () => {
  const doc = Array.from({length:12000}, (_,i)=>String(i)).join('\n');
  assert.equal(mergeText(doc,'x'+doc,doc+'y'), 'x'+doc+'y');
  assert.equal(mergeText(doc,doc.replaceAll(/\d/g,'x'),doc+'y'),null);
  const large = 'A\n'.repeat(32768);
  assert.equal(mergeText(large,large+'x',large+'y'),null);
  assert.equal(mergeText(large,large,large+'y'),large+'y');
});

test('combine a move and Markdown edit, replay safely, preserve canonical field order', () => {
  const a = {...start, parentId:'folder', position:3, coverData:'cover',updatedAt:2};
  const b = {...start, markdown:'First\nSecond',icon:'🐦',databaseData:'{"values":{"done":true}}',updatedAt:3};
  const merged = mergeNotes(start,a,b);
  assert.deepEqual(merged,{...a, markdown:b.markdown, icon:b.icon, databaseData:b.databaseData, updatedAt:4});
  assert.deepEqual(Object.keys(merged),[...Object.keys(start),'databaseData','coverData']);
  assert.deepEqual(mergeNotes(start,a,merged),merged);
  assert.deepEqual(mergeNotes(start,{...b,updatedAt:999},b),b);
  assert.deepEqual(mergeNotes(start,a,start),a);
  assert.deepEqual(mergeNotes(a,start,{...a,title:'New'}),{...start,title:'New',updatedAt:3});
});

test('missing bodies and contradictory tree moves or cover edits require recovery', () => {
  assert.equal(mergeNotes(start,start,{...start,partial:true}),null);
  assert.equal(mergeNotes(start,start,{...start,id:'different'}),null);
  assert.equal(mergeNotes(start,start,null),null);
  assert.equal(mergeNotes(start,{...start,parentId:'p'},{...start,parentId:'q'}),null);
  assert.equal(mergeNotes(start,{...start,coverData:'A'},{...start,coverData:'B'}),null);
});

test('merge independent cell edits and removals, including new rows', () => {
  const original = {values:{done:false, price:30, state:'open'}};
  const a = {values:{done:true, state:'open'}};
  const b = {values:{...original.values, state:'review'}};
  assert.deepEqual(mergeData(original,a,b),{values:{done:true,state:'review'}});
  const combined = mergeNotes(start,data({values:{done:true}}),data({values:{other:true}}));
  assert.deepEqual(JSON.parse(combined.databaseData),{values:{done:true,other:true}});
  assert.equal(mergeNotes(data(original),data(a),data({values:{...original.values,price:31}})),null);
  assert.equal(mergeNotes(start,data({values:{done:true}}),data({values:{done:false}})),null);
  assert.equal(mergeNotes(start,data(a),{...start,databaseData:'{bad'}),null);
  assert.equal(mergeNotes(start,data(a),data({values:{state:{malformed:true}}})),null);
});

test('schema and view edits follow their own IDs through reorders', () => {
  const column = id => ({id, width:100,hidden:false});
  const property = id => ({id,name:id,type:'text'});
  const config = { enabled:true, properties:[property('a'),property('b')], views:[{
    id:'v', name:'Table', type:'table', sorts:[], filters:[], filterJoin:'all', columns:[column('a'),column('b')],
  }] };
  const base = {config}, a = structuredClone(base), b = structuredClone(base);
  a.config.properties[1].name = 'B';
  a.config.views[0].columns.reverse();
  b.config.views[0].columns[0].hidden = true;
  b.config.properties.push(property('c'));
  const out = mergeData(base,a,b);
  assert.deepEqual(out.config.properties.map(p=>p.name),['a','B','c']);
  assert.deepEqual(out.config.views[0].columns,[column('b'),{...column('a'),hidden:true}]);
  a.config.properties.push(property('d'));
  assert.deepEqual(mergeData(base,a,b).config.properties.map(p=>p.id),['a','b','c','d']);
  b.config.properties.splice(1,1);
  assert.equal(mergeNotes(data(base),data(a),data(b)),null);
});

test('unusual JSON keys stay data and do not mutate object prototypes', () => {
  const values = JSON.parse('{"__proto__":"keep","constructor":"value"}');
  const merged = mergeData({},{values},{values:{item:true}});
  assert.deepEqual(merged.values,{...values,item:true});
  assert.equal({}.item, undefined);
});

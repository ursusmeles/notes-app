const assert = require('node:assert/strict');

async function deleteCurrent(p) {
  await p.getByRole('button',{name:'Opcje notatki',exact:true}).click();
  await p.locator('.note-actions-menu .note-action-delete').click();
  await p.locator('.delete-dialog .danger-button').click();
  await p.locator('.delete-dialog').waitFor({state:'hidden'});
}

module.exports = async function cardActions({ browser, pageFor, db, note, read, shot }) {
  const notes = db(6);
  const image = 'data:image/webp;base64,'+require('node:fs').readFileSync('src/assets/covers/ridge.webp').toString('base64');
  notes[1].coverData = JSON.stringify({kind:'upload',image,x:50,y:35});
  // A different first note makes a fallback to the first page observable.
  notes.push({...note(99,'Pozostałe'),position:-1});
  const { config } = JSON.parse(notes[0].databaseData);
  const board = config.views.find(v=>v.type==='board');
  config.properties.push({id:'review',name:'Korekta',type:'checkbox'}, {id:'hidden',name:'Ukryte',type:'checkbox'});
  board.columns = ['title','done','review','hidden'].map(id=>({id,width:128,hidden:id==='hidden'}));
  config.views = [board, {...board,id:'gallery',type:'gallery',name:'Galeria',groupBy:undefined}];
  notes[0].databaseData = JSON.stringify({config});

  const p = await pageFor(browser,notes,true);
  await p.locator('.tree-row[data-note-id="0"] .note-row').tap();
  const card = p.locator('[data-db-entry="1"]');
  const controls = card.locator('.db-checkbox-cell');
  await controls.first().waitFor();
  assert.equal(await controls.count(),2);
  await controls.first().getByText('Zrobione').tap();
  await controls.first().locator('input:checked:enabled').waitFor();
  assert.equal(await card.getAttribute('data-complete'),null);
  await controls.last().locator('input').tap();
  await p.locator('.db-card[data-db-entry="1"][data-complete]').waitFor();
  await shot(p,'board-checks');
  await p.locator('.mobile-view select').selectOption('gallery');
  await p.locator('.db-gallery-card[data-db-entry="1"][data-complete]').waitFor();
  const photo = await card.locator('img').elementHandle();
  await controls.last().getByText('Korekta').tap();
  await controls.last().locator('input:not(:checked):enabled').waitFor();
  assert.ok(await photo.evaluate(el => el.isConnected), 'a checkbox edit keeps the image mounted');
  assert.equal(await card.getAttribute('data-complete'),null);
  const entry = (await read(p)).find(n=>n.id==='1');
  const {values} = JSON.parse(entry.databaseData);
  assert.equal(values.done,true);
  assert.equal(values.review,false);
  await shot(p,'gallery-checks');
  await card.locator('.db-gallery-title').tap();
  await p.locator('.ProseMirror').waitFor();
  await deleteCurrent(p);
  await p.locator('.database-view[data-view="gallery"]').waitFor();
  assert.equal(await card.count(),0);
  assert.equal((await read(p)).some(n=>n.id==='1'),false);
  await p.context().close();

  const desktop = await pageFor(browser,notes,false,{active:'child',tabs:[
    {id:'parent',target:'0'}, {id:'child',target:'1'}, {id:'other',target:'99'},
  ]});
  await desktop.locator('.ProseMirror').waitFor();
  await deleteCurrent(desktop);
  await desktop.locator('.database-view').waitFor();
  assert.equal(await desktop.locator('.note-tab[data-active] .note-tab-label').getAttribute('title'),'Pracownia');
  assert.equal(await desktop.locator('.note-tab').count(),2);
  await desktop.context().close();
  console.log('PASS board and gallery checkboxes, hidden fields, parent view and existing tab after deletion');
};

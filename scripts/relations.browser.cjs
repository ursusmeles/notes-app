const assert = require('node:assert/strict');

module.exports = async function relations({ browser, pageFor, note, read, shot }) {
  const view = { id:'base', type:'table', name:'Tabela', columns:[], sorts:[], filters:[], filterJoin:'all' };
  const db = properties => JSON.stringify({config:{enabled:true, properties, views:[view]}});
  const project = {...note(1,'Realizacje'), databaseData:db([])};
  const product = (id,title,price) => ({...note(id,title), parentId:'3', databaseData:JSON.stringify({values:{price}})});
  const materials = {...note(3,'Materiały'), databaseData:db([{id:'price',name:'Cena',type:'number'}])};
  const page = await pageFor(browser, [project, {...note(2,'Album'), parentId:'1'}, materials,
    product(4,'Płótno introligatorskie',45), product(5,'Papier bawełniany',25), product(6,'Klej',9)]);
  const dialog = page.locator('dialog.db-dialog[open]');
  const button = name => page.getByRole('button',{name,exact:true});
  async function property(type,name,configure) {
    await page.locator('.db-table thead').getByRole('button',{name:'Dodaj właściwość'}).click();
    await dialog.getByLabel('Nazwa',{exact:true}).fill(name);
    await dialog.getByRole('combobox',{name:'Typ',exact:true}).selectOption(type);
    await configure();
    await dialog.getByRole('button',{name:'Dodaj właściwość'}).click();
    await dialog.waitFor({state:'hidden'});
  }
  await property('relation','Materiały',async () => {
    await dialog.getByRole('combobox',{name:'Powiązana baza',exact:true}).selectOption('3');
  });
  await button('Edytuj Materiały: Album').click();
  const search = dialog.getByRole('searchbox');
  await search.fill('plotno');
  assert.equal(await dialog.getByRole('checkbox').count(),1);
  await dialog.getByRole('checkbox').check();
  await search.clear();
  await dialog.getByRole('checkbox',{name:'Papier bawełniany'}).check();
  await shot(page,'database-relation-picker');
  await button('Zapisz').click();
  await page.locator('.db-relation-value').waitFor();
  await property('rollup','Koszt',async () => {
    await dialog.getByRole('combobox',{name:'Relacja',exact:true}).selectOption({label:'Materiały'});
    await dialog.getByRole('combobox',{name:'Pole w powiązanej bazie',exact:true}).selectOption('price');
    await dialog.getByRole('combobox',{name:'Obliczenie',exact:true}).selectOption('sum');
  });
  await property('progress','Wykonanie',async () => {
    await dialog.getByRole('combobox',{name:'Wygląd postępu',exact:true}).selectOption('ring');
  });
  const result = page.locator('.db-table tbody .db-formula-value');
  assert.equal(await result.textContent(),'70');
  await button('Edytuj Wykonanie: Album').click();
  await dialog.getByRole('textbox').fill('101');
  await button('Zapisz').click();
  await dialog.getByRole('alert').waitFor();
  await dialog.getByRole('textbox').fill('75');
  await button('Zapisz').click();
  await page.locator('.db-progress[data-display=ring]').waitFor();
  await page.reload();
  await page.locator('.db-progress').waitFor();
  assert.equal(await result.textContent(),'70');
  assert.equal(await page.locator('.db-progress').getAttribute('aria-valuenow'),'75');
  await shot(page,'database-relations');
  const persisted = await read(page);
  const fields = JSON.parse(persisted.find(n=>n.id==='1').databaseData).config.properties;
  const values = JSON.parse(persisted.find(n=>n.id==='2').databaseData).values;
  assert.deepEqual(values[fields[0].id], ['4','5']);
  assert.ok(!(fields[1].id in values),'computed rollup must never become stored state');
  await page.context().close();

  // Removing one visible choice must preserve archived targets for restoration.
  const album = persisted.find(n => n.id === '2');
  values[fields[0].id].push('7');
  album.databaseData = JSON.stringify({ ...JSON.parse(album.databaseData), values });
  persisted.push({ ...product(7,'Archiwalny',500), archivedAt:200 });
  const mobile = await pageFor(browser, persisted, true);
  await mobile.locator('.tree-row[data-note-id="1"] .note-row').first().tap();
  await mobile.getByRole('button',{name:'Edytuj Materiały: Album',exact:true}).tap();
  const options = mobile.locator('dialog.db-dialog[open]');
  assert.equal(await options.getByRole('checkbox',{name:'Archiwalny'}).count(),0);
  await options.getByRole('checkbox',{name:'Papier bawełniany'}).uncheck();
  await options.getByRole('button',{name:'Zapisz'}).tap();
  await mobile.waitForFunction(()=>document.querySelector('.db-table tbody .db-formula-value')?.textContent==='45');
  const changed = (await read(mobile)).find(n => n.id === '2');
  assert.deepEqual(JSON.parse(changed.databaseData).values[fields[0].id], ['4','7']);
  await mobile.context().close();
  console.log('PASS searchable cross-database relation, live rollup, progress validation and mobile reload');
};

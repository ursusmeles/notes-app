const assert = require('node:assert/strict');

// Synthetic, local images keep the gallery test independent of the network.
async function fixtures(browser, db) {
  const page = await browser.newPage();
  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 270;
    const c = canvas.getContext('2d');
    return [['#ef9b6b','#864651'], ['#b2bfb4','#395a60'], ['#edc78d','#ac6243'],
      ['#b5c3d6','#526978'],['#dccaca','#865561'],['#b4cebf','#425053']].map(([light,dark],i)=>{
      const gradient = c.createLinearGradient(0,0,480,210);
      gradient.addColorStop(0,dark);
      gradient.addColorStop(1,light);
      c.fillStyle = gradient;
      c.fillRect(0,0,480,270);
      c.fillStyle = 'rgba(255,255,255,.62)';
      c.beginPath(); c.arc(340-i*34,96,44,0,Math.PI*2); c.fill();
      c.fillStyle = dark;
      c.beginPath(); c.moveTo(0,195);
      c.quadraticCurveTo(120,100+i*26,240,185);
      c.lineTo(480,140); c.lineTo(480,270); c.lineTo(0,270); c.fill();
      return canvas.toDataURL('image/webp');
    });
  });
  await page.close();
  const [parent,...entries] = db(6);
  const { config } = JSON.parse(parent.databaseData);
  const day = offset => new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
  config.properties.push({id:'end',name:'Koniec',type:'date'},
    {id:'tags',type:'tags',name:'Etapy',options:[{id:'idea',label:'Szkic',color:'purple'},
      {id:'studio',label:'Studio',color:'orange'},{id:'print',label:'Druk',color:'blue'}]});
  const gallery = { ...config.views[0],name:'Galeria',id:'gallery',type:'gallery',groupBy:undefined,
    columns: config.properties.map(p=>({id:p.id,width:112,hidden:!['state','day'].includes(p.id)})) };
  const timeline = { ...gallery,name:'Oś czasu',id:'timeline',type:'timeline',dateId:'day',endDateId:'end' };
  const [list,table,board] = config.views;
  list.groupBy = 'state';
  table.groupBy = 'tags';
  board.groupBy = 'tags';
  board.subGroupBy = 'done';
  config.views = [gallery,timeline,board,list,table];
  parent.databaseData = JSON.stringify({config});
  entries.forEach((note,i)=>{
    const tags = i === 0 ? ['idea','studio'] : i===1 ? [] : [['idea'],['studio'],['print']][i%3];
    note.markdown = '~~~md\n![Kod]('+images[0]+')\n~~~\n\n![Zdjęcie]('+images[i]+')';
    if (i===3) note.markdown = '![Zdjęcie]('+images[0]+')';
    if (i===0) note.coverData = JSON.stringify({kind:'upload',image:images[3],x:20,y:80});
    const { values } = JSON.parse(note.databaseData);
    note.databaseData = JSON.stringify({values:{...values, tags, day:day(i===5?150:i), end:day(i===5?151:i+3)}});
  });
  return {notes:[parent,...entries],images,day};
}

module.exports = async function layouts({browser,pageFor,db,shot,read,waitForStorage}) {
  const {notes,images,day} = await fixtures(browser,db);
  for (const phone of [false,true]) {
    const p = await pageFor(browser,notes,phone);
    if (phone) await p.locator('.tree-row .note-row').first().tap();
    const loc = selector=>p.locator(selector);
    const switchTo = async (id,name) => {
      if(phone) await loc('.mobile-view select').selectOption(id);
      else await loc('.db-tabs .db-tab').getByText(name,{exact:true}).click();
      await loc('.database-view[data-view="'+id+'"]').waitFor();
    };
    const screen = async name => {
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),name+' fits');
      await shot(p, 'layouts-'+name+(phone?'-mobile':''));
    };
    await loc('.db-gallery-card img').first().waitFor();
    assert.equal(await loc('.db-gallery-card').count(),6);
    assert.equal(await loc('.db-gallery-card').first().locator('img').getAttribute('src'),images[3]);
    assert.equal(await loc('.db-gallery-card').nth(1).locator('img').getAttribute('src'),images[1]);
    await screen('gallery');

    await switchTo('timeline','Oś czasu');
    const first = loc('.db-timeline-row[data-db-entry="1"]');
    const width = (await loc('.db-timeline-day').first().boundingBox()).width;
    assert.equal((await first.locator('.db-timeline-span').boundingBox()).width,4*width-6);
    await screen('timeline');
    await first.locator('.db-timeline-edit').last().click();
    await loc('.db-dialog [type=date]').fill(day(4));
    await loc('.db-dialog button[type=submit]').click();
    await p.waitForFunction(()=>document.querySelector('.db-timeline-row[data-db-entry="1"] .db-timeline-span')?.style.gridColumnEnd==='span 5');
    await loc('.db-timeline-row[data-db-entry="6"] .db-timeline-jump').click();
    await loc('.db-timeline-row[data-db-entry="6"] .db-timeline-span').waitFor();
    await loc('.db-calendar-today').click();
    await first.locator('.db-timeline-span').waitFor();

    await switchTo('board','Tablica');
    assert.equal(await loc('.db-board-group').count(),2);
    assert.equal(await loc('.db-lane [data-db-entry="1"]').count(),2);
    await loc('.db-board-group > .db-group-header').first().click();
    assert.equal(await loc('.db-lane [data-db-entry="1"]').count(),0);
    await loc('.db-board-group > .db-group-header').first().click();
    await screen('board');
    if (!phone) {
      const row = loc('.db-lane[data-group-id=idea] [data-db-entry="1"]');
      const target = loc('.db-board-group').first().locator('.db-lane[data-group-id=print]');
      const a = await row.locator('.db-drag-handle').boundingBox(), b = await target.boundingBox();
      await p.mouse.move(a.x+8,a.y+8); await p.mouse.down();
      await p.mouse.move(b.x+24,b.y+48,{steps:10}); await p.mouse.up();
      await waitForStorage(p,async()=> {
        const [n]=await (await import('/src/notes.ts')).listNotes('default',['1']);
        return JSON.parse(n.databaseData).values.tags.includes('print');
      });
      const {values}=JSON.parse((await read(p)).find(n=>n.id==='1').databaseData);
      assert.deepEqual(values.tags.sort(),['print','studio']);
    }
    await switchTo('list','Lista');
    assert.equal(await loc('.db-list-group').count(),3);
    await loc('.db-list-group > .db-group-header').first().click();
    assert.equal(await loc('.db-list-title').count(),4);
    await switchTo('table','Tabela');
    assert.equal(await loc('.db-table-group').count(),4);
    assert.equal(await loc('.db-table tbody [data-db-entry]').count(),7);
    await loc('.db-table-group .db-group-header').first().click();
    assert.ok(await loc('.db-table tbody [data-db-entry]').count()<7);
    await screen('table');
    await p.context().close();
  }
  console.log('PASS responsive gallery, cover priority, timeline navigation and editing, grouped list/table, multi-tag board drag and subgroups');
};

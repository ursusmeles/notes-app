const assert = require('node:assert/strict');

async function drag(page, phone, x, y, end) {
  if (!phone) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(end, y, { steps: 6 });
    await page.mouse.up();
    return;
  }
  const session = await page.context().newCDPSession(page);
  const touch = (type, x) => session.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }] });
  await touch('touchStart', x);
  for (let i=1; i<=6; i++) await touch('touchMove', x + (end-x)*i/6);
  await touch('touchEnd');
  await session.detach();
}

async function scrollBar(p, phone, selector) {
  const pane = p.locator(selector).first();
  const bar = p.locator(selector + ' + .db-scrollbar').first();
  await bar.waitFor();
  await bar.evaluate(el => el.scrollIntoView({ block: 'nearest' }));
  const { x, y, width, height } = await bar.boundingBox();
  const start = await pane.evaluate(el => el.scrollLeft);
  await drag(p, phone, x + 12, y + height/2, x + width*0.8);
  assert.ok(await pane.evaluate(el => el.scrollLeft) > start + 40, 'dragging '+selector);
  await bar.press('Home');
  await p.waitForFunction(sel => document.querySelector(sel).scrollLeft === 0, selector);
  await bar.press('ArrowRight');
  await p.waitForFunction(sel => document.querySelector(sel).scrollLeft === 40, selector);
  await pane.evaluate(el => el.scrollLeft = 0);
  await p.waitForFunction(sel => document.querySelector(sel+' + .db-scrollbar').value === '0', selector);
}

module.exports = async function quickEntry({ browser, pageFor, db, note, read, shot }) {
  for (const phone of [false,true]) {
    const notes = db(8);
    const { config } = JSON.parse(notes[0].databaseData);
    const [,table,board,calendar] = config.views;
    for (let i=0; i<5; i++) {
      config.properties[1].options.push({id:'s'+i,label:'Etap '+i,color:'blue'});
      config.properties.push({id:'t'+i,name:'Tekst '+i,type:'text'});
      table.columns.push({id:'t'+i,width:224,hidden:false});
    }
    board.subGroupBy = 'done';
    config.views.push({...calendar, id:'timeline',name:'Oś czasu',type:'timeline'});
    notes[0].databaseData = JSON.stringify({config});
    const p = await pageFor(browser, notes, phone);
    const tap = el => phone ? el.tap() : el.click();
    if (phone) await tap(p.locator('.tree-row .note-row').first());
    const choose = async id => {
      if (phone) await p.locator('.mobile-view select').selectOption(id);
      else await p.locator('.db-tab').getByText(config.views.find(v=>v.id===id).name,{exact:true}).click();
      await p.locator('.database-view[data-view="'+id+'"]').waitFor();
    };
    const field = p.locator('.db-quick-title input');
    const confirm = async (container, name) => {
      await container.locator('.db-quick-title input:focus').waitFor();
      assert.equal(await field.getAttribute('enterkeyhint'),'done');
      await p.keyboard.insertText(name);
      await field.dispatchEvent('keydown', {key:'Enter',isComposing:true});
      await field.waitFor();
      await p.keyboard.press('Enter');
      await field.waitFor({state:'detached'});
      await container.getByText(name,{exact:true}).first().waitFor();
      const entries = (await read(p)).filter(n=>n.title===name);
      assert.equal(entries.length,1);
      assert.equal(entries[0].parentId,'0');
      return JSON.parse(entries[0].databaseData).values;
    };
    await choose('table');
    await scrollBar(p,phone,'.db-horizontal > .db-scroll');
    if (phone) {
      const pane = p.locator('.db-scroll');
      await pane.evaluate(el => el.scrollLeft = 120);
      const row = await p.locator('.db-title-cell').first().boundingBox();
      const y = row.y + row.height/2;
      assert.ok(await p.evaluate(y => !!document.elementFromPoint(22,y)?.closest('.db-scroll'), y));
      await drag(p,true,22,y,245);
      await p.locator('.note-drawer[open]').waitFor();
      assert.equal(await pane.evaluate(el => el.scrollLeft),120, 'edge swipe keeps table position');
      await tap(p.getByRole('button',{name:'Zamknij listę notatek'}));
      await p.locator('.note-drawer').waitFor({state:'hidden'});
      await pane.evaluate(el => el.scrollLeft = 0);
      const cell = await p.locator('.db-title-cell').first().boundingBox();
      await drag(p,true,cell.x+cell.width-12,cell.y+cell.height/2,cell.x+8);
      await p.waitForFunction(()=>document.querySelector('.db-scroll').scrollLeft>65);
      assert.equal(await p.locator('dialog[open]:not(.note-drawer)').count(),0);
    }
    await choose('board');
    await scrollBar(p,phone,'.db-board-viewport');
    const lane = p.locator('.db-board-group').first().locator('[data-group-id="open"]');
    const add = lane.locator('.db-lane-add');
    await tap(lane.locator('.db-group-header'));
    await tap(add);
    await field.fill('Anuluj');
    await p.keyboard.press('Escape');
    await field.waitFor({state:'detached'});
    await tap(add);
    await p.keyboard.press('Enter');
    await field.waitFor({state:'detached'});
    assert.equal((await read(p)).length,notes.length);
    await tap(add);
    await field.waitFor();
    await shot(p,phone?'quick-board-mobile':'quick-board');
    assert.deepEqual(await confirm(lane,'Nowy projekt'),{state:'open',done:false});
    await choose('calendar');
    const day = phone ? p.locator('.agenda-day').first() : p.locator('.db-calendar-day:has(time[aria-current])');
    await tap(day.locator(phone ? '.agenda-heading button' : '.db-calendar-add'));
    assert.equal((await confirm(day,'Kalendarz wpis')).day,await day.getAttribute('data-date'));
    await choose('timeline');
    const date = p.locator('.db-timeline-day[aria-current]');
    await tap(date);
    await field.waitFor();
    await shot(p,phone?'quick-timeline-mobile':'quick-timeline');
    assert.equal((await confirm(p.locator('.db-timeline'),'Krótki plan')).day,await date.getAttribute('data-date'));
    await scrollBar(p,phone,'.db-timeline-scroll');
    await p.reload();
    await p.locator('.db-timeline-title').getByText('Krótki plan').waitFor();
    assert.equal((await read(p)).length,notes.length+3);
    await p.context().close();
  }
  const fixtures = db(2);
  const { config } = JSON.parse(fixtures[0].databaseData);
  const layouts = ['list','gallery','calendar'].map(type => ({
    ...config.views[0], type, id:type, filters:[{ id:'f',property:'state',op:'eq',value:'working' },
      { id:'d',property:'day',op:'eq',value:'2034-02-14' }],
  }));
  const blocks = layouts.map(layout => '::notesDatabase{source="0" layout="'+encodeURIComponent(JSON.stringify(layout))+'"}');
  const host = { ...note(20,'Plan',blocks.join('\n\n')),position:-1 };
  const page = await pageFor(browser,[host,...fixtures],true);
  await page.locator('.tree-row[data-note-id="20"] .note-row').tap();
  for (const { type } of layouts) {
    const view = page.locator('.linked-database [data-view="'+type+'"]');
    await view.getByRole('button',{name:'Nowy wpis',exact:true}).tap();
    const input = view.locator('.db-quick-title input:focus');
    await input.waitFor();
    const title = 'Wpis ' + type;
    await input.fill(title);
    if (type === 'gallery') await input.blur();
    else await input.press('Enter');
    await view.getByText(title,{exact:true}).first().waitFor();
    const saved = (await read(page)).find(n=>n.title===title);
    assert.equal(saved.parentId,'0');
    assert.deepEqual(JSON.parse(saved.databaseData).values,{state:'working',day:'2034-02-14'});
  }
  await page.context().close();
  console.log('PASS mouse and touch scrolling, inline board, calendar, agenda and timeline entries, keyboard and persistence');
};

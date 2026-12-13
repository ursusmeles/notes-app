const assert = require('node:assert/strict');

module.exports = async function daily({browser,pageFor,note,read,shot}) {
  const view = {id:'list',type:'list',name:'Lista',columns:[],filters:[],filterJoin:'all',sorts:[]};
  const journal = {...note(10,'Dziennik',''),id:'notes-journal',icon:'icon:book',
    databaseData:JSON.stringify({config:{enabled:true,properties:[],views:[view]}})};
  const day = (date,title,markdown,parentId=null) => ({
    ...note(12,title,markdown),id:'notes-day-'+date,parentId,icon:'icon:calendar',
  });
  const fixtures = [
    note(1,'Studio','- [ ] Przygotować umowę\n- [ ] Kupić papier\n- [ ] Złożyć zamówienie'),
    note(2,'Dom','- [ ] Podlać kwiaty'),
    note(3,'Podróż','- [ ] Zarezerwować bilety'),
    note(4,'Zakończone','- [x] Projekt'),
    journal, {...note(11,'Dziennik','Treść użytkownika'),id:'notes-journal-2',icon:'icon:book'},
    day('2028-02-29','Pomysły na wiosnę','Plan nowej kolekcji i pierwsze szkice.',journal.id),
    day('2028-02-21','21 lutego 2028','Wizyta w pracowni.'),
    day('2028-02-05','Materiały','Przygotować wydruki na spotkanie.','2'),
    day('2027-12-30','Podsumowanie roku','Makiety i notatki.'),
    {...day('2028-02-27','Archiwalna','Ukryta'),archivedAt:90},
    {...day('2028-02-28','Szablon','Wzór'),databaseData:JSON.stringify({template:true})},
  ];
  const p = await pageFor(browser,fixtures,false,{active:'old',tabs:[{id:'old',target:journal.id}]});
  const el = selector => p.locator(selector);
  const button = name => p.getByRole('button',{name,exact:true});
  await el('.daily-screen').waitFor();
  await p.clock.setFixedTime(new Date('2028-02-29T12:00:00Z'));
  await button('Wszystkie zadania').click();
  await button('Notatki dzienne').click();
  await el('.daily-month').nth(1).waitFor();
  assert.equal(await el('.daily-row').count(),4);
  assert.deepEqual(await el('.daily-row time').evaluateAll(nodes=>nodes.map(n=>n.dateTime)),
    ['2028-02-29','2028-02-21','2028-02-05','2027-12-30']);
  assert.equal(await el('.tree-row[data-note-id="notes-journal"]').count(),0);
  await el('.tree-row[data-note-id="notes-journal-2"]').waitFor();
  assert.equal(await el('.tree-row[data-note-id="notes-day-2028-02-21"]').count(),0);
  await el('.daily-row').filter({hasText:'Plan nowej kolekcji'}).waitFor();
  await shot(p,'daily-list');
  await button('Kalendarz').click();
  assert.equal(await el('.daily-cell').count(),29);
  assert.equal(await el('.daily-cell[data-note-open-id]').count(),3);
  assert.equal(await el('.daily-cell[aria-current=date]').getAttribute('data-note-open-id'),'notes-day-2028-02-29');
  const positions=await el('.daily-cell time').evaluateAll(nodes=>nodes.slice(-2).map(n=>n.getBoundingClientRect().top));
  assert.equal(new Set(positions).size,1);
  await shot(p,'daily-calendar');
  await button('Otwórz dzisiejszą notatkę').click();
  await el('.ProseMirror').filter({hasText:'Plan nowej kolekcji'}).waitFor();
  assert.equal(await el('.note-crumb').count(),1);
  await el('.library-crumb').click();
  await el('.daily-grid').waitFor();
  await p.reload();
  await el('.daily-grid').waitFor();
  assert.equal((await read(p)).find(n=>n.id===journal.id).databaseData,journal.databaseData);
  assert.equal((await read(p)).find(n=>n.id==='notes-day-2028-02-29').parentId,journal.id);
  console.log('PASS daily view, legacy and custom journals, leap day, renamed notes, archive and template exclusion, tab restoration');

  await button('Wszystkie zadania').click();
  const labels=()=>el('.task-group .db-group-label').allTextContents();
  await el('.task-group').nth(2).waitFor();
  await el('.task-group .db-group-header').first().click();
  const move = button('Przenieś: Studio');
  await move.focus();
  await p.keyboard.press('Space');
  await el('.task-preview').waitFor();
  await p.keyboard.press('ArrowDown');
  await el('.task-group[data-drop=after]').waitFor();
  await p.keyboard.press('Space');
  await el('.task-preview').waitFor({state:'detached'});
  assert.deepEqual(await labels(),['Dom','Studio','Podróż']);
  await p.reload();
  await el('.task-group').nth(2).waitFor();
  assert.deepEqual(await labels(),['Dom','Studio','Podróż']);
  assert.equal(await el('.task-group .db-group-header').nth(1).getAttribute('aria-expanded'),'false');
  await button('Pokaż zrobione').click();
  assert.deepEqual(await labels(),['Dom','Studio','Podróż','Zakończone']);
  await button('Zwiń wszystkie').click();
  await button('Notatki dzienne').click();
  await button('Wszystkie zadania').click();
  await el('.task-group').nth(2).waitFor();
  assert.equal(await el('.task-row').count(),0);
  await button('Rozwiń wszystkie').click();
  await el('.task-group header').last().dragTo(el('.task-group header').first(),{steps:8});
  await el('.task-preview').waitFor({state:'detached'});
  assert.deepEqual(await labels(),['Podróż','Dom','Studio']);
  assert.deepEqual((await read(p)).slice(0,3).map(n=>n.id),['1','2','3']);
  await p.context().close();
  console.log('PASS task order by mouse and keyboard, persisted folds and order, filtering, independent notebook order');

  const phone=await pageFor(browser,fixtures.slice(0,3),true);
  await phone.locator('.notebook-tools button').first().tap();
  const headers=phone.locator('.task-group .db-group-header');
  await headers.nth(2).waitFor();
  const session=await phone.context().newCDPSession(phone);
  const start=await headers.first().boundingBox(), end=await headers.nth(2).boundingBox();
  const touch=(type,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:100,y}]:[]});
  await touch('touchStart',start.y+18);
  await phone.locator('.task-preview').waitFor();
  await touch('touchMove',end.y+18);
  await phone.locator('.task-group[data-drop=after]').waitFor();
  await touch('touchEnd');
  await phone.locator('.task-preview').waitFor({state:'detached'});
  assert.equal(await headers.last().getAttribute('aria-label'),'Studio');
  assert.equal(await headers.last().getAttribute('aria-expanded'),'true');
  await phone.context().close();
  console.log('PASS long-press touch reorder without collapsing the note');
};

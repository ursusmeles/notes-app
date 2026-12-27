// All notes, API traffic and browser profiles are isolated fixtures.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
let origin;
const note = (id, title = 'Projekt', markdown = 'Original') => ({
  id: String(id), title, markdown, updatedAt: 100, position: Number(id), archivedAt: null, font: 'sans', icon: null, parentId: null,
});
async function pageFor(browser, notes, phone = false, tabs) {
  const context = await browser.newContext({ viewport: phone ? {width:390,height:844} : {width:1280,height:840},
    isMobile:phone, hasTouch:phone, locale:'pl-PL', colorScheme:'dark' });
  await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  await context.addInitScript(({notes,tabs}) => {
    if (location.hostname !== '127.0.0.1') return;
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('notes-language','pl');
      localStorage.setItem('offline-notes-v0',JSON.stringify({ notes, checkpoint:null }));
      if (tabs) localStorage.setItem('notes-desktop-tabs',JSON.stringify(tabs));
      localStorage.setItem('seeded','1');
    }
  }, {notes,tabs});
  context.setDefaultTimeout(7500);
  context.on('page', p => p.on('pageerror', e => { throw e; }));
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForSelector('.tree-row');
  return page;
}
const read = page => page.evaluate(async () => (await import('/src/notes.ts')).listNotes('default'));
const saved = page => page.evaluate(async () => {
  const api = await import('/src/notes.ts');
  await api.withNotesLock('default',async()=>{});
});
// Playwright treats the Promise returned by an async waitForFunction predicate as truthy.
async function waitForStorage(page, check) {
  const end = Date.now()+7500;
  while (!await page.evaluate(check)) {
    assert.ok(Date.now()<end,'Storage did not settle');
    await page.waitForTimeout(25);
  }
}
async function concurrentEdits(browser) {
  const a = await pageFor(browser,[note(1)]);
  await a.waitForSelector('.ProseMirror');
  assert.equal(await a.evaluate(()=>localStorage.getItem('offline-notes-v0')),null);
  const b = await a.context().newPage();
  await b.goto(origin);
  await b.waitForSelector('.ProseMirror');
  await a.bringToFront();
  await a.locator('.note-title').click();
  await b.bringToFront();
  await b.locator('.ProseMirror').click();
  await b.keyboard.press('End');
  await b.keyboard.insertText(' from B');
  await waitForStorage(b, async () => (await (await import('/src/notes.ts')).listNotes('default'))[0].markdown.includes('from B'));
  await a.bringToFront();
  await a.locator('.note-title').fill('Window A');
  await saved(a);
  const [latest] = await read(a);
  assert.equal(latest.title,'Window A');
  assert.match(latest.markdown,/from B/);
  await b.bringToFront();
  await b.locator('.note-title').fill('Window B');
  await b.waitForSelector('.recovery-notice');
  await b.reload();
  await b.waitForSelector('.ProseMirror');
  const again = await read(b);
  assert.equal(again.length,2);
  assert.ok(again.some(n=>n.title.startsWith('Window A')));
  assert.ok(again.some(n=>n.title==='Window B'));
  assert.ok(again.every(n=>n.markdown.includes('from B')));
  await a.context().close();
  console.log('PASS migration, concurrent field merge and same-field recovery after reload');
}
function db(n) {
  const properties = [
    {id:'done',type:'checkbox',name:'Zrobione'},
    {id:'state',type:'status',name:'Status',options:[
      {id:'open',label:'Plan',color:'blue'}, {id:'working',label:'W toku',color:'orange'},
      {id:'closed',label:'Gotowe',color:'green'},
    ]},
    {id:'day',type:'date',name:'Termin',dateFormat:'short'},
  ];
  const views = ['list','table','board','calendar'].map((type,i)=>({
    name:['Lista','Tabela','Tablica','Kalendarz'][i],type,id:type,checkboxId:'done',dateId:'day',groupBy:'state',
    columns:['title','state','day'].map(id=>({id,width:id==='title'?224:112,auto:true,hidden:false})),
    filters:[],filterJoin:'all',sorts:[],
  }));
  const titles = [
    'Zamówić próbki papieru','Poprawki do identyfikacji','Zaplanować sesję','Spotkanie w drukarni',
    'Sprawdzić nową makietę','Zamknąć budżet','Wysłać szkice','Rozmowa z fotografem',
    'Próba kolorów','Odebrać wydruki','Wybór zdjęć','Korekta tekstu',
  ];
  const parent = {...note(0,'Pracownia','Opis bazy'),databaseData:JSON.stringify({config:{enabled:true,properties,views}})};
  const children = Array.from({length:n},(_,i)=>({
    ...note(i+1,titles[i%titles.length]), parentId:'0',
    databaseData:JSON.stringify({values:{
      done:i%3===2,state:['open','working','closed'][i%3],day:new Date(Date.now()+i*86400000).toISOString().slice(0,10),
    }}),
  }));
  return [parent,...children];
}
async function shot(p, name) {
  if (!process.env.NOTES_PREVIEWS) return;
  await p.waitForTimeout(170);
  await p.screenshot({path:process.env.NOTES_PREVIEWS+'/'+name+'.png'});
}
async function mobileSearch(browser) {
  const notes = Array.from({length:1000}, (_,i)=>note(i,'Projekt '+i,'Wersja '+i));
  for (const [i,parent] of ['Warszawa','Kraków','Studio'].entries()) {
    notes[i].title=parent;
    if(i===2)notes[i].archivedAt=200;
    Object.assign(notes[i+3],{title:'Spotkanie', markdown:'Miasto **Łódź**', parentId:String(i)});
  }
  const p = await pageFor(browser,notes,true);
  assert.equal(await p.locator('.ProseMirror').count(),0);
  assert.ok(await p.locator('.tree-row').count()<50);
  await p.locator('.library-body').evaluate(el=>el.scrollTop=el.scrollHeight);
  await p.waitForSelector('.tree-row[data-note-id="999"]');
  await p.locator('.search-trigger').click();
  const field = p.locator('.search-field input');
  await field.fill('lo');
  await p.waitForTimeout(170);
  const y = (await field.boundingBox()).y;
  await field.fill('lodz');
  await p.waitForSelector('.search-result:nth-child(3)');
  assert.equal((await field.boundingBox()).y,y);
  await shot(p,'search');
  const labels = await p.locator('.search-result small').allTextContents();
  assert.equal(new Set(labels).size,3);
  assert.ok(labels.some(label=>label.includes('Archiwum /')));
  await field.fill('projekt');
  await p.waitForSelector('.search-result:nth-child(30)');
  assert.equal(await p.locator('.search-result').count(),30);
  await p.locator('.search-close').click();
  await p.waitForSelector('.search-result',{state:'detached'});
  await p.locator('.tree-row[data-note-id="999"] .note-row').click();
  await p.waitForSelector('.ProseMirror');
  await p.waitForTimeout(250);
  const session=await p.context().newCDPSession(p);
  const touch=async (type,x,y=130)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y}]});
  await touch('touchStart',4);
  await touch('touchMove',85);
  await touch('touchMove',155);
  await p.waitForSelector('.note-drawer[data-tracking]');
  const mid=(await p.locator('.note-drawer').boundingBox()).x;
  assert.ok(mid<0 && mid>-350);
  await touch('touchCancel');
  await p.waitForTimeout(230);
  assert.equal(await p.locator('.note-drawer[open]').count(),0);
  await touch('touchStart',4);
  await touch('touchMove',226);
  await p.waitForTimeout(100);
  await touch('touchMove',288);
  await touch('touchMove',212);
  await touch('touchEnd');
  await p.waitForTimeout(240);
  assert.equal(await p.locator('.note-drawer[open]').count(),0);
  await touch('touchStart',4);
  await touch('touchMove',104);
  await touch('touchMove',210);
  await touch('touchEnd');
  await p.waitForSelector('.note-drawer[open]');
  await p.waitForTimeout(230);
  await touch('touchStart',280,28);
  await touch('touchMove',164,28);
  await touch('touchMove',42,28);
  await touch('touchEnd');
  await p.waitForSelector('.note-drawer[open]',{state:'detached'});
  await p.context().close();
  console.log('PASS 1,000-note sidebar, Polish search and stable field, 30 initial cards, interrupted & completed drawer gestures');
}

async function databaseViews(browser) {
  const p = await pageFor(browser, db(12), true);
  await p.locator('.tree-row .note-row').first().click();
  await p.waitForSelector('.db-list-title');
  await p.waitForTimeout(200);
  const select = p.locator('.mobile-view select');
  const chevron = p.locator('.mobile-view svg');
  const arrow = await chevron.boundingBox(), picker = await select.boundingBox();
  assert.equal(arrow.width, 14);
  assert.equal(arrow.y + arrow.height / 2, picker.y + picker.height / 2);
  assert.ok(await chevron.evaluate(el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2).matches('.mobile-view select');
  }));
  const tap = name => p.getByRole('button', {name,exact:true}).tap();
  await tap('Opcje widoku');
  await tap('Ustawienia widoku');
  const tabs = p.locator('.db-view-settings-tabs');
  await tabs.waitFor();
  const top = () => tabs.evaluate(el => el.getBoundingClientRect().top);
  await tabs.evaluate(el => Promise.allSettled(el.closest('dialog').getAnimations().map(a => a.finished)));
  const initialTop = await top();
  for (const tab of ['Układ','Kolumny widoku','Układ']) {
    await tap(tab);
    assert.equal(await top(),initialTop);
    assert.equal(await p.locator('dialog[open] :is(input,textarea):focus').count(),0);
  }
  const name = p.locator('.db-form input[placeholder="Lista"]');
  await name.tap();
  assert.ok(await name.evaluate(el => el === document.activeElement));
  await tap('Zamknij');
  await tabs.waitFor({state:'detached'});
  assert.equal(await p.locator('.db-list-title').count(),12);
  await shot(p,'lista');
  await p.locator('.db-checkbox-cell input').first().check();
  await p.waitForFunction(()=>document.querySelector('.db-list-row[data-done] [data-note-open-id="1"]'));
  // Sunday and a month boundary in one week.
  await p.clock.setFixedTime(new Date('2027-01-31T12:00:00Z'));
  for (const view of ['table','board','calendar']) {
    await select.selectOption(view);
    await p.waitForSelector('.database-view[data-view="'+view+'"]');
    assert.equal(await p.locator('.ProseMirror,.child-link').count(),0);
  }
  for(const width of [360,390,430]){
    await p.setViewportSize({width,height:844});
    await p.locator('.db-calendar-nav button').last().click();
    await p.locator('.db-calendar-today').click();
    const today=await p.locator('.week-date[aria-current="date"][aria-pressed="true"]').boundingBox();
    assert.ok(today.x>=0&&today.x+today.width<=width);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await p.clock.setFixedTime(new Date());
  await p.locator('.db-calendar-nav button').last().click();
  await p.locator('.db-calendar-today').click();
  await shot(p,'calendar');
  await p.locator('.db-calendar-nav button').first().click();
  await p.locator('.db-calendar-today').click();
  await p.waitForFunction(()=>{
    const time=document.querySelector('.db-calendar-day time[aria-current]');
    if(!time)return false;
    const rect=time.getBoundingClientRect();
    const box=document.querySelector('.db-calendar-scroll').getBoundingClientRect();
    return rect.left>=box.left && rect.right<=box.right && rect.top>=box.top && rect.bottom<=box.bottom;
  });
  await p.reload();
  await p.waitForSelector('.week-date');
  assert.equal(new URL(p.url()).hash,'#/note/0');
  assert.equal(await select.inputValue(),'calendar');
  async function convert(label) {
    await p.locator('.editor-nav-actions [popovertarget]').click();
    await p.locator('.note-actions-menu button').filter({hasText:label}).click();
  }
  await convert('Zamień w notatkę');
  await p.waitForSelector('.ProseMirror');
  assert.match(await p.locator('.ProseMirror').innerText(),/Opis bazy/);
  assert.equal(await p.locator('.child-link[data-note-open-id]').count(),12);
  assert.equal(await p.locator('.child-decoration').count(),3);
  await convert('Zamień w bazę danych');
  await p.waitForSelector('.calendar-strip');
  await saved(p);
  const parent=(await read(p)).find(n=>n.id==='0');
  assert.match(parent.markdown,/Opis bazy/);
  assert.match(parent.markdown,/notes-child-list/);
  await p.context().close();
  console.log('PASS Lista sort, 4 layouts without hidden editor, restored calendar and today at 360/390/430');
}
async function tabPositions(browser) {
  const prose = Array.from({length:350},(_,i)=>'Paragraf '+i).join('\n\n');
  const p=await pageFor(browser,[note(1,'A',prose), note(2,'B',prose)],false,
    {active:'a',tabs:[{id:'a',target:'1'},{id:'b',target:'2'},{id:'c',target:'1'}]});
  await p.waitForSelector('.ProseMirror p:nth-child(350)');
  const gutter=p.locator('.desktop-block-gutter').first();
  const reads=await gutter.evaluate(async el=>{
    let count=0;
    const rect=Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect=function(){
      if(this.matches('.ProseMirror p'))count++;
      return rect.call(this);
    };
    for(let i=0;i<30;i++) el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientY:270+i}));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    Element.prototype.getBoundingClientRect=rect;
    return count;
  });
  assert.ok(reads>0 && reads<60, String(reads));
  async function switchTab(index,y){
    await p.waitForTimeout(100);
    await p.evaluate(y=>window.scrollTo(0,y),y);
    const tab=await p.locator('.note-tab-label').nth(index).boundingBox();
    await p.mouse.click(tab.x+tab.width/2,tab.y+tab.height/2);
    await p.waitForFunction(index=>document.querySelectorAll('.note-tab-label')[index]?.matches('[aria-current]')&&
      document.querySelectorAll('.ProseMirror p').length===350,index);
    await p.waitForTimeout(120);
  }
  await switchTab(1,1800);
  await switchTab(2,4500);
  await switchTab(0,3200);
  await p.waitForFunction(()=>Math.abs(window.scrollY-1800)<2);
  await switchTab(1,1800);
  await p.waitForFunction(()=>Math.abs(window.scrollY-4500)<2);
  await p.reload();
  await p.waitForFunction(()=>Math.abs(window.scrollY-4500)<2);
  await p.context().close();
  console.log('PASS desktop tab positions, repeated note and reload, 350 paragraphs, gutter geometry reads:',reads);
}

async function localSync(browser) {
  const { openStore } = await import('../server/store.mjs');
  const db = openStore(':memory:','test');
  const a=await pageFor(browser,Array.from({length:50},(_,i)=>note(i)),true);
  const b=await pageFor(browser,[note(0)],true);
  const posts=[];
  let failNext=false;
  try {
    for(const p of [a,b]) {
      await p.route('**/api/sync*',route=>{
        const req=route.request();
        if (req.method()==='GET') return route.fulfill({json:{databaseProtocol:2,coverProtocol:1,deltaProtocol:1}});
        assert.ok(req.url().endsWith('/api/sync-v4'));
        const body=req.postDataJSON();
        const result=db.sync(body,true,true,true);
        posts.push([body.changes.length,result?.notes.length??0]);
        if (failNext) { failNext=false; return route.abort(); }
        return result?route.fulfill({json:result}):route.fulfill({status:204});
      });
      await p.evaluate(async ()=>{
        const { sync }=await import('/src/sync.ts');
        const api=await import('/src/notes.ts');
        const {registryKey}=await import('/src/notebooks.ts');
        const config={server:location.origin,token:'fake',workspace:'test'};
        localStorage.setItem(registryKey,JSON.stringify({activeId:'default',notebooks:[{id:'default',name:'Test',connection:config}]}));
        window.syncNow=()=>sync('default',config,()=>{},()=>null);
        window.edit=async() => {
          const [current]=await api.listNotes('default',['7']);
          await api.writeNote('default',current,{...current,title:'Nowa nazwa'});
        };
      });
    }
    const poll=p=>p.evaluate(()=>window.syncNow());
    await poll(a);
    await poll(b);
    await poll(a);
    assert.deepEqual(posts.at(-1),[0,0]);
    await a.evaluate(()=>window.edit());
    failNext=true;
    await assert.rejects(poll(a));
    await poll(a);
    assert.deepEqual(posts.at(-1),[1,1]);
    await poll(b);
    assert.deepEqual(posts.at(-1),[0,1]);
    assert.equal((await read(b)).find(n=>n.id==='7').title,'Nowa nazwa');
    await a.evaluate(async()=> (await import('/src/notes.ts')).deleteNotes('default',new Set(['7'])));
    await poll(a);
    await poll(b);
    assert.equal((await read(b)).length,49);
    // Simulate upgrading with the same server revision but a v3 table projection.
    const source = db.note('3');
    const config = { enabled:true, properties:[{id:'p', type:'progress', name:'Postęp'}],
      views:[{id:'g', name:'Galeria', type:'gallery', columns:[], filters:[], sorts:[], filterJoin:'all'}] };
    const next = { ...source, databaseData:JSON.stringify({config}), updatedAt:source.updatedAt+1 };
    const {createHash}=require('node:crypto');
    const hash=n=>createHash('sha256').update(JSON.stringify(n)).digest('hex');
    db.sync({workspace:'test',revision:-1,changes:[{id:'3',base:hash(source),note:next}]},true,true,true);
    const legacy=db.sync({workspace:'test',revision:-1,changes:[]},true,true,false);
    const item=legacy.notes.find(n=>n.id==='3');
    assert.equal(JSON.parse(item.databaseData).config.views[0].type,'table');
    await b.evaluate(async({item,revision,base})=>{
      const api=await import('/src/notes.ts');
      const checkpoint=await api.readCheckpoint('default');
      checkpoint.revision=revision;
      checkpoint.hashes[item.id]=base;
      delete checkpoint.incremental;
      await api.applySync('default',[],[],[item],checkpoint);
    },{item,revision:legacy.revision,base:hash(item)});
    await poll(b);
    assert.deepEqual(posts.at(-1),[0,49]);
    assert.deepEqual(JSON.parse((await read(b)).find(n=>n.id==='3').databaseData).config,config);
    await poll(b);
    assert.deepEqual(posts.at(-1),[0,0]);
  } finally { db.close(); await a.context().close(); await b.context().close(); }
  console.log('PASS isolated clients, empty poll, lost response, single edit and remote deletion');
}

async function failureRecovery(browser) {
  const p = await pageFor(browser,[note(1)]);
  await p.waitForSelector('.ProseMirror');
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='notes') {
        IDBObjectStore.prototype.put=put;
        const request=put.apply(this,args);
        this.transaction.abort();
        return request;
      }
      return put.apply(this,args);
    };
  });
  await p.locator('.note-title').fill('Po awarii');
  await p.waitForSelector('.retry-save');
  await p.locator('.retry-save').click();
  await p.waitForSelector('.retry-save',{state:'detached'});
  assert.equal((await read(p))[0].title,'Po awarii');
  await p.locator('.note-title').focus();
  await p.evaluate(async()=>{
    const api=await import('/src/notes.ts');
    await api.deleteNotes('default',new Set(['1']));
  });
  await p.locator('.note-title').fill('Odzyskana');
  await p.waitForSelector('.recovery-notice');
  await p.reload();
  await p.waitForSelector('.ProseMirror');
  const latest=await read(p);
  assert.equal(latest.length,1);
  assert.notEqual(latest[0].id,'1');
  assert.match(latest[0].title,/Odzyskana/);
  await p.context().close();
  console.log('PASS failed write, explicit retry, deleted-note recovery');
}

async function styling(browser) {
  const p = await pageFor(browser,db(6),false,{active:'a',tabs:[{id:'a',target:'0'},{id:'b',target:'1'}]});
  await p.waitForSelector('.db-list-title');
  await p.evaluate(()=>{
    localStorage.setItem('notes-language','en');
    localStorage.setItem('notes-theme','light');
  });
  await p.reload();
  await p.waitForSelector('.db-list-title');
  assert.equal(await p.locator('.mobile-view select').getAttribute('aria-label'),'Database views');
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.locator('.db-tab').nth(2).click();
  await p.waitForSelector('.db-card');
  const radii=await p.evaluate(()=>{
    const radius=selector=>parseFloat(getComputedStyle(document.querySelector(selector)).borderTopLeftRadius);
    return ['.note-tab','.note-tab-label .button-face','.db-lane','.db-card'].map(radius);
  });
  assert.deepEqual(radii,[6,5,14,6]);
  await shot(p,'board-light');
  await p.locator('.db-card-status').first().focus();
  await p.keyboard.press('Enter');
  await p.waitForSelector('.db-dialog[open]');
  await p.keyboard.press('Escape');
  await p.waitForSelector('.db-dialog[open]',{state:'detached'});
  await p.keyboard.press('Control+k');
  await p.locator('.search-field input').fill('Pracownia');
  await p.waitForSelector('.search-result');
  const insets=await p.evaluate(()=>{
    const css=selector=>getComputedStyle(document.querySelector(selector));
    return [parseFloat(css('.search-dialog').borderTopLeftRadius),parseFloat(css('.search-results').paddingLeft),
      parseFloat(css('.search-dialog').borderLeftWidth),parseFloat(css('.search-result-face').borderTopLeftRadius)];
  });
  assert.equal(insets[0],insets[1]+insets[2]+insets[3]);
  await p.keyboard.press('Tab');
  assert.equal(await p.locator('.search-close').evaluate(button=>button.matches(':focus-visible')),true);
  await p.locator('.search-close').click();
  await p.locator('.library-actions .icon-button').last().click();
  await p.setViewportSize({width:360,height:800});
  await p.waitForSelector('dialog.note-drawer:not([open])',{state:'attached'});
  await p.locator('.mobile-view select').selectOption('calendar');
  await p.waitForSelector('.week-date');
  assert.equal(await p.locator('dialog[open]').count(),0);
  await shot(p,'calendar-light');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.context().close();
  console.log('PASS light theme, desktop and narrow English UI, keyboard focus, concentric card and tab corners');
}

async function largeLibrary(browser) {
  const p=await pageFor(browser,Array.from({length:1000},(_,i)=>note(i,'Projekt '+i,'Raport **witryny**\n\n- [ ] Sprawdź w Łodzi')));
  await p.waitForSelector('.ProseMirror');
  await p.keyboard.press('Control+k');
  await p.waitForSelector('.search-results[aria-busy=false]');
  const field=p.locator('.search-field input');
  await field.fill('pr');
  const elapsed=await field.evaluate(async input=>{
    const start=performance.now();
    const update=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    update.call(input,'pro');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return Math.round(performance.now()-start);
  });
  assert.equal(await p.locator('.search-result').count(),30);
  await p.locator('.search-close').click();
  await p.waitForSelector('.search-result',{state:'detached'});
  const metrics=await p.evaluate(()=>{
    window.writes=[];
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,...keys){
      if(this.name==='notes')window.writes.push({id:value.id,bytes:new TextEncoder().encode(JSON.stringify(value)).length});
      return put.call(this,value,...keys);
    };
    return [document.querySelectorAll('.tree-row').length,document.querySelectorAll('*').length];
  });
  await p.locator('.note-title').click();
  await p.keyboard.press('End');
  await p.keyboard.type('0123456789');
  await waitForStorage(p,async()=> (await (await import('/src/notes.ts')).listNotes('default',['0']))[0].title.endsWith('0123456789'));
  const writes=await p.evaluate(()=>window.writes);
  assert.ok(writes.length>0&&writes.every(w=>w.id==='0'));
  assert.ok(metrics[0]<50);
  console.log('PASS 1,000 desktop notes. Mounted rows, DOM nodes, third letter to two frames (ms), note writes, serialized note bytes:',
    ...metrics,elapsed,writes.length,writes.reduce((sum,w)=>sum+w.bytes,0));
  await p.context().close();
}

async function filteredTasks(browser) {
  const notes=db(12);
  const data=JSON.parse(notes[0].databaseData);
  data.config.views[0].filters=[{id:'filter',property:'done',op:'eq',value:false}];
  notes[0].databaseData=JSON.stringify(data);
  const p=await pageFor(browser,notes);
  await p.waitForSelector('.db-list-row');
  assert.equal(await p.locator('.db-list-title').count(),8);
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='notes') {
        IDBObjectStore.prototype.put=put;
        throw new DOMException('Full','QuotaExceededError');
      }
      return put.apply(this,args);
    };
  });
  const first=p.locator('.db-list-row:has([data-note-open-id="1"]) input');
  await first.click();
  await p.waitForSelector('.db-save-error');
  assert.equal(await first.isChecked(),false);
  await p.evaluate(()=>{
    for(const id of ['1','2','4']) document.querySelector('[data-note-open-id="'+id+'"]').closest('li').querySelector('input').click();
  });
  await p.waitForFunction(()=>document.querySelectorAll('.db-list-title').length===5);
  const done=(await read(p)).filter(n=>JSON.parse(n.databaseData).values?.done).map(n=>n.id);
  assert.deepEqual(done,['1','2','3','4','6','9','12']);
  await p.context().close();
  console.log('PASS filtered Lista, rollback on full storage, rapid taps on distinct tasks');
}

async function migrationRetry(browser) {
  const p=await pageFor(browser,[note(1)]);
  const result=await p.evaluate(async fixture=>{
    const {ensureLibrary,records,checkpoint}=await import('/src/browserStore.ts');
    const key='test-legacy-library';
    const original=JSON.stringify({notes:[fixture],checkpoint:{workspace:'legacy',revision:27,hashes:{}}});
    localStorage.setItem(key,original);
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,...keys) {
      if(this.name==='notes' && value.id==='7') value={...value,markdown:'broken'};
      return put.call(this,value,...keys);
    };
    let failed=false;
    try { await ensureLibrary('retry',key,n=>n); } catch { failed=true; }
    IDBObjectStore.prototype.put=put;
    const retained=localStorage.getItem(key)===original;
    const count=(await records('retry')).length;
    await ensureLibrary('retry',key,n=>n);
    return [failed,retained,count,(await records('retry'))[0].markdown,(await checkpoint('retry')).revision,localStorage.getItem(key)];
  },note(7));
  assert.deepEqual(result,[true,true,0,'Original',27,null]);
  await p.context().close();
  console.log('PASS interrupted migration rolls back, retains legacy copy and retries');
}

async function editorInput(browser) {
  const p = await pageFor(browser,[note(1,'Tytuł','Pierwszy akapit\n\n> [!CALLOUT blue]\n>\n> W środku\n>\n> Dwa\n\nOstatni')]);
  const selected = () => p.evaluate(()=>getSelection().toString().replace(/\s+/gu,' ').trim());
  const all = () => p.keyboard.press('Control+a');
  await p.locator('.ProseMirror > p').first().click();
  await all();
  assert.equal(await selected(), 'Pierwszy akapit');
  await all();
  assert.match(await selected(),/Pierwszy akapit.*W środku.*Dwa.*Ostatni/);
  await p.locator('.callout-content p').last().click();
  await all();
  assert.equal(await selected(),'W środku Dwa');
  await all();
  assert.match(await selected(),/Pierwszy akapit.*Ostatni/);
  await p.locator('.ProseMirror > p').last().click();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.type('www.example.org');
  await p.keyboard.press('Space');
  await p.waitForSelector('a.rich-link');
  await p.keyboard.press('Backspace');
  assert.equal(await p.locator('.ProseMirror > p').last().textContent(),'www.example.org');
  await p.keyboard.press('Control+z');
  await p.waitForSelector('a.rich-link');
  await p.keyboard.press('Control+Shift+z');
  assert.equal(await p.locator('.ProseMirror > p').last().textContent(),'www.example.org');
  await p.keyboard.press('Enter');
  await p.keyboard.type('[]');
  await p.waitForSelector('.label.unchecked');
  await p.keyboard.press('Backspace');
  assert.ok((await p.locator('.ProseMirror').innerText()).trim().endsWith('[]'));
  await p.keyboard.press('Enter');
  await p.keyboard.type('## ');
  await p.waitForSelector('.ProseMirror h2');
  await p.keyboard.press('Backspace');
  assert.ok((await p.locator('.ProseMirror').innerText()).trim().endsWith('##'));
  const paste=text=>p.evaluate(text=>{
    const data=new DataTransfer();
    data.setData('text/plain',text);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },text);
  await p.keyboard.press('Enter');
  await paste('www.example.org/path?x=3');
  await p.keyboard.press('Space');
  await p.waitForSelector('a.rich-link');
  await p.keyboard.press('Backspace');
  assert.match((await p.locator('.ProseMirror').innerText()).trim(),/www\.example\.org\/path\?x=3$/);
  await p.locator('.ProseMirror > p').first().click();
  await all();
  await paste('https://example.org/');
  assert.equal(await p.locator('.ProseMirror > p').first().locator('a').textContent(),'Pierwszy akapit');
  await p.locator('.note-title').click();
  await all();
  assert.equal(await p.locator('.note-title').evaluate(e=>e.selectionEnd-e.selectionStart),5);
  await p.context().close();
  console.log('editor input OK');
}

async function deliberateTouch(browser) {
  const p = await pageFor(browser,[note(1,'Lista',Array.from({length:60},(_,i)=>'- [ ] Test '+i).join('\n'))],true);
  await p.locator('.tree-row .note-row').first().click();
  await p.waitForSelector('.label.unchecked');
  await p.waitForTimeout(300);
  const target=p.locator('.label-wrapper .label.unchecked').nth(8);
  const box=await target.boundingBox();
  const session=await p.context().newCDPSession(p);
  const send=(type,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:box.x+box.width/2,y}]:[]});
  const y=box.y+box.height/2;
  await send('touchStart',y);
  for(let i=1;i<=8;i++) await send('touchMove',y-i*24);
  await send('touchEnd');
  await p.waitForTimeout(500);
  assert.ok(await p.evaluate(()=>scrollY>0));
  assert.equal(await p.locator('.label.checked').count(),0);
  assert.ok(!(await read(p))[0].markdown.includes('[x]'));
  await p.evaluate(()=>scrollTo(0,0));
  await p.waitForTimeout(150);
  await p.locator('.label-wrapper').nth(8).tap();
  await p.waitForSelector('.label.checked');
  assert.equal(await p.evaluate(()=>document.activeElement.isContentEditable),false);
  await p.waitForTimeout(160);
  assert.equal((await read(p))[0].markdown.match(/\[x\]/gi)?.length,1);
  await p.reload();
  await p.waitForSelector('.label.checked');
  assert.equal(new URL(p.url()).hash,'#/note/1');
  const boxButton=p.locator('.label-wrapper[role=checkbox][aria-checked=true]');
  await boxButton.focus();
  await p.keyboard.press('Space');
  await p.waitForSelector('.label.checked',{state:'detached'});
  await p.context().close();
  console.log('deliberate touch OK');
}

async function newTitle(browser) {
  const p = await pageFor(browser,[note(1)],true);
  await p.evaluate(()=>new Promise(resolve=>{
    void navigator.locks.request('notes-library',()=>new Promise(release=>{window.allowWrite=release;resolve();}));
  }));
  await p.locator('.library-header .primary-button').first().tap();
  await p.waitForSelector('.note-title:focus');
  const title='Identyfikacja wizualna na nowy sezon';
  await p.keyboard.insertText(title);
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('.ProseMirror').count(),0);
  await p.evaluate(()=>window.allowWrite());
  await p.waitForSelector('.ProseMirror:focus');
  await p.keyboard.type('Start');
  await p.waitForTimeout(300);
  assert.equal(await p.locator('.note-title').inputValue(),title);
  assert.ok(await p.locator('.note-title').evaluate(e=>e.clientHeight>50 && e.scrollWidth<=e.clientWidth));
  assert.equal((await read(p)).find(n=>n.title===title).markdown.trim(),'Start');
  await shot(p,'title');
  await p.locator('.back-button').tap();
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const request=put.apply(this,args);
      if (this.name==='notes') { IDBObjectStore.prototype.put=put; this.transaction.abort(); }
      return request;
    };
  });
  await p.locator('.library-header .primary-button').first().tap();
  await p.waitForSelector('.note-title:focus');
  await p.keyboard.insertText('Kolejny');
  await p.locator('.editor-screen .retry-save').first().tap();
  await p.waitForSelector('.ProseMirror');
  await waitForStorage(p,async()=>(await (await import('/src/notes.ts')).listNotes('default')).some(n=>n.title==='Kolejny'));
  await p.context().close();
  console.log('new title OK');
}

async function journey(browser) {
  const long=Array.from({length:70},(_,i)=>'Akapit '+i).join('\n\n');
  const p=await pageFor(browser,[
    note(1,'Początek','Wstęp'),
    note(2,'Znajdź mnie',long+'\n\n[Dalej](notes://note/3)'),
    {...note(3,'Powiązana','Inny tekst'),parentId:'1'},
  ],true);
  await p.locator('.search-trigger').click();
  const field=p.locator('.search-field input');
  await field.fill('znajdz');
  await p.locator('[data-search-id="2"]').click();
  await p.waitForSelector('.note-page-link');
  assert.equal(await p.locator('.note-location-current').count(),0);
  await p.locator('.note-page-link').scrollIntoViewIfNeeded();
  await p.waitForSelector('.note-location-current');
  const position=await p.evaluate(()=>scrollY);
  await p.locator('.note-page-link').click();
  await p.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent.includes('Inny'));
  await p.waitForSelector('.note-crumb');
  await p.keyboard.press('Escape');
  await p.waitForSelector('.note-page-link');
  await p.waitForFunction(y=>Math.abs(scrollY-y)<5,position);
  assert.equal(await p.locator('.ProseMirror:focus').count(),0);
  await p.keyboard.press('Escape');
  await p.waitForSelector('.search-result[aria-selected=true][data-search-id="2"]');
  assert.equal(await field.inputValue(),'znajdz');
  assert.equal(await field.evaluate(e=>document.activeElement===e),false);
  await p.context().close();
  console.log('PASS cross-link Back, saved scroll and search position, reading focus');
}

async function warmIndex(browser) {
  const notes=Array.from({length:100},(_,i)=>note(i,'Strona '+i,'W '+(i===74?'Łodzi':'Polsce')));
  const p=await pageFor(browser,notes,true);
  await waitForStorage(p,async()=> (await (await import('/src/searchCache.ts')).cachedText('default')).length===100);
  await p.addInitScript(()=>{
    window.bodyReads=0;
    const get=IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get=function(...args){
      if(this.name==='notes') window.bodyReads++;
      return get.apply(this,args);
    };
  });
  await p.reload();
  await p.locator('.search-trigger').click();
  await p.locator('.search-field input').fill('lodz');
  await p.waitForSelector('[data-search-id="74"]');
  await p.waitForSelector('.search-results[aria-busy=false]');
  assert.equal(await p.evaluate(()=>window.bodyReads),0);
  await p.locator('.search-close').click();
  await p.evaluate(async()=>{
    const api=await import('/src/notes.ts');
    await api.deleteNotes('default',new Set(['74']));
    const [old]=await api.listNotes('default',['52']);
    await api.writeNote('default',old,{...old,markdown:'Łódź'});
  });
  await p.reload();
  await p.locator('.search-trigger').click();
  await p.locator('.search-field input').fill('lodz');
  await p.waitForSelector('[data-search-id="52"]');
  assert.equal(await p.locator('.search-result').count(),1);
  assert.equal(await p.evaluate(()=>window.bodyReads),1);
  await p.context().close();
  console.log('PASS persistent index, zero unchanged bodies read, one changed body and a deletion');
}

async function dockAndToggle(browser) {
  const p=await pageFor(browser,[note(1,'Plan',':::toggle\n## Szczegóły\n\nTreść\n:::\n\n- [ ] A\n- [ ] B')],true);
  await p.setViewportSize({width:360,height:800});
  await p.locator('.tree-row .note-row').first().tap();
  const toggle=p.locator('.toggle-button');
  await toggle.waitFor();
  await p.waitForTimeout(300);
  const y=(await toggle.boundingBox()).y;
  await toggle.tap();
  await toggle.tap();
  await p.waitForTimeout(220);
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.ok(Math.abs((await toggle.boundingBox()).y-y)<1);
  await p.locator('.ProseMirror li p').last().click();
  await p.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{get:()=>480,configurable:true});
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await p.waitForSelector('.editor-dock');
  const tool=label=>p.locator('.format-bar button[aria-label="'+label+'"]');
  for(const name of ['Cofnij edycję','Pogrubienie','Lista zadań','Zmniejsz wcięcie','Zwiększ wcięcie']){
    const rect=await tool(name).boundingBox();
    assert.ok(rect.x>=0&&rect.x+rect.width<=360,name);
  }
  assert.equal(await tool('Lista zadań').getAttribute('aria-pressed'),'true');
  await tool('Styl tekstu').tap();
  await p.waitForSelector('.block-styles');
  assert.equal(await p.locator('.block-styles .heading-option').count(),8);
  assert.ok(await p.locator('.block-styles').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  await shot(p,'keyboard-tools');
  await tool('Styl tekstu').tap();
  await tool('Zwiększ wcięcie').tap();
  await p.waitForSelector('.ProseMirror ul ul');
  await tool('Cofnij edycję').tap();
  await p.waitForSelector('.ProseMirror ul ul',{state:'detached'});
  assert.equal(await p.locator('.format-bar').evaluate(el=>el.scrollLeft),0);
  await p.context().close();
  console.log('PASS toggle reversal and compact keyboard tools at 360px');
}

async function checklistGrip(browser) {
  const text = ':::checklist{hide=true}\n- [ ] A\n- [ ] B\n- [ ] C\n- [x] D\n- [ ] E\n:::';
  const p = await pageFor(browser, [note(1, 'Lista', text)]);
  const rows = p.locator('.ProseMirror .milkdown-list-item-block:visible');
  await rows.nth(3).waitFor();
  assert.equal(await rows.count(), 4);
  const a = await rows.nth(2).boundingBox(), b = await rows.nth(3).boundingBox();
  const grip = p.locator('.desktop-block-grip');
  const end = a.y + a.height;
  assert.ok(b.y > end);
  for (const x of [a.x + 48, a.x + 10, a.x - 12, a.x - 36]) {
    for (const [y, expected] of [[end - 3, a], [end + 1, a], [b.y - 1, b], [b.y + 3, b], [b.y - 1, b], [end + 1, a]]) {
      await p.mouse.move(x, y);
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(Math.abs((await grip.boundingBox()).y - expected.y) < 1, 'Grip jumped between checklist rows');
    }
  }
  await p.context().close();
  console.log('PASS checklist grip tracks visible rows over text, checkboxes and the margin');
}

async function blockDrag(browser) {
  const p = await pageFor(browser, [note(1, 'Bloki', 'A\n\nB\n\nC\n\nD')]);
  const rows = p.locator('.ProseMirror > p');
  const grip = p.locator('.desktop-block-grip');
  const selected = p.locator('.desktop-selected-block');
  const preview = p.locator('.child-layout-preview');
  const gutter = p.locator('.desktop-block-gutter');
  await rows.nth(3).waitFor();
  const margin = (await gutter.boundingBox()).x + 8;
  const rowY = async index => {
    const box = await rows.nth(index).boundingBox();
    return box.y + box.height * 0.75;
  };
  const drag = async (x, y) => {
    await p.mouse.down();
    await p.mouse.move(x, y, { steps: 12 });
    await p.mouse.up();
    await preview.waitFor({ state: 'detached' });
  };

  await rows.first().hover();
  await grip.hover();
  const handle = await grip.boundingBox();
  await drag(handle.x + handle.width / 2, await rowY(2));
  assert.equal(await selected.count(), 0, 'Dragging a grip must not sweep-select adjacent blocks');
  assert.deepEqual(await rows.allTextContents(), ['B', 'C', 'A', 'D']);

  const inner = (await rows.first().boundingBox()).x - 36;
  await p.mouse.move(inner, await rowY(2));
  await drag(margin, await rowY(0));
  assert.equal(await selected.count(), 0);
  assert.deepEqual(await rows.allTextContents(), ['B', 'A', 'C', 'D']);

  await p.mouse.move(margin, await rowY(0));
  await drag(inner, await rowY(1));
  assert.deepEqual(await selected.allTextContents(), ['B', 'A']);
  await p.mouse.move(margin, await rowY(1));
  await drag(margin, await rowY(3));
  assert.deepEqual(await rows.allTextContents(), ['C', 'D', 'B', 'A']);

  await p.mouse.click(margin, await rowY(0));
  assert.equal(await selected.count(), 0);
  await p.mouse.click(margin, await rowY(0));
  await drag(margin, await rowY(1));
  assert.deepEqual(await rows.allTextContents(), ['D', 'C', 'B', 'A']);
  await waitForStorage(p, async () => {
    const [note] = await (await import('/src/notes.ts')).listNotes('default');
    return note.markdown.trim() === 'D\n\nC\n\nB\n\nA';
  });
  await p.reload();
  await rows.nth(3).waitFor();
  assert.deepEqual(await rows.allTextContents(), ['D', 'C', 'B', 'A']);
  await p.context().close();
  console.log('PASS grip and inner margin drag, outer margin sweep, selected moves and reload');
}

async function dragLanding(browser) {
  const p=await pageFor(browser,[note(1,'Jeden'),note(2,'Dwa'),{...note(3,'Dziecko'),parentId:'1'}]);
  await p.waitForSelector('.ProseMirror');
  await p.locator('.tree-branch-button').first().click();
  const row = id => p.locator('.tree-row[data-note-id="'+id+'"] .note-row');
  const start = await row(2).boundingBox(), end = await row(1).boundingBox();
  await p.evaluate(()=>{
    window.landed=false;
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(frames, opts){
      if(opts.duration===170 && this.querySelector('.drag-preview')) window.landed=true;
      return animate.call(this,frames,opts);
    };
  });
  await p.mouse.move(start.x+70,start.y+start.height/2);
  await p.mouse.down();
  await p.mouse.move(start.x+96,start.y+start.height/2,{steps:5});
  await p.waitForSelector('.drag-preview');
  await p.mouse.move(end.x+90,end.y+end.height/2,{steps:6});
  await p.waitForSelector('.drop-inside[data-over=true]');
  await p.mouse.up();
  await waitForStorage(p,async()=> (await (await import('/src/notes.ts')).listNotes('default',['2']))[0].parentId==='1');
  await p.waitForFunction(()=>window.landed);
  await p.waitForSelector('.drag-preview',{state:'detached'});
  assert.equal(await row(2).count(),0);
  await p.locator('.tree-branch-button').first().click();
  await row(2).focus();
  await p.keyboard.press('Space');
  await p.waitForSelector('.drag-preview');
  // dnd-kit attaches the keyboard listener in a timer after Space starts the drag.
  await p.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));
  await p.keyboard.press('Escape');
  await p.waitForSelector('.drag-preview',{state:'detached'});
  assert.ok(await row(2).evaluate(e=>e===document.activeElement));
  await p.context().close();
  console.log('PASS landing into a collapsed branch and keyboard cancellation');
}

async function editingDurability(browser) {
  const text=Array.from({length:350},(_,i)=>'Linia '+i).join('\n\n');
  const p=await pageFor(browser,[note(1,'Długi dokument',text),note(2,'Inny')]);
  const last=p.locator('.ProseMirror p').last();
  await last.click();
  await p.keyboard.press('End');
  await p.keyboard.insertText(' w Łodzi');
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await saved(p);
  assert.match((await read(p))[0].markdown,/349 w Łodzi/);
  await p.keyboard.insertText(' jeszcze');
  await p.locator('.tree-row[data-note-id="2"] .note-row').click();
  await p.waitForFunction(()=>document.querySelector('.ProseMirror')?.textContent==='Original');
  assert.match((await read(p))[0].markdown,/349 w Łodzi jeszcze/);
  await p.context().close();
  console.log('PASS last input persisted on background and navigation in 350 paragraphs');
}

async function run(){
  const files = require('node:fs').readdirSync(__dirname).filter(file => file.endsWith('.browser.cjs')).sort();
  const scenarios = new Map([
    editorInput, deliberateTouch, newTitle, checklistGrip, blockDrag, dragLanding, editingDurability, journey,
    warmIndex, dockAndToggle, concurrentEdits, mobileSearch, databaseViews, tabPositions, localSync,
    failureRecovery, styling, largeLibrary, filteredTasks, migrationRetry,
  ].map(test => [test.name, test]));
  for (const file of files) {
    const name = file.slice(0, -'.browser.cjs'.length);
    assert.ok(!scenarios.has(name), 'Duplicate browser scenario ' + name);
    scenarios.set(name, browser => require('./' + file)({ browser, pageFor, note, db, read, shot, saved, waitForStorage }));
  }
  const filters = process.argv.slice(2);
  for (const name of filters) assert.ok(scenarios.has(name), 'Unknown browser scenario ' + name);
  const {createServer}=await import('vite');
  const server=await createServer({server:{hmr:false,watch:null,host:'127.0.0.1',port:5188,strictPort:false},logLevel:'error'});
  let browser;
  try {
    await server.listen();
    origin=server.resolvedUrls.local[0];
    browser=await chromium.launch({executablePath:process.env.NOTES_CHROME,headless:true});
    for (const [name, test] of scenarios) {
      if (filters.length && !filters.includes(name)) continue;
      try { await test(browser); }
      catch(error) {
        console.error(name,error);
        const page=browser.contexts().at(-1)?.pages().at(-1);
        if(page) await shot(page,'failure-'+name).catch(()=>{});
        process.exitCode=1;
      }
    }
  }
  finally { await browser?.close(); await server.close(); }
}
run().catch(e=>{ console.error(e); process.exitCode=1; });

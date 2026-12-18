const assert = require('node:assert/strict');

module.exports = async ({browser,pageFor,note,read,waitForStorage,shot}) => {
  const special = { ...note(2,'Duplicate','In the database'), icon:'⭐', font:'mono', parentId:'1',
    databaseData:JSON.stringify({values:{cost:12}}),coverData:JSON.stringify({type:'test'}) };
  const page = await pageFor(browser,[note(1,'Project','Initial'),special,note(3,'Duplicate','Other'),
    {...note(4,'CON','Archive'),archivedAt:10}]);
  await page.locator('.ProseMirror').waitFor();
  await page.evaluate(()=>{
    window.showDirectoryPicker = () => navigator.storage.getDirectory();
  });
  const button = page.locator('.notebook-row .note-row');
  await button.click();
  const panel = page.locator('.markdown-folder');
  await panel.waitFor();
  await shot(page,'markdown-setup');
  await panel.locator('.db-action').click();
  const refresh = panel.getByRole('button',{name:'Synchronizuj pliki'});
  await refresh.waitFor();
  await panel.locator('[role=status]').waitFor({state:'detached'});
  assert.equal(await panel.innerText(),'Lokalny folder Markdown');
  await shot(page,'markdown-connected');
  await page.keyboard.press('Escape');
  const files = await page.evaluate(async () => {
    const root=await navigator.storage.getDirectory();
    const [name]=await Array.fromAsync(root.keys());
    const dir=await root.getDirectoryHandle(name);
    window.testDir=dir;
    const branch=await dir.getDirectoryHandle('Project');
    window.readFile=async path=>(await (await branch.getFileHandle(path)).getFile()).text();
    window.writeFile=async (path,raw)=>{
      const target=path==='New.md' ? dir : branch;
      const w=await (await target.getFileHandle(path,{create:true})).createWritable();
      await w.write(raw);
      await w.close();
    };
    const names=async folder=>(await Array.fromAsync(folder.keys())).filter(n=>n.endsWith('.md')).sort();
    return [await names(dir),await names(branch)];
  });
  assert.deepEqual(files,[['Duplicate.md','_CON.md'],['Duplicate.md','Project.md']]);
  await page.evaluate(async()=>{
    await window.writeFile('Project.md',(await window.readFile('Project.md')).replace('Initial','External edit'));
    await window.writeFile('Duplicate.md',(await window.readFile('Duplicate.md')).replace('In the database','Updated'));
    await window.writeFile('New.md','New from outside');
    window.dispatchEvent(new Event('focus'));
  });
  await page.locator('.ProseMirror').getByText('External edit').waitFor();
  await waitForStorage(page,async()=> (await (await import('/src/notes.ts')).listNotes('default')).length===5);
  const updated=(await read(page)).find(n=>n.id==='2');
  assert.equal(updated.markdown,'Updated');
  for(const field of ['icon','font','parentId','databaseData','coverData']) assert.equal(updated[field],special[field]);
  await page.locator('.ProseMirror').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' from Notes');
  await waitForStorage(page,async()=> (await window.readFile('Project.md')).includes('from Notes'));
  await page.evaluate(async()=>{
    const api=await import('/src/notes.ts');
    await navigator.locks.request('notes-markdown-folder',async()=>{
      await window.writeFile('Project.md',(await window.readFile('Project.md')).replace(/External edit.*/,'External conflict'));
      await api.changeMarkdown('default','1',n=>({...n,markdown:'Local conflict'}));
      await window.testDir.removeEntry('_CON.md');
      await api.deleteNotes('default',new Set(['3']));
    });
    window.dispatchEvent(new Event('focus'));
  });
  await waitForStorage(page,async()=> (await (await import('/src/notes.ts')).listNotes('default',['1']))[0].markdown.trim()==='External conflict');
  assert.ok((await read(page)).some(n=>n.id!=='1' && n.markdown==='Local conflict'));
  await waitForStorage(page,async()=>{
    const names=await Array.fromAsync(window.testDir.keys());
    return names.includes('_CON.md') && !names.includes('Duplicate.md');
  });
  await page.evaluate(async()=>{
    await window.writeFile('Project.md',(await window.readFile('Project.md')).replace('External conflict','Reopened'));
  });
  await page.reload();
  await page.locator('.ProseMirror').getByText('Reopened').waitFor();
  assert.equal((await read(page)).length,5);
  await page.setViewportSize({width:360,height:740});
  await page.locator('.notes-layout:not([data-desktop]) .back-button').first().click();
  await button.click();
  await refresh.waitFor();
  await panel.locator('[role=status]').waitFor({state:'detached'});
  assert.equal(await panel.innerText(),'Lokalny folder Markdown');
  await shot(page,'markdown-narrow');
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await panel.locator('button').last().click();
  await panel.locator('.db-action').waitFor();
  assert.ok(await page.evaluate(async()=>!(await (await import('/src/folderAccess.ts')).openFolder())));
  // Exercise the same delta protocol used by another phone, without any real notebook.
  const {openStore}=await import('../server/store.mjs');
  const db=openStore(':memory:','remote');
  await page.route('**/api/sync*',route=>{
    const req=route.request();
    if(req.method()==='GET') return route.fulfill({json:{databaseProtocol:2,coverProtocol:1,deltaProtocol:1}});
    const result=db.sync(req.postDataJSON(),true,true,true);
    return result ? route.fulfill({json:result}) : route.fulfill({status:204});
  });
  const result=await page.evaluate(async sample=>{
    const {sync}=await import('/src/sync.ts');
    const api=await import('/src/notes.ts');
    const {registryKey}=await import('/src/notebooks.ts');
    const {browserFolder}=await import('/src/folderAccess.ts');
    const {syncFolder}=await import('/src/markdownFolder.ts');
    const connection={server:location.origin,token:'fake',workspace:'remote'};
    const book={id:'a',name:'Team',connection};
    const other={id:'b',name:'Team',connection};
    localStorage.setItem(registryKey,JSON.stringify({activeId:'a',notebooks:[book,other]}));
    await api.initializeNotebook('a',[sample]);
    const poll=id=>sync(id,connection,()=>{},()=>null);
    const root=await navigator.storage.getDirectory();
    await root.getDirectoryHandle('Team',{create:true});
    const folder=browserFolder(root);
    const scan=()=>syncFolder(folder,book,true);
    await poll('a');
    await scan();
    const dir='Team (2)';
    const file=await folder.read(dir,'Shared.md');
    await folder.replace(dir,'Shared.md',file,file.replace('Initial','Edited offline'));
    await scan();
    await poll('a');
    await poll('b');
    const [remote]=await api.listNotes('b',['7']);
    await api.changeMarkdown('b','7',n=>({...n,title:'Updated',markdown:'Edited on phone'}));
    await poll('b');
    await poll('a');
    await scan();
    const updated=await folder.read(dir,'Updated.md');
    let rejected=false;
    try{await folder.replace(dir,'Updated.md',file,'Stale write');}catch{rejected=true;}
    await folder.replace(dir,'Updated.md',updated,'');
    const empty=await scan();
    const [current]=await api.listNotes('a',['7']);
    return [remote.markdown,updated.endsWith('Edited on phone'),(await folder.list('Team')).length,
      rejected,empty.errors,current.markdown];
  },note(7,'Shared','Initial'));
  assert.deepEqual(result,['Edited offline',true,0,true,1,'Edited on phone']);
  db.close();
  console.log('PASS Markdown to remote and back, unrelated folder, title rename, interrupted write and stale write protection');
  await page.context().close();
  console.log('PASS folder setup, two-way editor changes, metadata, offline files, collision, conflict, deletion, restart and disconnect');
};

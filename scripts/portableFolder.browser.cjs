const assert = require('node:assert/strict');

module.exports = async ({browser,pageFor,note,waitForStorage}) => {
  const page = await pageFor(browser,[note(1)]);
  await page.locator('.ProseMirror').waitFor();
  const result = await page.evaluate(async () => {
    const api = await import('/src/notes.ts');
    const {setCellValue} = await import('/src/databaseModel.ts');
    const {syncFolder} = await import('/src/markdownFolder.ts');
    const {browserFolder} = await import('/src/folderAccess.ts');
    const {readPortableFolder} = await import('/src/portableFolder.ts');
    const {attachLocalFile} = await import('/src/attachments.ts');
    const {fileReference} = await import('/src/mediaFiles.ts');
    const handle = await navigator.storage.getDirectory();
    const root = browserFolder(handle);
    const book = {id:'sample-calendar', name:'Sample'};
    const properties = [
      {id:'date',name:'Data',type:'date'}, {id:'done',name:'Done',type:'checkbox'},
      {id:'media',name:'Medium',type:'tags',options:[{id:'letter',label:'Email',color:'blue'},{id:'net',label:'Web',color:'green'}]},
      {id:'comments',name:'Uwagi',type:'text'}, {id:'cost',name:'Cost',type:'currency',currency:'EUR'},
      {id:'total',name:'Total',type:'number',formula:{operator:'*',left:{field:'cost'},right:2,roundUp:true,decimalPlaces:2}},
    ];
    const views = ['calendar','table','gallery','list'].map(type => ({type,id:type,name:type,dateId:'date',
      columns:properties.map(p => ({id:p.id,hidden:p.id==='comments',width:100})), filterJoin:'all',
      filters:[{id:'a',property:'date',op:'filled',value:null}],sorts:[{id:'b',property:'date',direction:'asc'}]}));
    const parent = {id:'parent',title:'Schedule',markdown:'',parentId:null,position:1,icon:'📆',font:'sans',updatedAt:10,
      archivedAt:null,databaseData:JSON.stringify({config:{enabled:true,properties,views}})};
    const row = {...parent,id:'row',parentId:parent.id,title:'Post',position:11,icon:'📂',font:'mono',
      coverData:JSON.stringify({kind:'upload',image:'data:image/webp;base64,AAAA',x:10,y:15}),
      databaseData:JSON.stringify({values:{date:'2027-01-05',done:false,media:['letter'],comments:'Line 1\n---\nLine 2',cost:2.55}})};
    const file = await attachLocalFile(book.id,new File(['abc'],'a.txt',{type:'text/plain'}));
    const other = {...row,id:'older',position:14,title:'Older',archivedAt:4,
      markdown:'[a.txt]('+fileReference(file)+')\n\n![Shot](data:image/webp;base64,YWJj)',
      databaseData:JSON.stringify({...JSON.parse(row.databaseData),files:[file]})};
    await api.initializeNotebook(book.id,[parent,row,other]);
    const scan = async (provider=root,full=true) => {
      const report = await syncFolder(provider,book,full);
      if (report.errors || report.conflicts) throw Error(JSON.stringify(report));
    };
    const dir = 'Sample/Schedule';
    const get = async id => (await api.listNotes(book.id,[id]))[0];
    const raw = () => root.read(dir,'Post.md');
    const {assets,...legacy} = root;
    await scan(legacy);
    await scan(legacy);
    const original = await raw();
    await scan(root,false);
    const before = await raw();
    const migrated = !original.includes('Data:') && before.includes('Data: 2027-01-05\nDone: false\nMedium: ["Email"]') &&
      !before.includes('Total:') && before.includes('Cost: 2.55');
    await api.reviseDatabaseNote(book.id,row.id,n => setCellValue(n,properties[0],'2027-01-06'));
    await root.replace(dir,'Post.md',before,before.replace('Done: false','Done: true').replace('["Email"]','[Web]')+'Edited offline');
    await scan();
    const after = await raw();
    const current = await get(row.id);
    const values = JSON.parse(current.databaseData).values;
    const merged = values.done && values.media[0]==='net' && values.date==='2027-01-06' &&
      current.markdown==='Edited offline' && after.includes('Data: 2027-01-06');
    const invalid = after.replace('2027-01-06','2027-02-31');
    await root.replace(dir,'Post.md',after,invalid);
    const rejected = (await syncFolder(root,book,true)).errors===1 && await raw()===invalid &&
      (await get(row.id)).databaseData===current.databaseData;
    await root.replace(dir,'Post.md',invalid,after.replace('2027-01-06','2027-01-10T09:30'));
    await root.replace(dir,'New.md',null,'---\nData: 2027-01-08\nDone: true\n---\nNew text');
    await scan();
    await scan();
    const updated = await get(row.id);
    const added = (await api.listNotes(book.id)).find(n=>n.title==='New');
    const edited = JSON.parse(updated.databaseData).values.date==='2027-01-10T09:30' &&
      added.parentId===parent.id && JSON.parse(added.databaseData).values.date==='2027-01-08';
    const folder = await handle.getDirectoryHandle(book.name);
    const selected = browserFolder(folder);
    const local = await readPortableFolder(selected);
    const restored = local.notes.find(n => n.id===row.id);
    const archived = local.notes.find(n => n.id===other.id);
    const preserved = ['databaseData','icon','font','parentId','position','archivedAt','coverData','markdown','updatedAt'].every(
      k=>restored[k]===updated[k] && archived[k]===other[k]) && local.notes.find(n=>n.id===parent.id).databaseData===parent.databaseData;
    const copies = (await root.list('Sample/.assets')).length===3 && local.attachments[0].data==='YWJj';
    const damaged = {...selected,assets:{...assets,read:async()=>new Blob(['bad'])}};
    const refused = await readPortableFolder(damaged).then(()=>false,()=>true);
    const child = browserFolder(await folder.getDirectoryHandle('Schedule'));
    const wrongFolder = await readPortableFolder(child).then(()=>false,()=>true);
    const savedManifest = await root.read(dir,'.notes.json');
    await root.replace(dir,'.notes.json',savedManifest,'{}');
    const protectedFile = await syncFolder(root,book,true).then(()=>false,()=>true) && await root.read(dir,'.notes.json')==='{}';
    await root.replace(dir,'.notes.json','{}',savedManifest);
    const oldIndex = await root.read('Sample','.notes.json');
    const last = await raw();
    await root.replace(dir,'Post.md',last,last.replace('2027-01-10T09:30','2027-01-11'));
    window.showDirectoryPicker = async () => folder;
    // Change a column and option label in Notes while the file contains the old labels.
    const options = [{id:'letter',label:'Email',color:'blue'},{id:'net',label:'Online',color:'green'}];
    const renamed = properties.map(p=>p.id==='media' ? {...p,options,name:'Channel'} : p);
    await api.reviseDatabaseNote(book.id,parent.id,n=>({...n,databaseData:JSON.stringify({config:{enabled:true,properties:renamed,views}})}));
    await scan();
    const labels = (await raw()).includes('Channel: ["Online"]') && JSON.parse((await get(row.id)).databaseData).values.media[0]==='net';
    const incomplete = {...selected,read:(path,name)=>path ? selected.read(path,name) : Promise.resolve(oldIndex)};
    const mixed = await readPortableFolder(incomplete).then(()=>false,()=>true);
    const now = await raw();
    await api.reviseDatabaseNote(book.id,row.id,n=>setCellValue(n,properties[0],'2027-01-12'));
    await root.replace(dir,'Post.md',now,now.replace('2027-01-11','2027-01-13'));
    const conflict = await syncFolder(root,book,true);
    await scan();
    const recovery = (await api.listNotes(book.id)).find(n=>n.title.startsWith('Post ('));
    const recovered = conflict.conflicts===1 && recovery.parentId===parent.id &&
      JSON.parse(recovery.databaseData).values.date==='2027-01-12' && JSON.parse((await get(row.id)).databaseData).values.date==='2027-01-13';
    const synced = await raw();
    await root.replace(dir,'Post.md',synced,synced.replace('2027-01-13','2027-01-14'));
    return {migrated, merged, rejected, edited, preserved, copies, refused, wrongFolder, protectedFile, labels, mixed, recovered};
  });
  assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
  await page.locator('.notebook-row .note-row').click();
  const open = page.getByRole('button',{name:'Importuj',exact:true});
  await open.click();
  await page.getByRole('button',{name:'Folder Markdown',exact:true}).click();
  await page.locator('input[value="Sample"]').waitFor();
  await open.click();
  await waitForStorage(page, async () => (await import('/src/notebooks.ts')).readRegistry().activeId?.startsWith('local-'));
  const restored = await page.evaluate(async () => {
    const {activeId} = (await import('/src/notebooks.ts')).readRegistry();
    const notes = await (await import('/src/notes.ts')).listNotes(activeId);
    const {attachmentBlob,noteAttachments} = await import('/src/attachments.ts');
    const [file] = noteAttachments(notes.find(n=>n.id==='older'));
    return [notes.length,JSON.parse(notes.find(n=>n.id==='row').databaseData).values.date,
      await (await attachmentBlob(activeId,file)).text()];
  });
  assert.deepEqual(restored,[5,'2027-01-14','abc']);
  await page.context().close();
  console.log('PASS folder upgrade, calendar metadata, two-way fields, invalid dates, local restore and attachment integrity');
};

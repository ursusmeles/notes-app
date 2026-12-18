const assert = require('node:assert/strict');

module.exports = async ({browser,pageFor,note}) => {
  const page = await pageFor(browser,[note(1)]);
  const sample = [note(1,'Projects'), {...note(2,'Client'),databaseData:'{"values":{"cost":12}}',icon:'⭐'},
    note(3,'Team'),note(4,'Member'),note(5,'Brief'),note(6,'Archive'),note(7,'Client')];
  const result = await page.evaluate(async sample => {
    const api = await import('/src/notes.ts');
    const {browserFolder,folderState} = await import('/src/folderAccess.ts');
    const {syncFolder} = await import('/src/markdownFolder.ts');
    const book = {id:'tree',name:'Notebook'};
    const root = browserFolder(await navigator.storage.getDirectory());
    const scan = async (provider=root, full=false) => {
      const report = await syncFolder(provider,book,full);
      if (report.errors || report.conflicts) throw new Error('Unexpected scan errors '+JSON.stringify(report));
      return report.changed;
    };
    const dir = path => book.name + (path ? '/'+path : '');
    const read = (path,name) => root.read(dir(path),name);
    const list = async path => (await root.list(dir(path))).map(f=>f.name).filter(n=>!n.startsWith('.')).sort();
    const move = async (from,to,name) => {
      const raw = await read(from,name);
      await root.replace(dir(to),name,null,raw);
      await root.replace(dir(from),name,raw,null);
    };
    const layout = async parents => {
      const old = await api.listNotes(book.id);
      await api.writeNoteLayout(book.id,old,old.map(n=>n.id in parents ? {...n,parentId:parents[n.id]} : n));
    };
    const get = async id => (await api.listNotes(book.id,[id]))[0];
    await api.initializeNotebook(book.id,sample);
    await scan();
    await scan();
    // Simulate the checkpoint written by a flat-file client before upgrade.
    const marker = (await root.list(dir(''))).find(f=>f.name.startsWith('.notes-')).name;
    const key = marker.slice(7,-5)+'/'+JSON.parse(await read('',marker)).instance;
    const old = await folderState(key);
    await folderState(key,old.map(({parentId,...entry})=>entry));
    await layout({'2':'1','4':'3','5':'2','7':'1'});
    const raw = await read('','Brief.md');
    const edited = raw.replace('Original','Edited offline').replaceAll('\n','\r\n');
    await root.replace(dir(''),'Brief.md',raw,edited);
    await root.list(dir('Archive'),true);
    await root.replace(dir('Archive'),'Private.md',null,'Unrelated');
    // Simulate closing the app just after the destination was written.
    let stopped = false;
    const interrupted = await syncFolder({...root, async replace(d,n,expected,data) {
      if (data===null && n.endsWith('.md')) { stopped=true; throw new Error('Interrupted'); }
      return root.replace(d,n,expected,data);
    }},book);
    if (!stopped || interrupted.errors!==1) throw new Error('Expected interrupted move');
    await scan();
    await scan();
    const migration = [await list(''),await list('Projects'),await list('Projects/Client'),
      (await get('5')).markdown,(await read('Projects/Client','Brief.md'))===edited,
      (await api.listNotes(book.id)).length,await read('Archive','Private.md')];

    // Move a leaf and add a plain file inside a managed branch.
    await move('Projects/Client','Team','Brief.md');
    await root.replace(dir('Team'),'Design.md',null,'Draft');
    await scan();
    const imported = (await api.listNotes(book.id)).find(n=>n.title==='Design');
    const leaf = [(await get('5')).parentId,imported.parentId,await list('Projects')];
    // The existing sibling already owns Client.md when the branch collapses.
    await move('Projects','Team','Client (2).md');
    await scan();
    const client = await get('2');
    const metadata = [client.parentId,client.databaseData,client.icon];
    // Layout-only app moves must work on a fast scan even with unchanged timestamps.
    await scan();
    await layout({'5':'2','2':'1'});
    await scan();
    const app = [await list('Projects/Client'),await list('Team')];
    // Move a complete branch with its marker, then move one file to the root.
    await root.list(dir('Team/Client'),true);
    for (const {name} of await root.list(dir('Projects/Client'))) await move('Projects/Client','Team/Client',name);
    await root.removeEmpty(dir('Projects/Client'));
    await scan();
    const branch = [(await get('2')).parentId,(await get('5')).parentId];
    await move('Team/Client','','Brief.md');
    await scan();
    const top = [(await get('5')).parentId,await list('Team')];

    // Parent rename, collision with a foreign directory and cycle protection.
    await layout({'5':'2','4':'6'});
    await api.changeMarkdown(book.id,'3',n=>({...n,title:'Studio'}));
    await scan();
    await scan();
    const renamed = [await list(''),await list('Studio/Client'),await list('Archive (2)')];
    await move('Studio','Studio/Client','Studio.md');
    const cycle = await syncFolder(root,book,true);
    const blocked = [cycle.errors,(await get('3')).parentId];
    await move('Studio/Client','Studio','Studio.md');
    const stable = await scan({...root,async replace(){throw new Error('Unexpected rewrite');}},true);

    // Edit the original between the copy and removal. Recovery must keep it.
    await layout({'4':'1'});
    const interruptedEdit = await syncFolder({...root,async replace(d,n,expected,data) {
      if (data===null && n==='Member.md') await root.replace(d,n,expected,expected+' during copy');
      return root.replace(d,n,expected,data);
    }},book);
    await scan();
    await scan();
    const retry = [interruptedEdit.errors,(await get('4')).markdown,
      (await read('Projects','Member.md')).endsWith(' during copy'),(await api.listNotes(book.id)).length];
    return {migration,leaf,metadata,app,branch,top,renamed,blocked,stable,retry};
  },sample);
  assert.deepEqual(result.migration,[['Archive','Archive.md','Projects','Team'],
    ['Client','Client.md','Projects.md'],['Brief.md','Client.md'],'Edited offline',true,7,'Unrelated']);
  assert.deepEqual(result.leaf,['3','3',['Client (2).md','Client.md','Projects.md']]);
  assert.deepEqual(result.metadata,['3',sample[1].databaseData,'⭐']);
  assert.deepEqual(result.app,[['Brief.md','Client.md'],['Design.md','Member.md','Team.md']]);
  assert.deepEqual(result.branch,['3','2']);
  assert.deepEqual(result.top,[null,['Client.md','Design.md','Member.md','Team.md']]);
  assert.deepEqual(result.renamed,[['Archive','Archive (2)','Projects','Studio'],['Brief.md','Client.md'],['Archive (2).md','Member.md']]);
  assert.deepEqual(result.blocked,[1,null]);
  assert.equal(result.stable,false);
  assert.deepEqual(result.retry,[1,'Original during copy',true,8]);
  await page.context().close();
  console.log('PASS flat upgrade, verified retry, nested files, moves in both directions, database metadata, collisions and cycles');
};

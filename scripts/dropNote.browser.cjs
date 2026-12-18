const assert = require('node:assert/strict');

module.exports = async ({browser,pageFor,note,read,waitForStorage}) => {
  const page = await pageFor(browser,[
    note(1,'Source','- [ ] Keep\n- [x] Move task\n\nFirst\n\nSecond\n\nLast'),
    {...note(2,'Child','Intro\n\n* [ ] Existing'),parentId:'1'},
    note(3,'Other','At the top'),
    note(4,'Locked','Untouched'),
  ]);
  const child = page.locator('.child-link[data-note-open-id="2"]');
  const sidebar = id => page.locator('#notes-sidebar .tree-row[data-note-id="'+id+'"]');
  const rows = page.locator('.ProseMirror > p');
  const centre = async locator => {
    const b = await locator.boundingBox();
    return {x:b.x+b.width/2,y:b.y+b.height/2};
  };
  async function move(from, to) {
    await from.hover();
    await page.locator('.desktop-block-grip').hover();
    await page.mouse.down();
    const point = await centre(to);
    await page.mouse.move(point.x,point.y,{steps:14});
    await page.waitForSelector('[data-content-drop]');
    await page.mouse.up();
    await page.locator('.child-layout-preview').waitFor({state:'detached'});
    assert.equal(await page.locator('[data-content-drop]').count(),0);
  }
  await child.waitFor();
  await rows.nth(2).waitFor();
  await move(page.locator('.ProseMirror li').filter({hasText:'Move task'}),child);
  await waitForStorage(page,async()=>!(await (await import('/src/notes.ts')).listNotes('default',['1']))[0].markdown.includes('Move task'));
  const childBody=(await read(page)).find(n=>n.id==='2').markdown;
  assert.match(childBody,/\* \[ \] Existing\n\* \[x\] Move task/i);
  const x = (await page.locator('.desktop-block-gutter').boundingBox()).x + 5;
  await page.mouse.move(x,(await centre(rows.first())).y);
  await page.mouse.down();
  await page.mouse.move(x,(await centre(rows.nth(1))).y,{steps:8});
  await page.mouse.up();
  assert.equal(await page.locator('.desktop-selected-block').count(),2);
  await move(rows.first(),sidebar(3));
  await waitForStorage(page,async()=>!(await (await import('/src/notes.ts')).listNotes('default',['1']))[0].markdown.includes('Second'));
  assert.equal((await read(page)).find(n=>n.id==='3').markdown.trim(),'At the top\n\nFirst\n\nSecond');
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,...args) {
      if(this.name==='notes' && value.id==='4') { this.transaction.abort(); throw new Error('test write failure'); }
      return put.call(this,value,...args);
    };
  });
  await move(rows.first(),sidebar(4));
  await page.reload();
  await page.locator('.ProseMirror').getByText('Last').waitFor();
  assert.equal((await read(page)).find(n=>n.id==='4').markdown,'Untouched');
  const append = await page.evaluate(async () => {
    const {appendBlocks} = await import('/src/appendBlocks.ts');
    return [appendBlocks('3. Third','1. Fourth\n2. Fifth'),appendBlocks('- Tip','* Next'),
      appendBlocks('> - [ ] Inside quote','- [x] Outside'),appendBlocks('- Tip','- [ ] Task')];
  });
  assert.deepEqual(append,['3. Third\n4. Fourth\n5. Fifth','- Tip\n- Next','> - [ ] Inside quote\n\n- [x] Outside','- Tip\n\n- [ ] Task']);
  await page.context().close();
  console.log('PASS nested checklist append, sidebar range drop, failed destination, bullet and numbered continuations');
};

const assert=require('node:assert/strict');

module.exports=async({browser,pageFor,note,shot,waitForStorage})=>{
  const sample = [
    '## Do druku',
    'Próbki papieru odebrać @26.03.2027, do końca dnia.',
    '- [ ] Wybrać oprawę @27.03.2027 18:30\n- [ ] Złożyć zamówienie @28.03.2027 23:45',
    '> [!CALLOUT blue]\n>\n> Pierwsza korekta @2027-03-29 12:00',
    '### Odbiór @02.04.2027',
    'Potwierdzenie na studio@example.test',
    'Termin',
  ].join('\n\n');
  for(const mobile of [false,true]) {
    const p=await pageFor(browser,[note(1,'Album',sample)],mobile);
    const stamp=await p.evaluate(()=>new Date(2027,2,26,23,59,20).getTime());
    await p.clock.install({time:stamp});
    await p.reload();
    if(mobile) await p.locator('.tree-row .note-row').first().tap();
    const editor=p.locator('.ProseMirror');
    const due=editor.locator('.date-mention');
    await due.first().waitFor();
    const status=()=>due.evaluateAll(nodes=>nodes.map(el=>el.dataset.due));
    assert.deepEqual(await status(),['soon','soon','future','future','future']);
    await p.clock.fastForward(45000);
    assert.deepEqual(await status(),['past','soon','soon','future','future']);
    const end=await p.evaluate(()=>new Date(2027,2,27,18,30).getTime()-Date.now());
    await p.clock.fastForward(end+10);
    assert.deepEqual(await status(),['past','past','soon','future','future']);
    await shot(p,mobile?'dates-mobile':'dates-desktop');
    const last=editor.locator('p').last();
    await last.click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' @');
    const choice=p.locator('.date-suggestion');
    await choice.waitFor();
    if(mobile) await choice.tap();
    else await p.keyboard.press('Enter');
    const dialog=p.locator('.mention-dialog');
    await dialog.locator('[type=date]').fill('2027-03-28');
    await dialog.locator('[type=time]').fill('22:45');
    await dialog.getByText('Zapisz').click();
    const next=last.locator('.date-mention');
    await next.waitFor();
    assert.equal(await next.innerText(),'@28.03.2027 22:45');
    assert.equal(await next.getAttribute('data-due'),'soon');
    await p.waitForFunction(()=>document.activeElement?.classList.contains('ProseMirror'));
    await p.keyboard.press('Home');
    await p.keyboard.insertText('Plan. ');
    assert.match(await last.innerText(),/^Plan\. /);
    await next.click();
    await dialog.locator('[type=date]').fill('2027-04-04');
    await dialog.getByText('Zapisz').click();
    assert.equal(await next.getAttribute('data-due'),'future');
    await waitForStorage(p,async()=>(await (await import('/src/notes.ts')).listNotes('default'))[0].markdown.includes('@04.04.2027'));
    await p.reload();
    if(mobile) await p.locator('.tree-row .note-row').first().tap();
    await next.waitFor();
    assert.equal(await next.innerText(),'@04.04.2027 22:45');
    await last.click({position:{x:1,y:5}});
    await p.keyboard.press('End');
    await p.keyboard.insertText(' @31.02.2027 @2027-03-28 25:00 Test');
    assert.equal(await last.locator('.date-mention').count(),1);
    await p.context().close();
  }
  console.log('PASS plain text dates, previous local midnight and overdue transitions, picker, edits and reload on desktop and phone');
};

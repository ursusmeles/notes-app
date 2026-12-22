const assert = require('node:assert/strict');

module.exports = async function typing({browser,pageFor,note,read,saved,shot}) {
  const page = await pageFor(browser, [note(1,'Próba',[
    'Wyspa **Wolin**', 'Strona', '- [ ] Bilety\n- [x] Mapa', '~~~\na\nb\n~~~', 'Koniec',
  ].join('\n\n'))]);
  const editor = page.locator('.ProseMirror');
  for (const field of [editor, page.locator('.note-title')]) {
    assert.equal(await field.evaluate(e => e.spellcheck),false);
    assert.equal(await field.getAttribute('autocorrect'),'off');
  }
  const paragraphs = editor.locator(':scope > p');
  const first = paragraphs.first(), last = paragraphs.last();
  const key = command => page.keyboard.press(command);
  const type = text => page.keyboard.type(text);
  const selected = () => page.evaluate(() => getSelection().toString());
  for (const copy of [true,false]) {
    await first.click();
    await key('Control+l');
    await editor.evaluate((e,altKey) => {
      const blocks = e.querySelectorAll(':scope > p');
      const dataTransfer = new DataTransfer();
      function send(target,type) {
        const {left,top} = target.getBoundingClientRect();
        target.dispatchEvent(new DragEvent(type, {clientX:left+2,clientY:top+10,dataTransfer,altKey,
          bubbles:true,cancelable:true}));
      }
      send(blocks[0],'dragstart');
      send(blocks[1],'drop');
      send(blocks[0],'dragend');
    },copy);
    assert.equal(await first.textContent(),copy ? 'Wyspa Wolin' : '');
    assert.equal(await paragraphs.nth(1).textContent(),'Wyspa WolinStrona');
    await key('Control+z');
    assert.equal(await paragraphs.nth(1).textContent(),'Strona');
  }
  await first.click();
  await key('Control+l');
  assert.equal(await selected(), 'Wyspa Wolin');
  await type('(');
  assert.equal(await first.textContent(), '(Wyspa Wolin)');
  assert.equal(await first.locator('strong').innerText(),'Wolin');
  assert.equal(await selected(),'Wyspa Wolin');
  await type('"');
  assert.equal(await first.textContent(), '(„Wyspa Wolin”)');
  await key('Control+z');
  assert.equal(await first.textContent(), '(Wyspa Wolin)');

  await paragraphs.nth(1).click();
  await key('Control+a');
  await editor.evaluate(e => {
    const data = new DataTransfer();
    data.setData('text/plain','https://example.test/plan');
    e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  assert.equal(await editor.locator('a[href="https://example.test/plan"]').innerText(),'Strona');

  const items = editor.locator('li.list-item');
  await items.first().locator('p').click();
  await key('Control+Enter');
  assert.equal(await editor.locator('.label.checked').count(),2);
  await key('Control+Shift+Enter');
  await type('Aparat');
  assert.deepEqual(await items.locator('p').allTextContents(),['Aparat','Bilety','Mapa']);
  assert.equal(await items.first().locator('.label.unchecked').count(),1);

  const code = editor.locator('.note-code-block');
  await last.click();
  await key('End');
  const shortcuts = ['->','<-','<->','=>','<=>','-->','<--','>=','<=','!=','~=','+/-','...','(c)','(r)','(tm)'];
  const symbols = '→ ← ↔ ⇒ ⇔ ⟶ ⟵ ≥ ≤ ≠ ≈ ± … © ® ™';
  await key('Enter');
  await type(shortcuts.join(' '));
  assert.equal(await last.textContent(),symbols);
  await key('Enter');
  for (const [i, shortcut] of shortcuts.entries()) {
    await type(shortcut);
    assert.equal(await last.textContent(),symbols.split(' ')[i],shortcut);
    await key('Backspace');
    assert.equal(await last.textContent(),shortcut);
    await key('Control+l');
    await key('Delete');
  }
  await type('1/2 1/4 3/4 << >>');
  assert.equal(await last.textContent(),'1/2 1/4 3/4 << >>');
  await key('Enter');
  await editor.evaluate((e,text) => {
    const data = new DataTransfer();
    data.setData('text/plain',text);
    e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },'Test -> ... (tm) ←');
  await type('>');
  assert.equal(await last.textContent(),'Test -> ... (tm) ←>');
  await key('Enter');
  await type('Koniec w "domu" -- test - plan');
  assert.equal(await last.textContent(),'Koniec w\u00a0„domu” — test – plan');
  await key('Enter');
  await type('---');
  assert.equal(await last.textContent(),'---');
  await key('Enter');
  assert.equal(await editor.locator('hr').count(),1);
  await key('Backspace');
  assert.equal(await editor.locator('hr').count(),0);
  assert.equal(await last.textContent(),'---');
  await key('Enter');
  await type('Dalej');
  await code.locator('pre').click();
  await key('End');
  await type(' w "domu" --');
  assert.match(await code.locator('code').textContent(), / w "domu" --/);
  await type(' -> ... (tm)');
  await key('Control+l');
  assert.match(await selected(),/^[ab] w "domu" -- -> \.\.\. \(tm\)$/);
  await code.locator('select').dblclick();
  const search = page.locator('.code-language-search input');
  await search.fill('typescript');
  await shot(page,'typing-language');
  await key('Enter');
  assert.equal(await code.locator('select').inputValue(),'typescript');
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await saved(page);
  const markdown = (await read(page))[0].markdown;
  assert.ok(markdown.includes('typescript'));
  assert.ok(markdown.includes(symbols));
  await page.reload();
  await editor.waitFor();
  assert.equal(await editor.locator('hr').count(),1);
  assert.ok((await editor.innerText()).includes('Koniec w\u00a0„domu” — test – plan'));
  await last.click();
  await key('End');
  await key('Enter');
  assert.ok((await editor.innerText()).includes(symbols));
  await type('https://example.test/a--b.../(tm)?q=!=');
  assert.equal(await last.textContent(),'https://example.test/a--b.../(tm)?q=!=');
  await key('Enter');
  await key('Control+e');
  await type('w "domu" -- -> ... (tm)');
  assert.equal(await last.locator('code').textContent(),'w "domu" -- -> ... (tm)');
  await key('ArrowRight');
  await type(' --');
  assert.equal(await last.textContent(),'w "domu" -- -> ... (tm) —');
  await page.context().close();

  const mobile = await pageFor(browser,[note(1,'Dotyk','~~~\ntest\n~~~\n\nPoczątek\n\nCel')],true);
  await mobile.locator('.tree-row .note-row').first().tap();
  const body = mobile.locator('.ProseMirror');
  assert.equal(await body.evaluate(e => e.spellcheck),false);
  assert.equal(await body.getAttribute('autocorrect'),'off');
  await body.locator('.code-language').tap();
  await mobile.locator('.code-language-search input').fill('py');
  await mobile.locator('.code-language-search').getByRole('button',{name:'Python',exact:true}).tap();
  assert.equal(await body.locator('.code-language').inputValue(),'python');
  await body.locator('p').first().tap();
  await mobile.touchscreen.tap(180,715);
  await mobile.keyboard.insertText('!');
  assert.equal(await body.locator('p').last().textContent(),'Cel!');
  await mobile.keyboard.press('Control+a');
  await body.evaluate(e=>e.dispatchEvent(new InputEvent('beforeinput',
    {inputType:'insertText',data:'[',bubbles:true,cancelable:true})));
  assert.equal(await body.locator('p').last().textContent(),'[Cel!]');
  await mobile.keyboard.press('End');
  await mobile.keyboard.press('Enter');
  const session = await mobile.context().newCDPSession(mobile);
  await session.send('Input.imeSetComposition',{text:'--',selectionStart:2,selectionEnd:2});
  await session.send('Input.insertText',{text:'--'});
  await body.locator('p').filter({hasText:'—'}).waitFor();
  await mobile.keyboard.press('Enter');
  await session.send('Input.imeSetComposition',{text:'<=>',selectionStart:3,selectionEnd:3});
  await session.send('Input.insertText',{text:'<=>'});
  await body.locator('p').filter({hasText:'⇔'}).waitFor();
  await body.evaluate(e=>e.dispatchEvent(new InputEvent('beforeinput',
    {inputType:'deleteContentBackward',bubbles:true,cancelable:true})));
  assert.equal(await body.locator('p').last().textContent(),'<=>');
  await mobile.context().close();
  const checklist = await pageFor(browser, [note(1,'Zadania',
    ':::checklist{hide=true bottom=true}\n- [ ] Pierwsze\n- [ ] Drugie\n:::')]);
  const rows = checklist.locator('.ProseMirror li p:visible');
  await rows.first().click();
  await checklist.keyboard.press('Control+Enter');
  assert.equal(await rows.count(),1);
  await checklist.keyboard.press('End');
  await checklist.keyboard.insertText('!');
  assert.equal(await rows.first().textContent(),'Drugie!');
  await checklist.keyboard.press('Control+Enter');
  assert.equal(await rows.count(),0);
  await checklist.mouse.click(680,712);
  await checklist.keyboard.insertText('Po liście');
  assert.equal(await checklist.locator('.ProseMirror > p').last().textContent(),'Po liście');
  await checklist.context().close();
  console.log('PASS symbol shortcuts and reversal, Polish typography, divider reversal, line selection, wrapping, paste over text, task shortcuts, code search, Alt-drag, IME composition and tap below end');
};

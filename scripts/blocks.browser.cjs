const assert = require('node:assert/strict');

module.exports = async function blocks({ browser, pageFor, note, read, shot, saved }) {
  const document = [
    'Bloki', '> [!CALLOUT blue]\n>\n> W środku\n>\n> Dwa',
    '~~~\nconst x = 42;\nconsole.log(x)\n~~~',
    '- [x] Elektroda\n- [ ] Materiały\n  - Wkład',
    '7. Siedem\n8. Osiem', 'Środek', '1. Dziewięć', 'Koniec',
  ].join('\n\n');
  const p = await pageFor(browser, [note(1, 'Warsztat', document)]);
  const editor = p.locator('.ProseMirror');
  await editor.waitFor();
  const press = key => p.keyboard.press(key);
  const type = text => p.keyboard.insertText(text);
  const menu = async (target, action) => {
    await target.click();
    await p.locator('.block-tools').getByRole('button', { name: action, exact: true }).click();
  };
  const paste = (text, html = '') => editor.evaluate((e, [text, html]) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    if (html) data.setData('text/html', html);
    e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, [text, html]);
  const persist = async () => {
    await p.waitForTimeout(260);
    await saved(p);
    return (await read(p))[0].markdown;
  };

  const last = editor.locator(':scope > p').last();
  await last.click();
  await press('End');
  await press('Enter');
  await paste('Nazwa\tCena\nKawa\t25');
  const table = editor.locator('.simple-table').first();
  const options = table.locator('.block-tool');
  await table.waitFor();
  assert.equal(await table.locator('td').first().innerText(), 'Kawa');
  await table.locator('td').last().click();
  await press('Tab');
  await type('Herbata');
  await press('Tab');
  await type('16');
  assert.equal(await table.locator('tr').count(), 3);
  assert.deepEqual(await table.locator('tr').last().locator('td').allTextContents(), ['Herbata', '16']);
  await menu(options, 'Kolumna nagłówka');
  await menu(options, 'Przenieś kolumnę w lewo');
  assert.deepEqual(await table.locator('th').allTextContents(), ['Cena', 'Nazwa']);
  await table.locator('td').first().click();
  await paste('50\tSok', '<table><tr><td>50</td><td>Sok</td></tr></table>');
  await menu(options, 'Dodaj wiersz poniżej');
  assert.equal(await table.locator('tr').count(), 4);
  await menu(options, 'Usuń wiersz');
  const cell = await table.locator('th').first().boundingBox();
  await p.mouse.move(cell.x + cell.width - 2, cell.y + 10);
  await p.mouse.down();
  await p.mouse.move(cell.x + cell.width - 40, cell.y + 10, {steps: 5});
  await p.mouse.up();
  const serialized = await persist();
  assert.match(serialized, /:::table\{[^}]*widths=/);
  assert.match(serialized, /\|\s*50\s*\|\s*Sok\s*\|/);
  await p.reload();
  await editor.waitFor();
  assert.equal(await table.getAttribute('data-column'), 'true');
  assert.equal(await table.locator('tr').count(), 3);
  assert.deepEqual(await table.locator('td').allTextContents(), ['50', 'Sok', '16', 'Herbata']);

  await last.click();
  await p.keyboard.type('/columns');
  await p.locator('.desktop-editor-menu').getByText('Dwie kolumny', { exact: true }).click();
  const columns = editor.locator('.note-column');
  await columns.first().waitFor();
  await columns.first().locator('p').click();
  await type('Lewa');
  await columns.last().locator('p').click();
  await type('Prawa');
  const layout = await columns.evaluateAll(elements => elements.map(el => el.getBoundingClientRect()));
  assert.ok(layout[1].x > layout[0].x + layout[0].width);
  await menu(editor.locator('.note-columns > .block-tool'), 'Zamień kolumny');
  assert.deepEqual(await columns.allTextContents(), ['Prawa', 'Lewa']);

  const code = editor.locator('.note-code-block');
  assert.match(await code.locator('select option').first().textContent(), /JavaScript/);
  await code.locator('pre').click();
  await press('Control+a');
  await press('Tab');
  assert.match(await code.locator('code').textContent(), /^  const x = 42;\n  console/);
  await press('Shift+Tab');
  assert.match(await code.locator('code').textContent(), /^const x = 42;\nconsole/);
  await code.getByRole('button', {name:'Numery wierszy'}).click();
  await code.getByRole('button', {name:'Zawijaj wiersze'}).click();
  assert.equal(await code.locator('.code-line-number').count(), 2);

  const callout = editor.locator('.note-callout');
  const color = callout.locator('.block-tool');
  await menu(color, 'Zielone');
  await color.click();
  await p.locator('.block-tools .emoji-search input').fill('🐈');
  await p.locator('.block-tools .emoji-grid button').first().click();
  assert.equal(await callout.getAttribute('data-icon'), '🐈');
  assert.equal(await callout.getAttribute('data-color'), 'green');

  const list = editor.locator(':scope > ul').first();
  const actions = list.locator(':scope > .list-tools button');
  await menu(actions, 'Pokaż licznik');
  await menu(actions, 'Ukończone na końcu');
  await menu(actions, 'Ukryj ukończone');
  assert.equal(await list.locator(':scope > .milkdown-list-item-block:visible').count(), 1);
  assert.equal(await list.locator(':scope > .list-tools').getAttribute('data-progress'), '1/2');
  await menu(editor.locator(':scope > ol').last().locator('.list-tools button'), 'Kontynuuj numerację');
  assert.equal(await editor.locator(':scope > ol').last().getAttribute('start'), '9');
  await shot(p, 'writing-blocks');
  const markdown = await persist();
  assert.match(markdown, /:::columns/);
  assert.match(markdown, /:::checklist/);
  assert.match(markdown, /CALLOUT green\] 🐈/);
  await p.reload();
  await editor.waitFor();
  assert.deepEqual(await columns.allTextContents(), ['Prawa', 'Lewa']);
  assert.equal(await list.locator(':scope > .milkdown-list-item-block:visible').count(), 1);
  await menu(actions, 'Odznacz wszystkie');
  assert.equal(await list.locator(':scope > .milkdown-list-item-block:visible').count(), 2);
  assert.equal(await list.locator('ul').count(), 1);
  await menu(actions, 'Lista numerowana');
  assert.equal(await editor.locator(':scope > ol').first().locator('ul').count(), 1);
  await menu(color, 'Usuń wyróżnienie');
  assert.equal(await callout.count(), 0);
  assert.match(await editor.innerText(), /W środku/);
  await last.click();
  await p.keyboard.type('/table');
  await p.locator('.desktop-editor-menu').getByText('Tabela', { exact: true }).click();
  await type('Nagłówek');
  const added = editor.locator('.simple-table').last();
  assert.equal(await added.locator('th').first().textContent(), 'Nagłówek');
  await menu(added.locator('.block-tool'), 'Wiersz nagłówka');
  await added.locator('td').first().click();
  await menu(added.locator('.block-tool'), 'Usuń wiersz');
  await menu(added.locator('.block-tool'), 'Usuń wiersz');
  await persist();
  await p.reload();
  await editor.waitFor();
  assert.equal(await added.locator('th').first().textContent(), 'Nagłówek');
  assert.equal(await added.getAttribute('data-header'), 'false');
  assert.equal(await added.locator('tr').count(), 1);
  await p.context().close();

  // Numbered Markdown can contain both checkbox items and ordinary items.
  const tasks = await pageFor(browser, [note(1, 'Lista', '7. [x] Gotowe\n8. [ ] Do zrobienia\n\nInne\n\n1. Zwykły\n2. [ ] Zadanie')]);
  const lists = tasks.locator('.ProseMirror > ol');
  const tools = tasks.locator('.block-tools');
  const taskAction = async (list, action) => {
    await list.locator(':scope > .list-tools button').click();
    assert.equal(await tools.getByRole('button',{name:'Lista zadań'}).getAttribute('aria-pressed'),'true');
    assert.equal(await tools.getByRole('button',{name:/numerację|od początku/}).count(),0);
    await tools.getByRole('button',{name:action,exact:true}).click();
  };
  const ordered = lists.first();
  await taskAction(ordered,'Pokaż licznik');
  await taskAction(ordered,'Ukończone na końcu');
  await taskAction(ordered,'Ukryj ukończone');
  await taskAction(lists.last(),'Pokaż licznik');
  await tasks.waitForTimeout(260);
  await saved(tasks);
  await tasks.reload();
  await ordered.waitFor();
  assert.equal(await ordered.getAttribute('start'),'7');
  assert.equal(await ordered.locator('.list-tools').getAttribute('data-progress'),'1/2');
  assert.deepEqual(await ordered.locator('li p:visible').allTextContents(),['Do zrobienia']);
  assert.equal(await lists.last().locator('.list-tools').getAttribute('data-progress'),'0/1');
  assert.equal(await lists.last().locator('.label.ordered').count(),1);
  await taskAction(ordered,'Odznacz wszystkie');
  assert.deepEqual(await ordered.locator('li p:visible').allTextContents(),['Do zrobienia','Gotowe']);
  assert.equal(await ordered.locator('.list-tools').getAttribute('data-progress'),'0/2');
  await tasks.context().close();
  console.log('PASS numbered and mixed checklists, task options and saved display settings');

  const headings = await pageFor(browser, [note(3, 'Sekcje', '# Rozdział\n\nWstęp\n\n## Jeden\n\nAkapit\n\n## Dwa\n\nDalej\n\n# Koniec')]);
  const top = headings.locator('.ProseMirror h1').first();
  const sub = headings.locator('.ProseMirror h2').first();
  await top.waitFor();
  await sub.locator('.heading-fold').click();
  assert.equal(await headings.getByText('Akapit', {exact:true}).isVisible(), false);
  assert.equal(await headings.getByText('Dalej', {exact:true}).isVisible(), true);
  await top.locator('.heading-fold').click();
  assert.equal(await sub.isVisible(), false);
  assert.equal(await headings.locator('.ProseMirror h1').last().isVisible(), true);
  await top.locator('.heading-fold').click();
  assert.equal(await sub.isVisible(), true);
  assert.equal(await headings.getByText('Akapit', {exact:true}).isVisible(), false);
  await headings.context().grantPermissions(['clipboard-write','clipboard-read']);
  await sub.locator('.heading-copy').click();
  await headings.waitForSelector('.heading-copy[data-status]');
  assert.equal(await headings.evaluate(() => navigator.clipboard.readText()), 'notes://note/3#1-jeden');
  await shot(headings, 'heading-tools');
  await headings.context().close();

  const phone = await pageFor(browser, [note(1, 'Warsztat', markdown)], true);
  await phone.locator('.tree-row .note-row').first().tap();
  const stacked = phone.locator('.ProseMirror .note-column');
  await stacked.first().waitFor();
  const boxes = await stacked.evaluateAll(elements => elements.map(el => el.getBoundingClientRect()));
  assert.ok(boxes[1].y >= boxes[0].bottom);
  assert.ok(boxes[1].right <= 390);
  await phone.context().close();
  console.log('PASS table paste, resizing, Tab, columns, code, callout, list options, heading folds, copied links, nesting and Markdown reload');
};

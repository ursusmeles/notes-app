const assert = require('node:assert/strict');

module.exports = async ({ browser, pageFor, note, read, waitForStorage }) => {
  const opening = '## Żółć\n\nPierwsze zdanie';
  const suffix = '\n\n__Ważne__ i _kursywa_  \nkolejny wiersz\n\n+ punkt\n+ następny\n\n~~~js\nconst test = "Łódź";\n~~~';
  const references = '## Tekst\r\n\r\nStrona [link][id]\r\n\r\n[id]: https://example.org';
  const p = await pageFor(browser, [note(1, 'Jeden', opening + suffix), note(2, 'Dwa', references)]);
  const editor = p.locator('.ProseMirror');
  const first = editor.locator('p').first();
  const select = id => p.locator('.tree-row[data-note-id="' + id + '"] .note-row').click();
  const stored = async id => (await read(p)).find(n => n.id === String(id)).markdown;

  const highlighted = editor.locator('pre .tok-keyword').first();
  await highlighted.waitFor();
  await first.click();
  await p.keyboard.press('End');
  await p.keyboard.insertText(' w górach.');
  await waitForStorage(p, async () => (await (await import('/src/notes.ts')).listNotes('default'))
    .some(n => n.id === '1' && n.markdown.includes('w górach.')));
  assert.equal(await stored(1), opening + ' w górach.' + suffix);
  assert.equal(await highlighted.innerText(), 'const');
  await select(2);
  await editor.getByText('Strona', { exact: false }).first().waitFor();
  await first.click();
  await p.keyboard.press('Home');
  await p.keyboard.insertText('Druga ');
  // Leave before the debounce. Both the text and the link must survive.
  await select(1);
  await editor.getByText('Pierwsze zdanie w górach.').waitFor();
  const second = await stored(2);
  assert.match(second, /Druga Strona/);
  assert.match(second, /https:\/\/example\.org/);
  await first.click();
  await p.keyboard.press('End');
  await p.keyboard.insertText(' Dalej');
  await waitForStorage(p, async () => (await (await import('/src/notes.ts')).listNotes('default'))
    .some(n => n.id === '1' && n.markdown.includes('Dalej')));
  assert.equal(await stored(1), opening + ' w górach. Dalej' + suffix);
  await p.keyboard.press('Control+z');
  assert.equal(await first.innerText(), 'Pierwsze zdanie w górach.');
  await p.keyboard.press('Control+y');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('Nowy akapit.');
  await waitForStorage(p, async () => (await (await import('/src/notes.ts')).listNotes('default'))
    .some(n => n.id === '1' && n.markdown.includes('Nowy akapit.')));
  await p.reload();
  await editor.getByText('Nowy akapit.').waitFor();
  assert.equal(await first.innerText(), 'Pierwsze zdanie w górach. Dalej');
  assert.ok((await editor.innerText()).includes('Łódź'));
  await select(2);
  await editor.locator('a[href^="https://example.org"]').waitFor();
  await p.context().close();
  console.log('Markdown writing, immediate navigation, undo and reload passed');
};

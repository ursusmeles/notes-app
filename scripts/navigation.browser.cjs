const assert = require('node:assert/strict');

module.exports = async ({ browser, pageFor, note, read }) => {
  const notes = [note(1, 'Album'), note(2, 'Zdjęcia'), note(3, 'Plan')];
  const p = await pageFor(browser, notes);
  const visit = async (id, title) => {
    await p.waitForFunction(([id, title]) => location.hash === '#/note/' + id && document.title === title + ' · Notes', [id, title]);
    await p.locator('main[data-current-note="' + id + '"] .ProseMirror').waitFor();
  };
  await visit(1, 'Album');
  const row = id => p.locator('.note-row[data-note-open-id="' + id + '"]');
  await row(2).click({ button: 'middle' });
  await visit(2, 'Zdjęcia');
  await p.locator('.note-title').fill('Kadry');
  await p.goBack();
  await visit(1, 'Album');
  assert.equal((await read(p)).find(n => n.id === '2').title, 'Kadry');
  await p.goForward();
  await visit(2, 'Kadry');
  await row(1).click();
  await visit(1, 'Album');
  assert.deepEqual(await p.locator('.note-tab-label').evaluateAll(all => all.map(tab => tab.title)), ['Album', 'Kadry']);

  const bookmark = await p.context().newPage();
  const url = new URL(p.url());
  url.hash = '/note/3';
  await bookmark.goto(url.href);
  await bookmark.locator('main[data-current-note="3"] .ProseMirror').waitFor();
  assert.equal(await bookmark.title(), 'Plan · Notes');
  await bookmark.close();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator('.note-tab-label').first().waitFor({ state: 'detached' });
  const workspace = () => p.evaluate(() => localStorage.getItem('notes-desktop-tabs'));
  const stored = await workspace();
  await p.goto(url.href);
  await visit(3, 'Plan');
  assert.equal(await workspace(), stored);
  await p.setViewportSize({ width: 1280, height: 840 });
  await p.locator('.note-tab-label[title="Plan"][aria-current]').waitFor();
  assert.deepEqual(await p.locator('.note-tab-label').evaluateAll(all => all.map(tab => tab.title)), ['Album', 'Kadry', 'Plan']);
  await p.goto(url.href + '%ZZ');
  await p.waitForFunction(() => location.hash === '#/note/3');
  assert.equal((await read(p)).length, 3);
  await p.context().close();
  console.log('PASS note history, edit before Back, bookmarks, invalid links and narrow navigation');
};

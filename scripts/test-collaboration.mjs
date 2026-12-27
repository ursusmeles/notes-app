// Run after npm run build. Two independent browser profiles use the production
// app, real sync routes and a fresh server database on loopback.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { withLiveServer } from './live-fixture.mjs';

await withLiveServer(async ({ origin, owner, request, enroll }) => {
  const book = await request(owner, '/api/notebooks', { name: 'Fieldwork' }, 201);
  // Ending in a list exercises the editor's automatic trailing paragraph.
  const note = { id: 'walk', title: 'Route', markdown: 'North\n\nSouth\n\n- [ ] Pack lunch\n',
    icon: null, font: 'sans', parentId: null, position: 0, updatedAt: 1, archivedAt: null };
  const read = async () => (await request(book.key, '/api/sync-v4',
    { workspace: book.id, revision: -1, changes: [] })).notes;
  await request(book.key, '/api/sync-v4', {
    workspace: book.id, revision: 0, changes: [{ id: note.id, base: null, note }],
  });
  const browser = await chromium.launch({ executablePath: process.env.NOTES_CHROME });
  const errors = [];
  async function open(name) {
    const device = await enroll(book, name);
    const connection = { server: origin, token: device.key, workspace: book.id };
    const registry = { activeId: 'default', notebooks: [
      { id: 'default', name: book.name, connection, deviceId: device.deviceId },
    ] };
    const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 1280, height: 900 } });
    context.setDefaultTimeout(10000);
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ registry, name, origin }) => {
      if (location.origin !== origin || localStorage.getItem('notes-notebooks-v1')) return;
      localStorage.setItem('notes-language', 'en');
      localStorage.setItem('notes-notebooks-v1', JSON.stringify(registry));
      localStorage.setItem('notes-live:default', name);
    }, { registry, name, origin });
    await page.goto(origin);
    await page.locator('.tree-row[data-note-id="walk"] .note-row').click();
    await page.locator('.ProseMirror').getByText('North', { exact: true }).waitFor();
    return page;
  }
  const present = async (page, name) => page.locator('.live-users[aria-label="' + name + '"]').waitFor();
  const focus = async (page, paragraph) => {
    await page.locator('.ProseMirror p').nth(paragraph).click();
    await page.keyboard.press('End');
  };
  const focused = async page => assert.ok(await page.locator('.ProseMirror').evaluate(el => el === document.activeElement),
    'Applying another author’s changes should keep the active editor focused');
  const paragraph = page => page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent);
  const text = (page, value) => page.locator('.ProseMirror').getByText(value, { exact: true }).waitFor();
  try {
    const [a, b] = await Promise.all([open('Alice'), open('Bob')]);
    await Promise.all([present(a, 'Bob'), present(b, 'Alice')]);
    // Bob's first local change returns to his initial document. Milkdown's
    // debounced listener ignores Alice's nonhistorical patch in between.
    await focus(a, 0);
    await a.keyboard.insertText('!');
    await text(b, 'North!');
    await focus(b, 0);
    await b.keyboard.press('Backspace');
    await Promise.all([text(a, 'North'), text(b, 'North')]);
    assert.equal((await read())[0].markdown.split('\n')[0], 'North');
    console.log('PASS locally removing a remote addition saves without leaving the editor');

    await focus(a, 0);
    await a.keyboard.press('Shift+Home');
    await b.locator('.live-caret').waitFor({ state: 'attached' });
    await b.locator('.live-highlight').filter({ hasText: 'North' }).waitFor();
    await a.keyboard.press('End');
    await focus(b, 1);
    assert.equal(await paragraph(b), 'South');
    // Pause on a trailing space. The Markdown serializer can omit it, but a
    // remote update to a different block must preserve it in the editor.
    await b.keyboard.insertText(' ');
    await a.keyboard.insertText(' pass');
    await text(b, 'North pass');
    await focused(b);
    assert.equal((await paragraph(b)).replaceAll('\u00a0', ' '), 'South ');
    await b.keyboard.insertText('coast');
    await text(a, 'South coast');
    await focused(a);
    await a.keyboard.press('Control+z');
    await Promise.all([text(a, 'North'), text(b, 'North')]);
    await text(a, 'South coast');
    assert.equal((await read()).length, 1);
    console.log('PASS presence, text selection, live changes in a focused editor and local undo');

    await b.context().setOffline(true);
    await a.locator('.live-users').waitFor({ state: 'detached' });
    await focus(b, 1);
    await b.keyboard.insertText(' road');
    await text(b, 'South coast road');
    await focus(a, 0);
    const saved = a.waitForResponse(response => response.url().endsWith('/api/sync-v4') &&
      response.status() === 200 && response.request().postData()?.includes('North ridge'));
    await a.keyboard.insertText(' ridge');
    await text(a, 'North ridge');
    await saved;
    await b.context().setOffline(false);
    await Promise.all([present(a, 'Bob'), present(b, 'Alice')]);
    await Promise.all([text(a, 'South coast road'), text(b, 'North ridge')]);
    const rejoined = await read();
    assert.equal(rejoined.length, 1);
    assert.match(rejoined[0].markdown.trim(), /^North ridge\n\nSouth coast road\n\n[-*] \[ \] Pack lunch$/);
    await b.reload();
    await text(b, 'North ridge');
    await text(b, 'South coast road');
    console.log('PASS offline changes, reconnect, single merged note and reload');

    await focus(a, 0);
    await b.getByRole('button', { name: 'All tasks', exact: true }).click();
    await b.locator('.task-row').getByRole('checkbox', { name: 'Pack lunch' }).click();
    await a.locator('.ProseMirror [role="checkbox"][aria-checked="true"][aria-label="Pack lunch"]').waitFor();
    await focused(a);
    assert.equal(await paragraph(a), 'North ridge');
    await b.locator('.tree-row[data-note-id="walk"] .note-row').click();
    await present(a, 'Bob');
    await text(b, 'South coast road');
    console.log('PASS All tasks updates the other device’s checklist while its editor retains focus');

    // Let several more keystrokes land before a write is acknowledged.
    await Promise.all([a, b].map(page => page.route('**/api/sync-v4', async route => {
      const response = await route.fetch();
      await new Promise(resolve => setTimeout(resolve, 70));
      await route.fulfill({ response });
    })));
    await Promise.all([focus(a, 0), focus(b, 1)]);
    const left = ' follows the western spur.';
    const right = ' continues to the beach.';
    await Promise.all([a.keyboard.type(left, { delay: 32 }), b.keyboard.type(right, { delay: 38 })]);
    for (const page of [a, b]) {
      await text(page, 'North ridge' + left);
      await text(page, 'South coast road' + right);
      await focused(page);
    }
    const typed = await read();
    assert.equal(typed.length, 1);
    assert.ok(typed[0].markdown.includes('North ridge' + left + '\n\nSouth coast road' + right));
    assert.match(typed[0].markdown, /\[x\] Pack lunch/);
    console.log('PASS overlapping typing in two paragraphs without losing characters or making a conflict copy');

    await Promise.all([focus(a, 0), focus(b, 0)]);
    await Promise.all([a.keyboard.insertText(' West'), b.keyboard.insertText(' East')]);
    const combined = /^North ridge follows the western spur\. (East West|West East)$/;
    for (const page of [a, b]) await page.locator('.ProseMirror p').filter({ hasText: combined }).waitFor();
    const final = await read();
    assert.equal(final.length, 1);
    assert.match(final[0].markdown.split('\n')[0], combined);
    assert.match(final[0].markdown, /\[x\] Pack lunch/);
    console.log('PASS two simultaneous insertions at the same position in one paragraph');

    await a.getByRole('button', { name: 'Note options', exact: true }).click();
    await a.getByRole('button', { name: 'Version history', exact: true }).click();
    const dialog = a.locator('.history-dialog');
    await dialog.locator('.history-preview pre').waitFor();
    const count = await dialog.locator('option').count();
    assert.ok(count >= 3);
    await dialog.locator('select').selectOption({ index: count - 1 });
    await dialog.locator('.history-preview pre').filter({ hasText: /^North\s+South\s+- \[ \] Pack lunch\s*$/ }).waitFor();
    await dialog.getByRole('button', { name: 'Restore as copy', exact: true }).click();
    await b.locator('.tree-row').filter({ hasText: 'Route (restored)' }).waitFor();
    const after = await read();
    assert.equal(after.length, 2);
    assert.deepEqual(after.find(n => n.id === note.id), final[0]);
    assert.equal(after.find(n => n.id !== note.id).markdown.trim(), note.markdown.trim());
    assert.deepEqual(errors, []);
    console.log('PASS version history, preview and restore as a separate synchronized note');

    await a.locator('.tree-row[data-note-id="walk"] .note-row').click();
    await present(b, 'Alice');
    const south = 'South coast road' + right;
    await text(a, south);
    await focus(b, 1);
    await b.keyboard.insertText(' Detour');
    await text(a, south + ' Detour');
    // A single remote commit changes both sides of Bob's last edit. Undo
    // must keep both incoming paragraphs and remove only his local change.
    const current = (await read()).find(n => n.id === note.id);
    const base = createHash('sha256').update(JSON.stringify(current)).digest('hex');
    const framed = { ...current, updatedAt: current.updatedAt + 1,
      markdown: 'Departure\n\n' + current.markdown.trimEnd() + '\n\nArrival\n' };
    await request(book.key, '/api/sync-v4', {
      workspace: book.id, revision: 0, changes: [{ id: note.id, base, note: framed }],
    });
    await Promise.all([text(b, 'Departure'), text(b, 'Arrival')]);
    await focused(b);
    assert.equal(await paragraph(b), south + ' Detour');
    await b.keyboard.press('Control+z');
    await Promise.all([text(a, south), text(b, south)]);
    const stored = await read();
    assert.equal(stored.length, 2);
    const restored = stored.find(n => n.id === note.id).markdown;
    assert.equal(restored.trim(), framed.markdown.replace(' Detour', '').trim());
    assert.deepEqual(errors, []);
    console.log('PASS edits above and below an unchanged paragraph preserve its caret and local undo');
  } catch (error) {
    console.error('Browser errors:', errors);
    console.error('Stored test Markdown:', (await read()).map(n => n.markdown));
    for (const context of browser.contexts()) {
      const page = context.pages()[0];
      console.error('Rendered test paragraphs:', await page.locator('.ProseMirror p').allTextContents());
    }
    throw error;
  } finally {
    await browser.close();
  }
});

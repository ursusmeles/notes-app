import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { readNotebookArchive } from '../shared/notebookArchive.mjs';
import { createServer } from 'node:http';
import { serveDemo } from '../server/staticDemo.mjs';

const server = createServer(serveDemo);

const browser = await chromium.launch({ executablePath: process.env.NOTES_CHROME });
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/api/notebooks')).status, 404);
  assert.equal((await fetch(base + '/api/sync', { method: 'POST' })).status, 405);
  const errors = [];
  const context = await browser.newContext({ locale: 'en-GB' });
  context.on('request', request => {
    if (!request.url().startsWith(base + '/') || request.method() !== 'GET' ||
        request.url().includes('/api/')) errors.push('Unexpected request');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  const editor = page.locator('.ProseMirror').first();
  const options = page.getByRole('button', { name: 'Demo · Saved locally' });
  await page.goto(base);
  await editor.waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  assert.equal(await page.locator('.notebook-sync').count(), 0);
  await editor.locator('.db-gallery-card img').first().waitFor();
  assert.equal(await editor.locator('.db-gallery-card').count(), 6);
  assert.equal(await editor.locator('.note-column .db-list').count(), 2);
  const printed = editor.getByRole('checkbox', { name: 'Printed: Red Peaks' });
  await printed.click();
  await printed.waitFor({ state: 'detached' });
  await editor.getByRole('checkbox', { name: 'Packed: Travel tripod' }).check();
  await editor.focus();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('Test frame. ');
  await options.click();
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export notebook' }).click();
  const archive = readNotebookArchive(JSON.parse(await readFile(await (await file).path(), 'utf8')));
  assert.match(archive.notes.find(n => n.id === 'light').markdown, /Test frame/);
  for (const id of ['peaks', 'tripod']) {
    assert.equal(JSON.parse(archive.notes.find(n => n.id === id).databaseData).values.done, true);
  }
  const atlas = JSON.parse(archive.notes.find(n => n.id === 'atlas').databaseData);
  assert.equal(atlas.config.views.length, 6);
  await context.setOffline(true);
  assert.ok((await page.reload()).fromServiceWorker());
  await editor.waitFor();
  assert.match(await editor.innerText(), /Test frame/);
  await editor.locator('.note-column .db-list').first().waitFor();
  assert.equal(await printed.count(), 0);
  await editor.locator('[data-note-open-id="blocks"]').click();
  await editor.locator('.note-callout').waitFor();
  await editor.locator('.db-list-title').first().waitFor();
  assert.equal(await editor.locator('.toggle-section').count(), 1);
  assert.equal(await editor.locator('.db-list-title').count(), 3);
  await page.locator('.note-row').filter({ hasText: 'Light in the Tatras' }).click();
  await editor.locator('.note-columns').waitFor();

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await mobile.goto(base);
  const fresh = mobile.locator('.ProseMirror').first();
  await fresh.waitFor();
  assert.doesNotMatch(await fresh.innerText(), /Test frame/);
  assert.equal(await mobile.locator('dialog[open]').count(), 0);
  await fresh.getByRole('checkbox', { name: 'Printed: Red Peaks' }).waitFor();
  await fresh.locator('[data-note-open-id="blocks"]').tap();
  await fresh.locator('.note-callout').waitFor();
  assert.equal(await mobile.locator('dialog[open]').count(), 0);
  await mobile.close();

  const old = await page.evaluate(() => localStorage.getItem('notes-demo-copy'));
  await options.click();
  await page.getByRole('button', { name: 'Reset sample notebook' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  assert.match(await editor.innerText(), /Test frame/);
  await page.getByRole('button', { name: 'Reset sample notebook' }).click();
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Reset', exact: true }).click()]);
  await editor.waitFor();
  assert.notEqual(await page.evaluate(() => localStorage.getItem('notes-demo-copy')), old);
  assert.doesNotMatch(await editor.innerText(), /Test frame/);
  await page.locator('.note-tab-label[title="Trail atlas"]').click();
  const atlasCards = page.locator('.database-view:not([data-embedded]) .db-gallery-card');
  await atlasCards.locator('img').first().waitFor();
  assert.equal(await atlasCards.count(), 6);
  assert.deepEqual(errors, []);
  console.log('PASS demo dashboard, linked edits, showcase, export, offline reload, isolated mobile copy, reset, gallery and network isolation');
} finally {
  await browser.close();
  server.close();
}

const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const manifest = { version: 1, name: 'Example Studio', origin: 'https://studio.example', pages: [{
  id: 'home', title: 'Home', path: '/en/', language: 'en',
  fields: [{ key: 'seoTitle', label: 'SEO title', value: 'Our work', max: 60 }],
  blocks: [{ key: 'welcome', type: 'h1', text: 'Welcome', max: 80 }],
}] };

module.exports = async function website({ browser, pageFor, note, read, shot }) {
  const { openStore } = await import('../server/store.mjs');
  const { websites } = await import('../server/websites.mjs');
  for (const phone of [false, true]) {
    const page = await pageFor(browser, [note(1, 'Studio', 'Private text')], phone);
    const store = openStore(':memory:', 'test');
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE TABLE notebooks(id TEXT PRIMARY KEY); INSERT INTO notebooks VALUES ('test')");
    const book = { id: 'test' };
    const api = websites(db, (_, use) => use(store), run => run());
    const menu = page.locator('.note-actions-menu:popover-open');
    const action = menu.getByText(/Publikacja w witrynie|Publish to website/);
    const dialog = page.locator('.website-dialog');
    const primary = dialog.locator('.primary-button');
    const automatic = dialog.getByRole('switch');
    const open = async (afterReload = false) => {
      if (phone && !afterReload) await page.locator('.tree-row .note-row').first().click();
      await page.waitForSelector('.ProseMirror');
      await page.locator('.editor-nav-actions > .icon-button').click();
      await menu.waitFor();
    };
    const requests = [], imports = [];
    let invalid = false;
    try {
      await page.route('**/api/notebooks/current', route => route.abort());
      await page.route('**/api/sync*', route => {
        const req = route.request();
        if (req.method() === 'GET') return route.fulfill({ json: { databaseProtocol: 2, coverProtocol: 1, deltaProtocol: 1 } });
        const result = store.sync(req.postDataJSON(), true, true, true);
        return result ? route.fulfill({json: result}) : route.fulfill({status: 204});
      });
      await page.route('**/api/notes/*/website', route => {
        const req = route.request();
        assert.equal(req.headers().authorization, 'Bearer fake');
        const body = req.method() === 'POST' ? req.postDataJSON() : undefined;
        requests.push(body);
        const status = api.manage(book, req.url().split('/').at(-2), body);
        if (invalid) {
          status.issues = ['Home'];
          status.details = [{ title: 'Home', reason: 'field', label: 'SEO title', max: 60 }];
        }
        return route.fulfill({ json: status });
      });
      await page.route(manifest.origin + '/notes-site.json', route => {
        imports.push(route.request().headers());
        return route.fulfill({json: manifest, headers: {'Access-Control-Allow-Origin': '*'}});
      });
      await open();
      assert.equal(await action.count(), 0);
      const language = phone ? 'en' : 'pl';
      await page.evaluate(async language => {
        const { registryKey } = await import('/src/notebooks.ts');
        localStorage.setItem('notes-language', language);
        const connection = {server: location.origin, token: 'fake', workspace: 'test'};
        localStorage.setItem(registryKey, JSON.stringify({activeId: 'default', notebooks: [{id: 'default', name: 'Test', connection}]}));
      }, language);
      await page.reload();
      await open(true);
      if (!phone) {
        await menu.getByText('Tryb czytania').click();
        await page.locator('main[data-reading]').waitFor();
        await open(true);
        assert.equal(await action.count(), 0);
        await menu.getByText('Edytuj', {exact: true}).click();
        await page.locator('main:not([data-reading]) .ProseMirror').waitFor();
        await open(true);
      }
      assert.equal(requests.length, 0);
      await action.click();
      const address = dialog.locator('input[inputmode=url]');
      await address.waitFor();
      assert.equal(imports.length, 0);
      if (phone) {
        const file = dialog.locator('input[type=file]');
        const upload = buffer => file.setInputFiles({ name: 'notes-site.json', mimeType: 'application/json', buffer });
        await upload(Buffer.alloc(512 * 1024 + 1));
        await dialog.getByRole('alert').waitFor();
        await upload(Buffer.from(JSON.stringify(manifest)));
      } else {
        await address.fill('http://studio.example');
        await primary.click();
        await dialog.getByRole('alert').waitFor();
        assert.equal(imports.length, 0);
        await page.route('https://other.example/notes-site.json', route =>
          route.fulfill({ json: manifest, headers: { 'Access-Control-Allow-Origin': '*' } }));
        await address.fill('https://other.example');
        await primary.click();
        await dialog.getByRole('alert').waitFor();
        await address.fill(manifest.origin + '/en/?query=ignored');
        await primary.click();
      }
      await dialog.locator('.website-pages a').waitFor();
      assert.equal(imports.length, phone ? 0 : 1);
      for (const headers of imports) {
        assert.equal(headers.authorization, undefined);
        assert.equal(headers.referer, undefined);
        assert.equal(headers.cookie, undefined);
      }
      assert.equal(await dialog.locator('.website-pages a').getAttribute('href'), manifest.origin + '/en/');
      await dialog.locator('summary').click();
      await dialog.getByText('SEO title').waitFor();
      assert.equal(requests.filter(Boolean).length, 0);
      if (phone) await automatic.click();
      await shot(page, 'website-preview-' + language);
      await primary.click();
      const feed = dialog.locator('.website-feed input');
      await feed.waitFor();
      assert.match(await feed.inputValue(), /\/api\/websites\/[a-f0-9]{32}$/);
      await page.waitForSelector('.editor-screen[data-database="true"]');
      const notes = await read(page);
      assert.equal(notes.find(row => row.id === '1').markdown, 'Private text');
      assert.equal(notes.find(row => row.parentId === '1').markdown, '# Welcome');
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      assert.deepEqual(requests.find(Boolean), { action: 'connect', automatic: !phone, manifest, language });
      await shot(page, 'website-connected-' + language);
      await primary.click();
      await dialog.getByText(/Ostatnia publikacja|Last published/).waitFor();
      await page.waitForFunction(() => !document.querySelector('.website-dialog .primary-button').disabled);
      invalid = true;
      await automatic.click();
      await dialog.locator('.website-status .db-error').waitFor();
      assert.match(await dialog.locator('.website-status').innerText(), /Home[\s\S]*SEO title.*60/);
      assert.ok(await primary.isDisabled());
      assert.equal(await automatic.isChecked(), phone);
      await dialog.locator('.db-danger').click();
      await dialog.getByRole('alert').waitFor();
      await dialog.getByText(/Anuluj|Cancel/).click();
      assert.equal(requests.filter(Boolean).at(-1).action, 'automatic');
      await dialog.locator('.db-danger').click();
      await dialog.getByRole('alert').waitFor();
      await dialog.locator('.db-danger').click();
      await dialog.waitFor({state: 'detached'});
      assert.deepEqual(requests.filter(Boolean).map(row => row.action), ['connect', 'publish', 'automatic', 'disconnect']);
      assert.equal((await read(page)).length, 2);
      assert.equal(api.publicSite(requests.filter(Boolean).at(-1).code), undefined);
    } finally { store.close(); db.close(); }
    await page.context().close();
  }
  console.log('PASS website publishing, local-only exclusion, credential isolation and synced pages on desktop and mobile');
};

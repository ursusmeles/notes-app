const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const site = { version: 1, name: 'Example Studio', origin: 'https://studio.example', pages: [{
  id: 'home', title: 'Home', path: '/en/', language: 'en',
  fields: [{ key: 'seoTitle', label: 'SEO title', value: 'Our work', max: 60 }],
  blocks: [{ key: 'welcome', type: 'h1', text: 'Welcome', max: 80 }],
}] };

const firstPost = { slug: 'studio', language: 'en', title: 'The studio', intro: 'A tour', date: '2026-03-01',
  cover: 'desk', markdown: 'Take a look.' };

async function checkBlog({ page, dialog, primary, phone, action, open, initial, api, shot, language }) {
  const anchors = dialog.locator('.website-pages a');
  const code = (await dialog.locator('.website-feed input').inputValue()).split('/').at(-1);
  const close = async () => {
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'detached'});
  };
  const status = async () => {
    await open(true);
    await action.click();
    await dialog.locator('.website-counts').waitFor();
  };
  assert.equal(await anchors.count(), phone ? 0 : 1);
  if (!phone) {
    assert.equal(JSON.parse(initial.find(row => row.parentId === '1').databaseData).values['blog-published'], true);
    assert.equal(await anchors.getAttribute('href'), site.origin + '/en/#post-studio');
  } else assert.equal(initial.length, 1);
  await close();

  await page.locator('.database-view .new-note-split > button').first().click();
  const publish = page.locator('.db-entry-properties input[type=checkbox]');
  await publish.waitFor();
  assert.equal(await publish.isChecked(), false);
  await page.locator('.note-title').fill('Open day');
  await status();
  assert.match(await dialog.locator('.website-counts').innerText(), /(?:Drafts|Szkice) · 1/);
  assert.equal(await anchors.filter({hasText: 'Open day'}).count(), 0);
  assert.ok(!api.publicSite(code)?.posts.some(post => post.title === 'Open day'));
  await close();
  await publish.check();
  await page.locator('.db-entry-properties input[type=checkbox]:checked:enabled').waitFor();
  await status();
  assert.match(await dialog.locator('.website-status .db-error').innerText(), /Open day[\s\S]*H2/);
  assert.ok(await primary.isDisabled());
  assert.equal(await anchors.filter({hasText: 'Open day'}).count(), 0);
  await close();
  await page.locator('.ProseMirror').click();
  await page.keyboard.insertText('Drop in any time.');
  await status();
  assert.match(await dialog.locator('.website-counts').innerText(), /(?:Drafts|Szkice) · 0/);
  assert.equal(await anchors.filter({hasText: 'Open day'}).count(), 0);
  await primary.click();
  const live = anchors.filter({hasText: 'Open day'});
  await live.waitFor();
  assert.equal(await live.getAttribute('href'), site.origin + '/en/#post-open-day');
  assert.equal(api.publicSite(code).posts.find(post => post.title === 'Open day').markdown, 'Drop in any time.');
  await shot(page, 'blog-connected-' + language);
  await close();
  await publish.uncheck();
  await page.locator('.db-entry-properties input[type=checkbox]:not(:checked):enabled').waitFor();
  await status();
  assert.equal(await live.count(), 0);
  assert.ok(!api.publicSite(code).posts.some(post => post.title === 'Open day'));
}

module.exports = async function website({ browser, pageFor, note, read, shot }) {
  const { openStore } = await import('../server/store.mjs');
  const { websites } = await import('../server/websites.mjs');
  for (const phone of [false, true]) for (const blog of [false, true]) {
    const manifest = blog ? { ...site, blog: { languages: ['en', 'pl'], covers: [{ id: 'desk', label: 'Desk' }],
      directAnchors: [], posts: phone ? [] : [firstPost] } } : site;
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
    const remote = structuredClone(manifest);
    const requests = [], imports = [];
    let invalid = false;
    try {
      await page.route('**/api/notebooks/current', route => route.abort());
      await page.route('**/api/sync*', route => {
        const req = route.request();
        if (req.method() === 'GET') return route.fulfill({ json: { databaseProtocol: 2, coverProtocol: 1, deltaProtocol: 1 } });
        const body = req.postDataJSON();
        const result = store.sync(body, true, true, true);
        if (body.changes.length) api.synced(book, store);
        return result ? route.fulfill({json: result}) : route.fulfill({status: 204});
      });
      await page.route('**/api/notes/*/website', route => {
        const req = route.request();
        assert.equal(req.headers().authorization, 'Bearer fake');
        const body = req.method() === 'POST' ? req.postDataJSON() : undefined;
        requests.push(body);
        let status;
        try { status = api.manage(book, req.url().split('/').at(-2), body); }
        catch (error) {
          if (error.status === 409) return route.fulfill({ status: 409 });
          throw error;
        }
        if (invalid) {
          status.issues = ['Home'];
          status.details = [{ title: 'Home', reason: 'field', label: 'SEO title', max: 60 }];
        }
        return route.fulfill({ json: status });
      });
      await page.route(manifest.origin + '/notes-site.json', route => {
        imports.push(route.request().headers());
        return route.fulfill({json: remote, headers: {'Access-Control-Allow-Origin': '*'}});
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
      const chooseBlog = dialog.getByRole('button', {name:'Blog', exact:true});
      if (blog) {
        assert.equal(await chooseBlog.getAttribute('aria-pressed'), 'false');
        await chooseBlog.click();
        assert.equal(await dialog.locator('.website-pages a').count(), 0);
        assert.equal(await dialog.locator('.website-post').count(), manifest.blog.posts.length);
        assert.equal(await dialog.getByText('SEO title').count(), 0);
      } else assert.equal(await chooseBlog.count(), 0);
      await shot(page, (blog ? 'blog-preview-' : 'website-preview-') + language);
      await primary.click();
      const feed = dialog.locator('.website-feed input');
      await feed.waitFor();
      assert.match(await feed.inputValue(), /\/api\/websites\/[a-f0-9]{32}$/);
      await page.waitForSelector('.editor-screen[data-database="true"]');
      const notes = await read(page);
      assert.equal(notes.find(row => row.id === '1').markdown, 'Private text');
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      assert.deepEqual(requests.find(Boolean), { action: blog ? 'connectBlog' : 'connect', automatic: !phone, manifest, language });
      const compare = dialog.getByRole('button', { name: /Check for changes|Sprawdź zmiany/ });
      await compare.click();
      await dialog.getByText(/Up to date|Treść aktualna/).waitFor();
      if (!blog) {
        remote.pages[0].fields[0].value = 'New SEO title';
        remote.pages[0].blocks[0].text = 'New headline';
        const choices = dialog.locator('.website-diffs input');
        await compare.click();
        await choices.first().waitFor();
        assert.equal(await choices.count(), 2);
        assert.equal(await primary.isDisabled(), true);
        assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
        await dialog.getByText('New SEO title', {exact:true}).waitFor();
        await dialog.getByText('New headline', {exact:true}).waitFor();
        assert.equal((await read(page)).find(n => n.parentId === '1').markdown, '# Welcome');
        await shot(page, 'website-diff-' + language);
        await choices.last().check();
        await primary.click();
        await dialog.getByRole('button', {name: /Show differences|Pokaż różnice/}).waitFor();
        const saved = (await read(page)).find(n => n.parentId === '1');
        assert.equal(saved.markdown, '# New headline');
        assert.equal(JSON.parse(saved.databaseData).values['web-seoTitle'], 'Our work');
        await compare.click();
        await choices.first().waitFor();
        assert.equal(await choices.count(), 1);
        await choices.first().check();
        remote.pages[0].fields[0].value = 'Edited during review';
        await primary.click();
        await dialog.getByRole('alert').filter({hasText:/Content changed|Treść zmieniła/}).waitFor();
        const stale = (await read(page)).find(n => n.parentId === '1');
        assert.equal(JSON.parse(stale.databaseData).values['web-seoTitle'], 'Our work');
        await compare.click();
        await choices.first().check();
        await primary.click();
        await dialog.getByText(/Up to date|Treść aktualna/).waitFor();
        assert.equal(JSON.parse((await read(page)).find(n => n.parentId === '1').databaseData).values['web-seoTitle'], 'Edited during review');
      }
      assert.ok(imports.every(headers => !headers.authorization && !headers.cookie && !headers.referer));
      if (blog) {
        await checkBlog({page, dialog, primary, phone, action, open, initial: notes, api, shot, language});
        await page.context().close();
        continue;
      }
      assert.equal(notes.find(row => row.parentId === '1').markdown, '# Welcome');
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
      assert.deepEqual(requests.filter(Boolean).map(row => row.action).filter(a => !['compare', 'pull'].includes(a)), ['connect', 'publish', 'automatic', 'disconnect']);
      assert.equal((await read(page)).length, 2);
      assert.equal(api.publicSite(requests.filter(Boolean).at(-1).code), undefined);
    } finally { store.close(); db.close(); }
    await page.context().close();
  }
  console.log('PASS website pages, blog drafts, publication, withdrawal and credential isolation on desktop and mobile');
};

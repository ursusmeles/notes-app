const assert = require('node:assert/strict');

module.exports = async function motion({ browser, pageFor, note, read, waitForStorage }) {
  const page = await pageFor(browser, [
    note(1, 'Studio', 'Początek'),
    { ...note(2, 'Zdjęcia', 'Kadry'), parentId: '1' },
    { ...note(3, 'Tekst', 'Rozdział'), parentId: '1' },
  ]);
  await page.waitForSelector('.ProseMirror');
  async function stats() {
    await page.getByRole('button', { name: 'Opcje notatki', exact: true }).click();
    await page.getByRole('button', { name: 'Statystyki', exact: true }).click();
    await page.waitForSelector('.writing-stats[open]');
  }

  // Read every painted state, including the frame just before React unmounts.
  async function dismiss(selector, interrupt = false) {
    const frames = await page.locator(selector).evaluate(async (dialog, interrupt) => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const sample = () => [getComputedStyle(dialog), getComputedStyle(dialog, '::backdrop')].map(s => Number(s.opacity));
      if (!interrupt) await Promise.allSettled(dialog.getAnimations().map(a => a.finished));
      await frame();
      const samples = [sample()];
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
      for (let i = 0; dialog.isConnected && i < 50; i++) {
        if (dialog.matches('.icon-picker') && !dialog.querySelector('.emoji-grid')) throw Error('Empty exit frame');
        samples.push(sample());
        await frame();
      }
      if (dialog.isConnected) throw Error('Dialog did not close');
      return samples;
    }, interrupt);
    if (!interrupt) assert.deepEqual(frames[0], [1, 1]);
    for (let i = 1; i < frames.length; i++) {
      for (const layer of [0, 1]) assert.ok(frames[i][layer] <= frames[i-1][layer] + .02, JSON.stringify(frames));
    }
  }

  await stats();
  await dismiss('.writing-stats');
  await stats();
  await dismiss('.writing-stats', true);
  await page.locator('.page-icon-button').click();
  await page.locator('.emoji-search input').fill('kot');
  await page.waitForSelector('.emoji-grid .page-emoji');
  await dismiss('.icon-picker');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await stats();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.writing-stats', { state: 'detached' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Search uses native close and stays mounted. Reopening it during exit must
  // not allow the old fade to clear the new field.
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.search-dialog[open] input');
  await page.evaluate(() => {
    document.querySelector('.search-close').click();
    return new Promise(resolve => requestAnimationFrame(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
      resolve();
    }));
  });
  const field = page.locator('.search-field input');
  await field.fill('Stud');
  await page.waitForSelector('[data-search-id="1"]');
  assert.equal(await field.inputValue(), 'Stud');
  await page.locator('.search-close').click();
  await field.waitFor({ state: 'detached' });

  // Stall the first child's read, then choose its sibling with the keyboard.
  // Neither the intermediate title nor the stale result may replace the editor.
  await waitForStorage(page, async () => (await (await import('/src/searchCache.ts')).cachedText('default')).length === 3);
  await page.evaluate(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function(key) {
      const real = get.call(this, key);
      if (this.name !== 'notes' || key[1] !== '2') return real;
      const deferred = {};
      real.onsuccess = () => {
        deferred.result = real.result;
        window.finishRead = () => { IDBObjectStore.prototype.get = get; deferred.onsuccess(); };
      };
      return deferred;
    };
    window.emptyFrames = 0;
    requestAnimationFrame(function check() {
      if (!document.querySelector('.ProseMirror')) window.emptyFrames++;
      if (!window.finished) requestAnimationFrame(check);
    });
  });
  const children = page.locator('.child-link');
  await children.first().click();
  await page.waitForFunction(() => !!window.finishRead);
  assert.equal(await page.locator('.note-title').inputValue(), 'Studio');
  await page.locator('.ProseMirror').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' ciąg dalszy');
  await children.last().press('Enter');
  await page.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent === 'Rozdział');
  await page.evaluate(async () => {
    window.finishRead();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.finished = true;
  });
  assert.equal(await page.locator('.note-title').inputValue(), 'Tekst');
  assert.equal(await page.evaluate(() => window.emptyFrames), 0);
  assert.match((await read(page)).find(n => n.id === '1').markdown, /ciąg dalszy/);
  await page.locator('.note-crumb').click();
  await page.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent.includes('ciąg dalszy'));
  await page.context().close();
  // Sample the actual release animations at fixed times, independent of CI frame rate.
  const phone = await pageFor(browser, [note(1)], true);
  const drawer = phone.locator('.note-drawer');
  const neutralDrawer = async () => {
    await drawer.waitFor();
    assert.ok(await drawer.evaluate(panel => document.activeElement === panel.querySelector('.library-header')));
    assert.equal(await drawer.locator('button:focus-visible').count(), 0);
  };
  await neutralDrawer();
  await phone.keyboard.press('Tab');
  await drawer.locator('.notes-menu-trigger:focus-visible').waitFor();
  const release = async (distance, elapsed) => {
    await phone.waitForSelector('.note-drawer[open]:not([data-tracking])');
    const result = await drawer.evaluate(async (panel, {distance, elapsed}) => {
      await Promise.allSettled(panel.getAnimations().map(a => a.finished));
      const veil = panel.nextElementSibling;
      const width = panel.offsetWidth;
      function touch(type, x, timeStamp) {
        const point = new Touch({identifier:1, target:panel, clientX:x, clientY:28});
        const event = new TouchEvent(type, {bubbles:true, touches:type === 'touchend' ? [] : [point], changedTouches:[point]});
        Object.defineProperty(event, 'timeStamp', {value:timeStamp});
        panel.dispatchEvent(event);
      }
      touch('touchstart', 310, 0);
      touch('touchmove', 310 - distance / 2, elapsed / 2);
      touch('touchmove', 310 - distance, elapsed);
      const held = panel.getBoundingClientRect().x;
      touch('touchend', 310 - distance, elapsed);
      const [slide] = panel.getAnimations(), [fade] = veil.getAnimations();
      const duration = slide.effect.getTiming().duration;
      const frames = [0,.25,.5,.75,.99].map(t => {
        slide.currentTime = fade.currentTime = t * duration;
        return [panel.getBoundingClientRect().right / width, Number(getComputedStyle(veil).opacity)];
      });
      return {duration,frames,held,width};
    }, {distance,elapsed});
    assert.equal(result.held,-distance);
    assert.ok(Math.abs(result.frames[0][0] - (1-distance/result.width)) < .001);
    result.frames.forEach(([position,opacity], i) => {
      assert.ok(Math.abs(position-opacity) < .001);
      if (i) assert.ok(position < result.frames[i-1][0]);
    });
    await phone.waitForSelector('.note-drawer[open],.note-drawer[data-tracking]', {state:'detached'});
    return result.duration;
  };
  const drag = await release(180,120);
  await phone.locator('.back-button').tap();
  await neutralDrawer();
  const flick = await release(180,36);
  assert.ok(flick < drag);
  await phone.locator('.back-button').tap();
  assert.ok(await release(280,120) < drag);
  await phone.emulateMedia({reducedMotion:'reduce'});
  await phone.locator('.back-button').tap();
  await phone.waitForSelector('.note-drawer[open]');
  const session = await phone.context().newCDPSession(phone);
  const touch = (type,x) => session.send('Input.dispatchTouchEvent',{type,touchPoints:x ? [{x,y:28}] : []});
  await touch('touchStart',280);
  await touch('touchMove',70);
  assert.equal((await drawer.boundingBox()).x,0);
  await touch('touchEnd');
  await phone.waitForSelector('.note-drawer[open],.note-drawer[data-tracking]', {state:'detached'});
  await phone.context().close();
  console.log('PASS modal frames, reduced motion, delayed child navigation, pending edits and drawer swipe momentum');
};

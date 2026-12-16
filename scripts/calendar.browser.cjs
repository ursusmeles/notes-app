const assert = require('node:assert/strict');

module.exports = async ({ browser, pageFor, db, read, saved, shot }) => {
  const fixtures = db(4);
  const entry = JSON.parse(fixtures[1].databaseData);
  delete entry.values.day;
  fixtures[1].databaseData = JSON.stringify(entry);
  for (const phone of [false, true]) {
    const p = await pageFor(browser, fixtures, phone);
    if (phone) {
      await p.locator('.tree-row .note-row').first().tap();
      await p.locator('.mobile-view select').selectOption('calendar');
    } else {
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.locator('.db-tab').nth(3).click();
    }
    const panel = p.locator('.db-unscheduled');
    const card = '.db-calendar-open[data-note-open-id="1"]';
    await panel.locator(card).waitFor();
    assert.equal(await panel.locator('article').count(), 1);
    const day = phone ? p.locator('.week-date:not([aria-current])').first()
      : p.locator('.db-calendar-day:has(time[aria-current])');
    const key = await day.getAttribute('data-date');
    await shot(p, phone ? 'unscheduled-phone' : 'unscheduled-desktop');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const grip = await panel.locator('.db-calendar-grip').boundingBox();
    const cell = await day.boundingBox();
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
    const dest = { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 };
    if (phone) {
      const session = await p.context().newCDPSession(p);
      const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', { x, y });
      await p.waitForSelector('.db-drag-preview');
      await touch('touchMove', dest);
      await p.waitForSelector('.week-date[data-over]');
      await touch('touchEnd');
    } else {
      const grid = await p.locator('.db-calendar-scroll').boundingBox();
      assert.ok((await panel.boundingBox()).x >= grid.x + grid.width);
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x - 10, y);
      await p.waitForSelector('.db-drag-preview');
      await p.mouse.move(dest.x, dest.y, { steps: 8 });
      await p.waitForSelector('.db-calendar-day[data-over]');
      await p.mouse.up();
    }
    await panel.waitFor({ state: 'detached' });
    const target = phone ? '.agenda-day' : '.db-calendar-day';
    await p.locator(target + '[data-date="' + key + '"] ' + card).waitFor();
    await saved(p);
    const stored = JSON.parse((await read(p)).find(n => n.id === '1').databaseData);
    assert.deepEqual(stored.values, { ...entry.values, day: key });
    await p.reload();
    await p.locator(target + '[data-date="' + key + '"] ' + card).waitFor();
    assert.equal(await panel.count(), 0);
    await p.context().close();
  }
  console.log('PASS undated entries, mouse and touch scheduling, date persistence');
};

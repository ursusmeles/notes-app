const assert = require('node:assert/strict');

module.exports = async ({ browser, pageFor, note, shot }) => {
  for (const phone of [false, true]) {
    const p = await pageFor(browser, Array.from({ length: 40 }, (_, i) => note(i, 'Notatka ' + i)), phone);
    const drawer = p.locator('.note-drawer');
    await drawer.waitFor();
    await p.evaluate(() => document.fonts.ready);
    const gaps = await drawer.evaluate(el => {
      const bounds = selector => el.querySelector(selector).getBoundingClientRect();
      return [
        bounds('.library-header').bottom - bounds('.library-actions').bottom,
        bounds('.search-trigger .button-face').top - bounds('.archive-divider').top,
      ];
    });
    assert.ok(gaps.every(px => px >= 10), 'Sidebar controls need breathing room ' + gaps);
    const visible = await drawer.locator('.library-body').evaluate(el => {
      el.scrollTop = el.scrollHeight;
      return el.querySelector('.tree-row:last-child').getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1;
    });
    assert.ok(visible);
    await shot(p, phone ? 'sidebar-mobile' : 'sidebar-desktop');
    await p.context().close();
  }
  console.log('PASS desktop and touch sidebar padding, last note remains reachable');
};

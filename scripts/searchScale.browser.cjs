const assert = require('node:assert/strict');

module.exports = async ({ browser, pageFor, note }) => {
  const taskCount = 100;
  const notes = Array.from({ length: 1000 }, (_, i) => ({
    ...note(i, (i % 2 ? 'List ' : '') + 'Łódź ' + i,
      i < taskCount ? Array.from({ length: 10 }, (_, j) => '- [ ] Check ' + i + '-' + j).join('\n') : 'Plain writing in Łódź.'),
    updatedAt: i + 1,
  }));
  notes[731].markdown = 'Quartz turtle';
  const p = await pageFor(browser, notes);
  const bench = await p.evaluate(async () => {
    const { rankNotes, prepareHeaders } = await import('/src/rankNotes.ts');
    const { indexMarkdown } = await import('/src/indexMarkdown.ts');
    const headers = Array.from({ length: 12000 }, (_, i) => ({
      id: String(i), title: i % 4 === 0 ? 'Projekt Łódź' : 'Notatka ' + i, updatedAt: i,
    }));
    const index = new Map(headers.map(n => [n.id, { ...n, display: 'Zadanie Łódź', folded: 'zadanie lodz' }]));
    const ranking = prepareHeaders(headers);
    const start = performance.now();
    let result;
    for (let i = 0; i < 30; i++) result = rankNotes(ranking, ['proj', 'zadan', 'lodz'][i % 3], index, 30);
    const ranked = performance.now();
    for (let i = 0; i < 1000; i++) indexMarkdown({ id: String(i), updatedAt: i, markdown: 'Visit Łódź on Friday.\n\nWalk to the park.' });
    const indexed = performance.now();
    const data = 'data:image/png;base64,QQ==';
    const markdown = '![](' + data + ')\n\n- [ ] First\n- [x] Second\n\n' +
      '![](' + data + ')\n\n- [ ] Third\n\n    - [x] Nested';
    const rich = indexMarkdown({ id: 'list', updatedAt: 0, markdown });
    const probe = prepareHeaders(['Two', 'Łódź', 'To Łódź', 'Two', 'Stale'].map((title, i) => ({
      id: String(i), title, updatedAt: i === 4 ? -1 : i,
    })));
    const page = rankNotes(probe, 'lodz', index, 3);
    return { rankingMs: Math.round(ranked - start), plainMs: Math.round(indexed - ranked), page,
      total: result.total, top: result.hits[0], count: result.hits.length,
      tasks: rich.tasks.map(t => [t.label, markdown[t.offset]]) };
  });
  assert.equal(bench.total, 12000);
  assert.equal(bench.count, 30);
  assert.equal(bench.top.id, '11996');
  assert.equal(bench.top.repeated, true);
  assert.equal(bench.page.total, 4);
  assert.deepEqual(bench.page.hits.map(n => [n.id, n.repeated]), [['1', false], ['2', false], ['3', true]]);
  assert.deepEqual(bench.tasks, [['First', ' '], ['Second', 'x'], ['Third', ' '], ['Nested', 'x']]);
  console.log('Search scale: 30 queries on 12,000 titles and bodies (ms), 1,000 plain projections (ms):', bench.rankingMs, bench.plainMs);
  await p.keyboard.press('Control+k');
  const field = p.locator('.search-field input');
  await field.fill('check');
  await p.locator('.search-results[aria-busy=false]').waitFor();
  const results = p.locator('.search-result');
  assert.equal(await results.count(), 30);
  assert.equal(await results.first().getAttribute('aria-setsize'), String(taskCount));
  await p.locator('.search-close').click();
  await field.waitFor({ state: 'detached' });
  await p.keyboard.press('Control+p');
  await field.fill('lod');
  await p.locator('.search-result[data-search-id="998"]').waitFor();
  assert.equal(await results.count(), 30);
  assert.equal(await results.first().getAttribute('aria-setsize'), '1000');
  assert.equal(await results.first().getAttribute('data-search-id'), '998');
  await p.locator('.search-close').click();
  await field.waitFor({ state: 'detached' });
  const start = Date.now();
  await p.getByRole('button', { name: 'Wszystkie zadania', exact: true }).click();
  await p.locator('.task-row').last().waitFor();
  assert.equal(await p.locator('.task-group').count(), taskCount);
  assert.equal(await p.locator('.task-row').count(), taskCount * 10);
  const opened = Date.now();
  await p.locator('.task-row input').first().click();
  await p.waitForFunction(count => document.querySelectorAll('.task-row').length === count, taskCount * 10 - 1);
  console.log('PASS 1,000 notes, title and full-text ranking, task offsets, 1,000 task rows. Open and toggle (ms):', opened - start, Date.now() - opened);
  await p.locator('.task-source').first().click();
  await p.locator('.ProseMirror').waitFor();
  await p.addInitScript(() => {
    window.Worker = new Proxy(Worker, { construct(target, args) {
      if (String(args[0]).includes('indexWorker')) throw new Error('No module workers');
      return Reflect.construct(target, args);
    } });
    const get = IDBObjectStore.prototype.get;
    window.attempts = 0;
    IDBObjectStore.prototype.get = function(key) {
      if (this.name === 'notes' && key[1] === '731' && ++window.attempts === 1) throw new DOMException('Transient read error');
      return get.call(this, key);
    };
  });
  await p.reload();
  await p.locator('.tree-row').first().waitFor();
  await p.keyboard.press('Control+k');
  await field.fill('quartz');
  await p.locator('.search-result[data-search-id="731"]').waitFor();
  assert.equal(await p.evaluate(() => window.attempts), 2);
  console.log('PASS fallback without module workers retries a failed body read');
  await p.context().close();
};

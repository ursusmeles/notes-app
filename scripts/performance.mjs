// Production-only, isolated, repeatable browser workloads. No real notes or network.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';

const repeats = Number(process.env.NOTES_RUNS ?? 3);
assert.ok(Number.isInteger(repeats) && repeats > 0, 'NOTES_RUNS must be a positive integer');
const profile = process.env.NOTES_PROFILE;
assert.ok(!profile || ['desktop','touch'].includes(profile), 'Choose desktop or touch');
const librarySize = 1000;
const body = Array.from({ length: 60 }, (_, i) =>
  ['## Section ' + i, ...Array.from({ length: 6 }, (_, j) =>
    'Paragraph ' + i + '.' + j + ' has **bold** and *italic* words. ' + 'Some more writing in the notebook. '.repeat(3)),
  '- [ ] Book train tickets\n- [x] Get supplies', '```js\nconst stop = ' + i + '\n```'].join('\n\n')).join('\n\n');
const notes = Array.from({length: librarySize}, (_, i) => ({
  id: String(i + 1), title: 'Notebook page ' + i, updatedAt: i + 1, position: i, icon: null,
  font: 'sans', parentId: null, archivedAt: null, markdown: i === 0 ? body : 'Text in a short document ' + i,
}));
const previewServer = await preview({
  configFile: false, build: { outDir: resolve(process.argv[2] || 'dist') },
  preview: { host: '127.0.0.1', port: 4191, open: false }, logLevel: 'error',
});
const origin = previewServer.resolvedUrls.local[0];
let browser;
function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = (sorted.length - 1) / 2;
  return (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2;
}

async function sample(phone) {
  const context = await browser.newContext({
    serviceWorkers: 'block', viewport: phone ? {width:390,height:844} : {width:1280,height:840},
    isMobile: phone, hasTouch: phone, locale: 'en-GB',
  });
  const errors = [];
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(seed => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('offline-notes-v0', JSON.stringify({notes: seed, checkpoint:null}));
      localStorage.setItem('seeded','1');
    }
    const observer = new MutationObserver(() => {
      if (!window.sidebarTime && document.querySelector('.tree-row')) window.sidebarTime = performance.now();
      if (document.querySelector('.ProseMirror p')) {
        window.editorTime = performance.now();
        observer.disconnect();
      }
    });
    observer.observe(document, {childList:true,subtree:true});
    window.timings = [];
    document.addEventListener('beforeinput', () => {
      const t = performance.now();
      requestAnimationFrame(() => setTimeout(() => window.timings.push(performance.now()-t), 0));
    }, true);
  }, notes);
  await page.goto(origin);
  const target = page.locator('.tree-row[data-note-id="1"] .note-row');
  await target.waitFor();
  if (phone) await target.click();
  const first = page.locator('.ProseMirror p').first();
  await first.waitFor();
  const startup = await page.evaluate(() => ({
    sidebarMs: window.sidebarTime, editorMs: window.editorTime,
    scriptKiB: performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.js')).reduce((n,r)=>n+r.decodedBodySize,0)/1024,
  }));
  await first.click();
  await page.keyboard.press('End');
  await page.waitForTimeout(600);
  const start = await metrics();
  const characters = 'That path leads into the valley.';
  await page.keyboard.type(characters, {delay: 42});
  await page.waitForTimeout(450);
  const end = await metrics();
  const timings = (await page.evaluate(() => window.timings)).sort((a,b)=>a-b);
  assert.equal(timings.length, characters.length);
  assert.ok((await first.innerText()).includes(characters));
  const result = {...startup, taskMsPerKey:1000*(end.TaskDuration-start.TaskDuration)/characters.length,
    layouts:end.LayoutCount-start.LayoutCount, inputP50:median(timings), inputP95:timings[Math.ceil(.95*timings.length)-1]};
  if (!phone) {
    await page.locator('.tree-row[data-note-id="2"] .note-row').click();
    await page.locator('.ProseMirror').getByText('Text in a short document 1',{exact:true}).waitFor();
    await target.click();
    await page.locator('.ProseMirror p').filter({hasText:characters}).first().waitFor();
  }
  assert.deepEqual(errors, []);
  await context.close();
  return result;
}
try {
  browser = await chromium.launch({executablePath:process.env.NOTES_CHROME});
  const layouts = profile ? [profile === 'touch'] : [false, true];
  for (const phone of layouts) {
    const results = [];
    for (let i = 0; i < repeats; i++) results.push(await sample(phone));
    const summary = Object.fromEntries(Object.keys(results[0]).map(key => [key, +median(results.map(r=>r[key])).toFixed(1)]));
    console.log(JSON.stringify({profile:phone ? 'touch' : 'desktop', runs:repeats, ...summary}));
  }
} finally {
  await browser?.close();
  previewServer.httpServer.closeAllConnections();
  await previewServer.close();
}

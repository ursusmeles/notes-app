const assert = require('node:assert/strict');

const prose = [
  'Zaczynamy o świcie, zanim na Długim Targu pojawią się pierwsze wycieczki. Tym razem zabieram tylko jeden obiektyw.',
  'Najbardziej zależy mi na odbiciach w wodzie i miękkim świetle na fasadach.',
  '## Poranek nad Motławą',
  'Z dworca idziemy w stronę rzeki. Po drodze trzy krótkie przystanki:',
  '- **Mariacka** — kamienne przedproża\n- **Długie Pobrzeże** — widok na Żuraw\n  - Przejść kładką na Ołowiankę\n  - Zrobić panoramę z drugiego brzegu\n- **Stocznia** — ostatnie kadry przed południem',
  'Na kawę zatrzymamy się przy hali targowej.',
  '9. Port\n10. Stare Miasto',
  'Kolejne zdjęcia',
  '99. Nabrzeże\n100. Panorama',
  '> [!CALLOUT blue]\n>\n> **Niebieska godzina**\n>\n> Statyw przyda się jeszcze wieczorem. Zostawmy go w szafce na dworcu.',
  '### Do spakowania',
  '- [x] Aparat i obiektyw 35 mm\n- [ ] Zapasowa bateria\n- [ ] Filtr polaryzacyjny',
  '---',
  '## Po południu',
  ':::toggle\n### Droga na plażę\n\nTramwajem do Brzeźna, później pieszo do mola.\n:::',
  ':::toggle{collapsed=true}\n### Wariant na deszcz\n\nEuropejskie Centrum Solidarności.\n:::',
  '## Powrót',
  '> Ostatni pociąg odjeżdża o 20.15.\n>\n> Bilety mamy już w telefonie.',
  'Kopie zdjęć robimy po powrocie.',
  '~~~sh\nmkdir -p gdansk/wybrane\n~~~',
  '# Odbitki', '## Wymiary', 'Formaty do sprawdzenia w drukarni.',
  '| Papier | Format |\n| --- | --- |\n| Matowy | 20 × 30 cm |\n| Satyna | 30 × 40 cm |',
  '::::columns\n:::column\n### Kolor\n\nWschód słońca\n:::\n\n:::column\n### Czerń i biel\n\nStocznia\n:::\n::::',
  'Na koniec wybierzemy sześć zdjęć.',
].join('\n\n');

// Check actual box edges. Margin collapse, ProseMirror widgets and hidden
// nodes can all change the result without changing computed margin values.
async function verify(editor, phone) {
  const values = await editor.evaluate(e => {
    const rect = el => el.getBoundingClientRect();
    const box = selector => rect(e.querySelector(selector));
    const gap = selector => {
      const el = e.querySelector(selector);
      return rect(el).top - rect(el.previousElementSibling).bottom;
    };
    const numbered = Array.from(e.querySelectorAll(':scope > ol'), list => {
      const labels = Array.from(list.querySelectorAll('.label.ordered'));
      const range = document.createRange();
      const rows = labels.map(label => {
        range.selectNodeContents(label);
        const marker = range.getBoundingClientRect();
        const lines = range.getClientRects().length;
        range.selectNodeContents(label.closest('li').querySelector('p'));
        const text = range.getClientRects()[0];
        return { lines, aligned: Math.abs(marker.top - text.top) < 1, end: marker.right, start: text.left };
      });
      return { labels: labels.map(label => label.textContent), aligned: rows.every(row =>
        row.lines === 1 && row.aligned && row.end === rows[0].end && row.start === rows[0].start && row.end < row.start) };
    });
    const columns = box('.note-columns');
    const [left, right] = Array.from(e.querySelectorAll('.note-column'), rect);
    const rule = box('hr');
    return {
      numbered, start: box(':scope > p').top - rect(e).top,
      text: gap(':scope > p + p'),
      heading: gap('p + h2'), lead: gap('h2 + p'),
      intro: gap('p + ul'), afterList: gap('ul + p'),
      nextItem: gap('.milkdown-list-item-block + .milkdown-list-item-block'),
      nested: gap('li ul'),
      marker: Math.round(box('li .label-wrapper').height - box('li p').height),
      callout: gap('.note-callout'), inset: gap('.callout-content p + p'),
      minor: gap('.note-callout + h3'),
      breakBefore: gap('hr') + (rule.height - 1) / 2,
      breakAfter: gap('hr + h2') + (rule.height - 1) / 2,
      toggle: gap('h2 + .toggle-section'), body: gap('.toggle-content > p'),
      open: gap('.toggle-section + .toggle-section'), closed: gap('.toggle-section + h2'),
      quote: gap('blockquote'), quoteText: gap('blockquote p + p'), afterQuote: gap('blockquote + p'),
      code: gap('.note-code-block'), section: gap('.note-code-block + h1'), pair: gap('h1 + h2'),
      table: gap('.simple-table'), columns: gap('.note-columns'), end: gap('.note-columns + p'),
      flushLeft: columns.left === rect(e).left, flushRight: columns.right === rect(e).right,
      stacked: right.top > left.top,
      contentStart: box('.note-column h3').top - left.top,
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  for (const [name,n] of Object.entries(values)) {
    if (typeof n === 'number') values[name] = Math.round(n * 100) / 100;
  }
  assert.deepEqual(values, {
    numbered:[{labels:['9.','10.'],aligned:true},{labels:['99.','100.'],aligned:true}],
    start:20, text:12, heading:32, lead:8, intro:8, afterList:16, nextItem:4, nested:4, marker:0,
    callout:16, inset:8, minor:24, breakBefore:24, breakAfter:24,
    toggle:12, body:8, open:16, closed:12, quote:16, quoteText:8, afterQuote:16,
    code:12, section:40, pair:12, table:20, columns:20, end:20,
    flushLeft:true, flushRight:true, stacked:phone, contentStart:0, overflow:false,
  });
}

module.exports = async function spacing({browser,pageFor,note}) {
  const fixture = await browser.newPage();
  const coverImage = await fixture.evaluate(() => document.createElement('canvas').toDataURL('image/webp'));
  await fixture.close();
  for (const phone of [false,true]) {
    const coverData = JSON.stringify({kind:'upload',image:coverImage,x:50,y:50});
    const page = await pageFor(browser, [{...note(1,'Weekend w Gdańsku',prose),coverData}], phone);
    const editor = page.locator('.ProseMirror');
    if (phone) await page.locator('.tree-row .note-row').first().tap();
    await editor.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(210);
    const coverGap = await page.locator('.note-cover').evaluate(cover =>
      cover.getBoundingClientRect().top - document.querySelector('.editor-nav').getBoundingClientRect().bottom);
    assert.equal(Math.round(coverGap),2);
    await verify(editor,phone);
    if (process.env.NOTES_PREVIEWS) {
      const name = phone ? 'prose-mobile' : 'prose-desktop';
      await page.screenshot({path:process.env.NOTES_PREVIEWS+'/'+name+'.png',fullPage:true,animations:'disabled'});
    }

    const tasks = editor.locator(':scope > ul').last();
    await tasks.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
    for (const label of ['Pokaż licznik','Ukryj ukończone']) {
      await tasks.locator(':scope > .list-tools button').click();
      await page.locator('.block-tools').getByRole('button',{name:label}).click();
    }
    const first = tasks.locator('.milkdown-list-item-block:visible').first();
    assert.equal((await first.boundingBox()).y, (await tasks.boundingBox()).y);
    assert.ok(await first.evaluate(el => parseFloat(getComputedStyle(el).paddingInlineEnd) >= 60));
    await editor.locator('h2 .heading-fold').first().click();
    await editor.locator('.section-folded').first().waitFor({state:'attached'});
    const headings = await editor.locator(':scope > h2:visible').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect()));
    assert.equal(Math.round(headings[1].top - headings[0].bottom),12);

    if (!phone) {
      // The standalone reader starts without loading the editor bundle.
      await page.route('**/api/shares/*',route=>route.fulfill({json:{...note(1,'Gdańsk',prose),font:'mono'}}));
      await page.goto(new URL('/s/abcdefghijklmnop',page.url()).href);
      await page.locator('.shared-note .ProseMirror[contenteditable=false]').waitFor();
      await verify(editor,false);
    }
    await page.context().close();
  }

  const image = '![Widok](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=)';
  const file = '[Plan.txt](notes://file/' + 'a'.repeat(64) + '/12/Plan.txt)';
  const link = '[Gdańsk](https://example.test/ "notes:bookmark-label")';
  const extra = ['> ~~~notes-child-list\n> *\n> ~~~','# Plany','Zdjęcia',image,
    ':::gallery\n'+image+'\n\n'+image+'\n:::', file,file,link,link,
    'Lista','1. Północ\n2. Południe','Koniec'].join('\n\n');
  const p = await pageFor(browser,[note(1,'Wyjazdy',extra),{...note(2,'Trasa'),parentId:'1'}]);
  await p.locator('.child-links').waitFor();
  const editor = p.locator('.ProseMirror');
  await editor.locator('.media-grid').waitFor();
  await p.locator('.note-file-block .attachment-row').first().waitFor();
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(document.getAnimations().filter(a =>
      a.effect?.getTiming().iterations !== Infinity).map(a => a.finished));
  });
  const gaps = await editor.evaluate(e => {
    const gap = selector => {
      const el = e.querySelector(selector);
      return Math.round(el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().bottom);
    };
    return {
      subnotes: Math.round(e.querySelector('[hidden] + h1').getBoundingClientRect().top -
        document.querySelector('.child-links').getBoundingClientRect().bottom),
      image: gap('.note-image-block'), gallery: gap('.note-gallery-block'),
      file: gap('.note-file-block'), nextFile: gap('.note-file-block + .note-file-block'),
      bookmarks: gap('p:has(> a[data-bookmark]) + p:has(> a[data-bookmark])'),
      numbered: gap('ol'), end: gap('ol + p'),
    };
  });
  assert.deepEqual(gaps,{subnotes:32,image:20,gallery:20,file:20,nextFile:8,bookmarks:8,numbered:8,end:16});
  await p.context().close();
  console.log('PASS desktop, phone, shared reader, nested prose, collapsed sections and column width');
};

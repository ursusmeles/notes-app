const assert = require('node:assert/strict');

async function transfer(page, kind, count) {
  await page.locator('.ProseMirror').evaluate(async (editor, { kind, count }) => {
    const data = new DataTransfer();
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 360;
    const c = canvas.getContext('2d');
    for (let i = 0; i < count; i++) {
      const hue = [222, 12, 144, 310, 260][i];
      const gradient = c.createLinearGradient(0, 0, 400, 290);
      gradient.addColorStop(0, 'hsl(' + hue + ',38%,18%)');
      gradient.addColorStop(1, 'hsl(' + hue + ',52%,72%)');
      c.fillStyle = gradient;
      c.fillRect(0, 0, 480, 360);
      c.fillStyle = 'rgba(255,255,255,.32)';
      c.beginPath();
      c.arc(360 - i * 58, 240 - i * 25, 136, 0, 2 * Math.PI);
      c.fill();
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      data.items.add(new File([blob], 'image' + i + '.png', {type: 'image/png'}));
    }
    const rect = editor.querySelector('p').getBoundingClientRect();
    const options = { bubbles: true, cancelable: true, clipboardData: data, dataTransfer: data,
      clientX: rect.left + 18, clientY: rect.top + 10 };
    editor.dispatchEvent(kind === 'paste' ? new ClipboardEvent('paste', options) : new DragEvent('drop', options));
  }, { kind, count });
}

module.exports = async function media({ browser, pageFor, note, read, shot, waitForStorage }) {
  const file = { id:'b'.repeat(64), size:1024, type:'text/plain', name:'Plan (Łódź) [1].txt' };
  const existing = { ...note(2,'Archiwum projektu','Załączony plan'), databaseData:JSON.stringify({ files:[file] }) };
  const p = await pageFor(browser, [note(1,'Studium koloru','Próby tonalne\n\nMateriały'), existing]);
  const editor = p.locator('.ProseMirror');
  await editor.locator('p').first().click();
  await p.keyboard.press('End');
  await transfer(p, 'paste', 4);
  const gallery = editor.locator('.media-grid');
  await gallery.locator('button').nth(3).waitFor();
  assert.ok((await gallery.boundingBox()).width > (await editor.boundingBox()).width);
  await gallery.locator('button').nth(1).click();
  const lightbox = p.locator('dialog.media-lightbox[open]');
  await lightbox.waitFor();
  await p.keyboard.press('ArrowRight');
  assert.equal(await lightbox.locator('.media-strip [aria-current]').getAttribute('aria-label'),'Obraz 3 z 4');
  await lightbox.locator('.media-previous').click();
  await lightbox.locator('.media-strip button').last().click();
  await lightbox.getByLabel('Powiększ obraz').click();
  await lightbox.getByLabel('Pomniejsz obraz').click();
  await p.keyboard.press('Escape');
  await lightbox.waitFor({state:'hidden'});
  await gallery.hover();
  await p.getByLabel('Edytuj galerię').click();
  const dialog = p.locator('dialog.media-options[open]');
  await dialog.getByLabel('Podpis obrazu').fill('Pierwszy kadr');
  await dialog.getByLabel('Przesuń obraz w prawo').click();
  await dialog.getByText('Zapisz').click();
  await gallery.locator('button[title="Pierwszy kadr"]:nth-child(2)').waitFor();
  await editor.locator('p').last().click();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('/plik');
  const picker = p.waitForEvent('filechooser');
  await p.locator('.desktop-editor-menu').getByText('Plik', {exact:true}).click();
  await (await picker).setFiles({name:file.name,mimeType:'text/plain',buffer:Buffer.from('Zawartość')});
  await editor.locator('.note-file-block').waitFor();
  await waitForStorage(p, async () => {
    const n = (await (await import('/src/notes.ts')).listNotes('default',['1']))[0];
    return n.markdown.includes('notes://file/') && n.markdown.includes('Pierwszy kadr') && n.databaseData;
  });
  const persisted = (await read(p)).find(n=>n.id==='1');
  assert.equal(JSON.parse(persisted.databaseData).files[0].name, file.name);
  assert.match(persisted.markdown,/:::gallery/);
  await p.reload();
  await gallery.locator('button').nth(3).waitFor();
  await editor.locator('.note-file-block .attachment-name').waitFor();
  assert.equal(await editor.locator('.note-file-block .attachment-name').innerText(),file.name);
  await shot(p, 'media-gallery');
  await p.locator('button[aria-label="Opcje notatki"]').click();
  await p.getByText('Tryb czytania', {exact:true}).click();
  await p.locator('main[data-reading]').waitFor();
  await p.locator('.media-tools').waitFor({state:'hidden'});
  await gallery.locator('button').nth(1).click();
  await lightbox.locator('.media-caption').waitFor();
  assert.equal(await lightbox.locator('.media-caption').innerText(), 'Pierwszy kadr');
  await shot(p,'media-lightbox');
  await p.keyboard.press('Escape');
  await p.locator('button[aria-label="Opcje notatki"]').click();
  await p.locator('.note-actions-menu').getByText('Edytuj',{exact:true}).click();
  const block = editor.locator('.note-file-block');
  await block.hover();
  const download = p.waitForEvent('download');
  await block.locator('[aria-label^="Pobierz:"]').click();
  assert.equal((await download).suggestedFilename(),file.name);
  await block.locator('.note-action-delete').click();
  await block.waitFor({state:'hidden'});
  await waitForStorage(p, async () => {
    const n = (await (await import('/src/notes.ts')).listNotes('default',['1']))[0];
    return !n.markdown.includes('notes://file/') && !JSON.parse(n.databaseData ?? '{}').files?.length;
  });
  await transfer(p,'drop',1);
  await editor.locator('.media-single').waitFor();
  await editor.locator('.media-single').hover();
  await p.getByLabel('Edytuj obraz',{exact:true}).click();
  await dialog.locator('[type="range"]').fill('61');
  await dialog.getByLabel('Podpis obrazu').fill('Zrzut');
  await dialog.getByText('Zapisz').click();
  await editor.locator('figcaption').waitFor();
  await waitForStorage(p, async () => {
    const n = (await (await import('/src/notes.ts')).listNotes('default',['1']))[0];
    return n.markdown.includes('Zrzut') && n.markdown.includes('0.61');
  });
  await p.locator('.tree-row[data-note-id="2"] .note-row').click();
  await block.waitFor();
  assert.equal(await block.locator('.attachment-name').innerText(),file.name);
  await block.hover();
  await block.locator('.note-action-delete').click();
  await block.waitFor({state:'hidden'});
  await waitForStorage(p, async () => {
    const n = (await (await import('/src/notes.ts')).listNotes('default',['2']))[0];
    return !JSON.parse(n.databaseData ?? '{}').files?.length;
  });
  await editor.locator('p').first().click();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('/galeria');
  await p.locator('.desktop-editor-menu').getByText('Galeria', {exact:true}).click();
  await editor.getByText('Wybierz obrazy').waitFor();
  const fileChooser = p.waitForEvent('filechooser');
  await editor.getByText('Wybierz obrazy').click();
  const data = Buffer.from(await p.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]), 'base64');
  await (await fileChooser).setFiles([1,2].map(n=>({name:'Miniatura '+n+'.png',mimeType:'image/png',buffer:data})));
  await gallery.locator('button').nth(1).waitFor();
  await p.context().close();

  const mobile = await pageFor(browser,[persisted],true);
  await mobile.locator('.tree-row .note-row').first().click();
  const strip = mobile.locator('.media-grid');
  await strip.waitFor();
  assert.ok(await strip.evaluate(el=>el.scrollWidth>el.clientWidth && el.firstChild.offsetTop === el.lastChild.offsetTop));
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
  await shot(mobile,'media-slider');
  await strip.locator('button').first().tap();
  const stage = mobile.locator('.media-stage');
  await stage.waitFor();
  const cdp = await mobile.context().newCDPSession(mobile);
  for (const [type,x] of [['touchStart',270],['touchMove',210],['touchMove',125],['touchEnd',0]]) {
    await cdp.send('Input.dispatchTouchEvent',{type, touchPoints:x?[{x,y:410}]:[]});
  }
  await mobile.locator('.media-lightbox .media-caption').waitFor();
  await shot(mobile,'media-lightbox-mobile');
  await mobile.context().close();
  console.log('PASS image paste/drop/resize, gallery, touch lightbox, reading mode and inline offline file roundtrip');
};

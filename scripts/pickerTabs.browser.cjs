const assert = require('node:assert/strict');

// Inspect a frame during the resize, then reverse without waiting for it to finish.
async function resize(dialog) {
  await dialog.evaluate(el => Promise.allSettled(el.getAnimations().map(a=>a.finished)));
  const sizes = await dialog.evaluate(el => {
    const animation = () => el.getAnimations().find(a=>a.id==='tab-resize');
    const before = el.getBoundingClientRect();
    const current = el.querySelector('[data-modal-tab][aria-pressed=true]');
    const top = current.getBoundingClientRect().top;
    el.querySelector('[data-modal-tab][aria-pressed=false]').click();
    const motion = animation();
    const after = motion ? parseFloat(motion.effect.getKeyframes().at(-1).height) : el.getBoundingClientRect().height;
    if (motion) {
      motion.pause();
      motion.currentTime = motion.effect.getTiming().duration * 0.25;
    }
    const mid = el.getBoundingClientRect();
    const shift = current.getBoundingClientRect().top - top;
    current.click();
    const start = el.getBoundingClientRect().height;
    animation()?.finish();
    return {before:before.height,after,mid:mid.height,start,shift,end:el.getBoundingClientRect().height};
  });
  const {before,after,mid,start,shift,end} = sizes;
  assert.ok(mid > Math.min(before,after) && mid < Math.max(before,after), JSON.stringify(sizes));
  assert.ok(Math.abs(start-mid)<1 && Math.abs(shift)<1 && Math.abs(end-before)<1, JSON.stringify(sizes));
}

module.exports = async function pickerTabs({browser,pageFor,note,read,shot}) {
  const image = 'data:image/webp;base64,'+require('node:fs').readFileSync('src/assets/covers/winter.webp').toString('base64');
  const coverData = JSON.stringify({kind:'upload',image,illustration:'winter',x:30,y:70});
  const p = await pageFor(browser,[{...note(1),coverData}],true);
  await p.locator('.tree-row .note-row').first().tap();
  await p.locator('.page-icon-button').tap();
  const picker = p.locator('.icon-picker');
  await picker.locator('.emoji-grid').waitFor();
  await resize(picker);
  await p.emulateMedia({reducedMotion:'reduce'});
  await picker.getByText('Ikony',{exact:true}).tap();
  assert.equal(await picker.evaluate(el=>el.getAnimations().some(a=>a.id==='tab-resize')),false);
  await p.keyboard.press('Escape');
  await picker.waitFor({state:'hidden'});
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.locator('.cover-open').tap();
  await p.getByRole('button',{name:'Zmień kadr'}).tap();
  await p.locator('.cover-frame[data-crop]').waitFor();
  await p.locator('.cover-actions').getByText('Anuluj').tap();
  await p.locator('.cover-open').tap();
  await p.getByRole('button',{name:'Zmień okładkę'}).tap();
  const dialog = p.locator('.cover-dialog');
  await dialog.locator('.cover-illustrations').waitFor();
  await resize(dialog);
  assert.equal(await dialog.locator('.cover-frame:is([data-crop],[tabindex])').count(),0);
  assert.equal(await dialog.locator('input:focus').count(),0);
  const items = dialog.locator('.cover-illustrations button');
  await items.last().tap();
  await dialog.locator('.cover-illustrations li:last-child button[aria-pressed=true]').waitFor();
  await shot(p,'winter-picker');
  await dialog.locator('footer .db-primary').tap();
  await dialog.waitFor({state:'hidden'});
  const selected = JSON.parse((await read(p))[0].coverData);
  assert.ok(selected.illustration && selected.illustration !== 'winter' && selected.image.startsWith('data:image/webp;base64,'));
  await shot(p,'winter-mobile');
  await p.context().close();
  console.log('PASS mobile modal height, reversal, stable tabs, reduced motion, cover controls and illustration saving');
};

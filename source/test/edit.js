const { launch, openPdf, savedBytes } = require('./harness');
const fs = require('fs');

(async () => {
  const { browser, page, errors } = await launch({ width: 1200, height: 1500 });
  await openPdf(page, __dirname + '/sample.pdf');
  const pbox = await page.locator('.page').nth(0).boundingBox();
  const at = (fx, fy) => [pbox.x + fx * pbox.width, pbox.y + fy * pbox.height];
  const objs = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__pdfnotes.S.pages.map((p) => p.objects))));
  const drag = async ([x1, y1], [x2, y2], opts = {}) => {
    await page.mouse.move(x1, y1); await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 4 });
    await page.mouse.up();
  };

  // 1. rectangle via toolbar button + drag
  await page.click('[data-tool="rect"]');
  await drag(at(0.1, 0.55), at(0.35, 0.68));
  // 2. ellipse (keyboard shortcut), 3. triangle, 4. arrow, 5. axes
  await page.keyboard.press('o');
  await drag(at(0.42, 0.55), at(0.62, 0.68));
  await page.click('[data-tool="triangle"]');
  await drag(at(0.7, 0.55), at(0.88, 0.68));
  await page.keyboard.press('a');
  await drag(at(0.12, 0.75), at(0.4, 0.82));
  await page.keyboard.press('x');
  await drag(at(0.5, 0.72), at(0.78, 0.92));

  // 6. text
  await page.keyboard.press('t');
  await page.mouse.click(...at(0.1, 0.45));
  await page.keyboard.type('Hello Σ √2 ≤ x²\nsecond line');
  await page.keyboard.press('Escape');

  // 7. image (generate a PNG in the page, then insert as if pasted)
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 160;
    const g = c.getContext('2d'); g.fillStyle = '#ffd54f'; g.fillRect(0, 0, 300, 160);
    g.fillStyle = '#e53935'; g.beginPath(); g.arc(80, 80, 50, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1e88e5'; g.fillRect(170, 30, 100, 100);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await window.__pdfnotes.insertImageBlob(blob, { page: 0, x: 480, y: 300 });
  });
  await page.waitForTimeout(200);

  let o = await objs();
  console.log('page0 objects:', o[0].map((x) => `${x.type}${x.shape ? ':' + x.shape : ''}`).join(', '));

  // 8. select rectangle, resize via SE handle, rotate via rot handle, recolour
  const rectId = o[0][0].id;
  await page.evaluate((id) => window.__pdfnotes.select(0, id), rectId);
  await page.waitForTimeout(100);
  const se = await page.locator('[data-handle="se"]').boundingBox();
  await drag([se.x + se.width / 2, se.y + se.height / 2], [se.x + 60, se.y + 40]);
  const rot = await page.locator('[data-handle="rot"]').boundingBox();
  await drag([rot.x + rot.width / 2, rot.y + rot.height / 2], [rot.x + 120, rot.y + 40]);
  await page.fill('#pSw', '4');
  await page.evaluate(() => { const i = document.getElementById('pFill'); i.value = '#ffcc80'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  o = await objs();
  const r = o[0][0];
  console.log('rect after edits:', JSON.stringify({ x: r.x.toFixed(1), y: r.y.toFixed(1), w: r.w.toFixed(1), h: r.h.toFixed(1), rot: r.rot, fill: r.fill, sw: r.sw }));
  await page.screenshot({ path: '/tmp/pn-edit1.png' });

  // 9. undo / redo
  const before = (await objs())[0].length;
  await page.evaluate(() => window.__pdfnotes.undo());
  await page.evaluate(() => window.__pdfnotes.undo());
  const afterUndo = await objs();
  await page.evaluate(() => { window.__pdfnotes.redo(); window.__pdfnotes.redo(); });
  const afterRedo = await objs();
  console.log('undo/redo rect fill:', afterUndo[0][0].fill, '->', afterRedo[0][0].fill, '| count', before);

  // 10. draw something on page 2 and 3 too
  await page.evaluate(() => window.__pdfnotes.goToPage(2));
  await page.waitForTimeout(500);
  const p2 = await page.locator('.page').nth(1).boundingBox();
  await page.keyboard.press('r');
  await drag([p2.x + 0.1 * p2.width, p2.y + 0.1 * p2.height], [p2.x + 0.3 * p2.width, p2.y + 0.2 * p2.height]);
  await page.evaluate(() => window.__pdfnotes.goToPage(3));
  await page.waitForTimeout(500);
  const p3 = await page.locator('.page').nth(2).boundingBox();
  await page.keyboard.press('r');
  await drag([p3.x + 0.1 * p3.width, p3.y + 0.1 * p3.height], [p3.x + 0.3 * p3.width, p3.y + 0.2 * p3.height]);

  // 11. save
  const saved = await page.evaluate(() => window.__pdfnotes.cmdSave(false));
  console.log('save returned', saved, 'dialogs:', await page.evaluate(() => window.__dialogs));
  await savedBytes(page, '/tmp/pn-saved.pdf');
  console.log('saved size', fs.statSync('/tmp/pn-saved.pdf').size, 'orig', fs.statSync(__dirname + '/sample.pdf').size);
  console.log('errors:', errors.filter((e) => !e.includes('404')).length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

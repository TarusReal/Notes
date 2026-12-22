// Arrows with an open tip: the checkbox, remembered for the next arrow, saved and reopened.
const { launch, openPdf, savedBytes } = require('./harness');
(async () => {
  const { browser, page, errors } = await launch({ width: 1200, height: 900 }); await openPdf(page, __dirname + '/sample.pdf');
  const b = await page.locator('.page').first().boundingBox();
  const arrow = async (x, y) => { await page.keyboard.press('a'); await page.mouse.move(b.x + x, b.y + y); await page.mouse.down(); await page.mouse.move(b.x + x + 120, b.y + y - 60, { steps: 4 }); await page.mouse.up(); };
  await arrow(560, 330); await page.click('#pOpenTip'); await page.mouse.click(b.x + 20, b.y + 20);
  await arrow(560, 430); await page.selectOption('#pDash', 'dashed'); await page.fill('#pSw', '5'); await page.click('#pArrowStart'); await page.mouse.click(b.x + 20, b.y + 20);
  await arrow(560, 530); await page.click('#pOpenTip'); await page.mouse.click(b.x + 20, b.y + 20);
  const get = () => page.evaluate(() => window.__pdfnotes.S.pages[0].objects.map((o) => o.openTip));
  const a = await get(); await page.screenshot({ path: '/tmp/tip.png', clip: { x: b.x + 520, y: b.y + 240, width: 220, height: 320 } });
  await page.evaluate(() => window.__pdfnotes.cmdSave(false)); await savedBytes(page, '/tmp/tip.pdf'); await openPdf(page, '/tmp/tip.pdf');
  const ok = JSON.stringify(a) === '[true,true,false]' && JSON.stringify(await get()) === JSON.stringify(a);
  console.log(ok ? 'PASS' : 'FAIL', 'open tip', JSON.stringify(a), 'errors:', errors.filter((e) => !e.includes('404')).length ? errors : 'none'); await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

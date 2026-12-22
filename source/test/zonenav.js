// Content survives re-editing and saving; the caret moves between text and equation like in one text.
const { launch, openPdf, savedBytes } = require('./harness'); const fs = require('fs');
(async () => {
  const { browser, page, errors } = await launch({ width: 1300, height: 950 });
  await openPdf(page, __dirname + '/sample.pdf');
  const box = await page.locator('.page').first().boundingBox(); let bad = 0;
  const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, x); };
  const T = (s) => page.keyboard.type(s, { delay: 15 });
  const K = async (...k) => { for (const x of k) { await page.keyboard.press(x); await page.waitForTimeout(50); } };
  const zone = async () => { await page.keyboard.down('Alt'); await K('NumpadAdd'); await page.keyboard.up('Alt'); await page.waitForTimeout(200); };
  const box1 = async (y) => { await K('Escape', 'Escape'); await K('t'); await page.mouse.click(box.x + 80, box.y + y); await page.waitForSelector('.rich-editor'); await page.waitForTimeout(120); };
  const fin = async () => { await K('Escape'); await page.waitForTimeout(500); return page.evaluate(() => { const o = window.__pdfnotes.S.pages[0].objects.at(-1); return [o.text, ...o.math.map((m) => m.latex)]; }); };
  await box1(100); await T('one '); await K('Enter'); await T('two '); await zone(); await T('a   "b" [c] {d}  % ~'); await K('Enter'); await T('  x   y '); await K('ArrowRight'); await T('  end'); await K('Enter'); await T('three');
  const a = await fin();
  check('typed', a[0] === 'one \ntwo \uFFFC  end\nthree' && a[1].includes('\\\\ \\ \\ x\\ \\ \\ y\\ '), JSON.stringify(a));
  await K('Enter'); await page.waitForSelector('.rich-editor'); await page.waitForTimeout(200); const b = await fin();
  check('opening and closing again changes nothing', JSON.stringify(a) === JSON.stringify(b), JSON.stringify(b));
  await page.evaluate(() => window.__pdfnotes.cmdSave(false)); await savedBytes(page, '/tmp/zn.pdf'); await openPdf(page, '/tmp/zn.pdf');
  const c = await page.evaluate(() => { const o = window.__pdfnotes.S.pages[0].objects.at(-1); window.__pdfnotes.select(0, o.id); return [o.text, ...o.math.map((m) => m.latex)]; });
  check('save and reopen changes nothing', JSON.stringify(a) === JSON.stringify(c));
  await K('Enter'); await page.waitForSelector('.rich-editor'); await page.waitForTimeout(200); const d = await fin();
  check('editing after reopening changes nothing', JSON.stringify(a) === JSON.stringify(d), JSON.stringify(d));
  for (const [key, want] of [['End', 'top\nabc\uFFFC defQ\nbot'], ['Home', 'top\nQabc\uFFFC def\nbot'], ['ArrowDown', /\nb?o?t?Q\w*$|bot?Q|Qbot/], ['ArrowUp', /^t?o?p?Q/]]) {
    await box1(300); await T('top'); await K('Enter'); await T('abc'); await zone(); await T('xy'); await K('ArrowRight'); await T(' def'); await K('Enter'); await T('bot');
    await K('ArrowUp', 'Home', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight');
    if (key === 'End') await K('End'); if (key === 'Home') await K('Home');
    await K(key); await page.waitForTimeout(60); await T('Q'); const r = await fin();
    check(`${key} out of an equation`, want instanceof RegExp ? want.test(r[0]) : r[0] === want, JSON.stringify(r));
  }
  for (const wait of [0, 10, 20, 30, 40, 50, 60, 70]) { // fast typists and held keys: nothing may land on the wrong side
    await box1(520); await page.keyboard.type('a'); await page.keyboard.down('Alt'); await page.keyboard.press('NumpadAdd'); await page.keyboard.up('Alt'); await page.waitForTimeout(wait);
    await page.keyboard.type('xy'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(wait); await page.keyboard.type('b');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(wait); await page.keyboard.type('z'); await page.keyboard.press('End'); await page.waitForTimeout(wait); await page.keyboard.press('End'); await page.keyboard.type('c');
    const r = await fin(); check(`in and out at ${wait} ms`, r[0] === 'a\uFFFCbc' && r[1] === 'xyz', JSON.stringify(r));
  }
  await box1(420); await T('a'); await zone(); await T('   '); await K('ArrowRight'); await T('b'); const s = await fin();
  check('a field with only spaces keeps them', s[0] === 'a   b', JSON.stringify(s));
  const e = errors.filter((x) => !x.includes('404')); check('no console errors', !e.length, e.join('|'));
  console.log(bad ? 'SOME FAILED' : 'all passed'); await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

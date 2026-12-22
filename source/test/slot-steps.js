const { launch, openPdf } = require('./harness');
(async () => { const { browser, page } = await launch({ width: 1300, height: 950 }); await openPdf(page, __dirname + '/sample.pdf'); let bad = 0;
  const box = await page.locator('.page').first().boundingBox(); const K = (k) => page.keyboard.press(k), T = (s) => page.keyboard.type(s, { delay: 8 });
  for (const [gal, tpl, want] of [['fraction', 'char"2F', '\\class{eqbody}{ab}\\char"2F \\class{eqbody}{cd}+q'], ['script', '\\class{eqbody}{#?}^{#?}', '\\class{eqbody}{ab}^{cd}+q'], ['function', 'eqfn', '\\class{eqfn}{ab}\\left(cd\\right)+q'], ['function', '\\log_{#?}', '\\log_{ab}\\class{eqbody}{cd}+q']]) {
    await K('Escape'); await K('Escape'); await K('t'); await page.mouse.click(box.x + 60, box.y + 460); await page.waitForSelector('.rich-editor'); await page.keyboard.down('Alt'); await K('NumpadAdd'); await page.keyboard.up('Alt'); await page.waitForTimeout(100);
    await page.click(`#eqbar [data-gal="${gal}"]`); await page.evaluate((t) => [...document.querySelectorAll('#eqGallery .gi')].find((b) => b.dataset.latex.includes(t)).click(), tpl);
    await T('ab'); await K('ArrowRight'); await T('cd'); await K('ArrowRight'); await T('+q'); // and back with ←: into the last slot, then the first
    for (let i = 0; i < 3; i++) await K('ArrowLeft'); await T('1'); for (let i = 0; i < 4; i++) await K('ArrowLeft'); await T('2');
    await K('Escape'); await page.waitForTimeout(500); const r = await page.evaluate(() => { const p = window.__pdfnotes.S.pages[0], o = p.objects.pop(); window.__pdfnotes.renderObjects(p); return [o.math[0].latex, !!o.math[0].outline]; });
    const ok = r[0] === want.replace('cd', 'cd1').replace('ab', 'ab2') && r[1]; if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', tpl, JSON.stringify(r)); }
  console.log(bad ? 'SOME FAILED' : 'all passed'); await browser.close(); })();

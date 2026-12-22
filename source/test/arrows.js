// → takes one step at a time and leaves the field only when nothing is open any more.
const { launch, openPdf, savedBytes } = require('./harness');
(async () => {
  const { browser, page, errors } = await launch({ width: 1300, height: 950 });
  await openPdf(page, __dirname + '/sample.pdf');
  const box = await page.locator('.page').first().boundingBox(); let bad = 0, y = 60;
  const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, x); };
  const inside = () => page.evaluate(() => document.activeElement.tagName === 'MATH-FIELD');
  const T = (s) => page.keyboard.type(s, { delay: 15 });
  const K = async (...k) => { for (const x of k) { await page.keyboard.press(x); await page.waitForTimeout(25); } };
  const open = async () => { await K('Escape', 'Escape'); await page.evaluate(() => { const p = window.__pdfnotes.S.pages[0]; p.objects = []; window.__pdfnotes.renderObjects(p); }); await K('t'); await page.mouse.click(box.x + 80, box.y + y); await page.waitForSelector('.rich-editor'); await page.waitForTimeout(60); await page.keyboard.down('Alt'); await K('NumpadAdd'); await page.keyboard.up('Alt'); await page.waitForTimeout(80); };
  const fin = async () => { await K('Escape'); await page.waitForTimeout(400); return page.evaluate(() => { const o = window.__pdfnotes.S.pages[0].objects.at(-1); return o ? [o.text, ...o.math.map((m) => m.latex + (m.outline ? '' : ' NOT DRAWN'))] : null; }); };
  // [typed, how many → until the field is left]
  for (const [s, n] of [['a+b', 1], ['x/y ', 1], ['x/y', 2], ['x^2', 2], ['x^2 ', 1], ['\\alpha', 2], ['\\sqrt(x)', 2], ['\\int_0^1', 2], ['\\int_0^1 x', 2], ['\\int x dx', 2], ['\\int _0^1 x', 2], ['\\int_0^1 x/2', 3], ['\\int_0^1 x/2 ', 2], ['\\int(x+1)', 2],
    ['\\sum_(i=1)^n i', 2], ['\\prod_i x', 2], ['lim_(x->0) f', 2], ['\\oint x', 2], ['\\int_0^1 \\int_0^1 xy', 3]]) {
    await open(); await T(s); let c = 0; while (c < 9 && await inside()) { await K('ArrowRight'); c++; }
    await T('Q'); const r = await fin(); check(`${JSON.stringify(s)} leaves after ${n}`, c === n && r[0] === '\uFFFCQ' && !/NOT/.test(r[1]), `${c} ${JSON.stringify(r)}`);
  }
  await open(); await T('\\int_0^1 x dx'); await K('ArrowRight'); await T(' + C  is  f(x)'); await K('ArrowRight'); await T(' text'); let r = await fin();
  check('writing on after an integral, then after the field', r[1] === '\\int_0^1\\class{eqbody}{x\\ dx}\\ +\\ C\\ \\ is\\ \\ f(x)' && r[0] === '\uFFFC text', JSON.stringify(r));
  for (const gal of ['integral', 'largeop', 'limit']) {
    await open(); await page.click(`#eqbar [data-gal="${gal}"]`); await page.click('#eqGallery .gi >> nth=1'); await T('0');
    let k = 0; while (k < 12 && !(await page.evaluate(() => { const m = document.querySelector('.rich-editor math-field'), a = m._mathfield.model.at(m.position); return a.parent && a.parent.command === '\\class'; }))) { await K('ArrowRight'); k++; }
    await T('x'); await K('ArrowRight'); const still = await inside(); await T('+c'); await K('ArrowRight'); const left = !(await inside()); r = await fin();
    check(`palette ${gal}: out of the box, then out of the field`, still && left && /\{x\}\+c$/.test(r[1]), JSON.stringify(r));
  }
  for (const s of ['\\int_0^1 x', 'x_1 ']) { await open(); await T(s); await K('Home', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown'); check(`Down inside ${JSON.stringify(s)} stays while in an expression`, await page.evaluate(() => { const m = document.querySelector('.rich-editor math-field'); return document.activeElement === m || m._mathfield.model.at(m.position).parent.type === 'root'; })); }
  await open(); await T('\\int_0^1 xy'); for (let i = 0; i < 14; i++) await K('Backspace'); await T('ab'); r = await fin(); check('Backspace clears an integral completely', r && !/int/.test(JSON.stringify(r)), JSON.stringify(r));
  await open(); await T('\\int_0^1 x'); await K('Enter'); await T('y'); r = await fin(); check('Enter in an integral starts a line after it', /\{x\}\\\\ ?y\}/.test(r[1]), JSON.stringify(r));
  await open(); await T('\\int_0^1 x'); await K('ArrowRight'); await T(' '); await K('ArrowLeft', 'ArrowLeft'); await T('z'); r = await fin(); check('← steps back into the integral', /\{xz\}/.test(r[1]), JSON.stringify(r));
  await open(); await T('\\int_0^1 x/2 dx'); await page.waitForTimeout(150); const clip = { x: box.x + 60, y: box.y + 20, width: 260, height: 80 };
  await page.screenshot({ path: '/tmp/in.png', clip }); await K('ArrowRight'); await T('+C'); await page.waitForTimeout(100); await page.screenshot({ path: '/tmp/out.png', clip }); await fin(); await K('Escape'); await page.screenshot({ path: '/tmp/fin.png', clip });
  const e = errors.filter((x) => !x.includes('404')); check('no console errors', !e.length, e.join('|'));
  console.log(bad ? 'SOME FAILED' : 'all passed'); await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

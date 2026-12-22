// Every palette entry with slots, and every function typed by name: each slot can be filled, → steps out of the
// expression first (writing on in the field), and only the next → leaves the field.
const { launch, openPdf } = require('./harness');
(async () => {
  const { browser, page, errors } = await launch({ width: 1400, height: 1000 });
  await openPdf(page, __dirname + '/sample.pdf');
  const box = await page.locator('.page').first().boundingBox(); let bad = 0, n = 0;
  const check = (name, ok, x = '') => { n++; if (!ok) { bad++; console.log('FAIL', name, x); } };
  const K = (k) => page.keyboard.press(k);
  const st = () => page.evaluate(() => { const m = document.querySelector('.rich-editor math-field'), a = m._mathfield.model.at(m.position), sel = m.selection.ranges[0]; return { inside: document.activeElement === m, root: a.parent.type === 'root' || !a.parent.parent, end: m.position === m.lastOffset, ph: (!m.selectionIsCollapsed && /placeholder/.test(m.getValue(sel, 'latex'))) || a.type === 'placeholder', v: m.getValue('latex') }; });
  const open = async () => { await K('Escape'); await K('Escape'); await page.evaluate(() => { const p = window.__pdfnotes.S.pages[0]; p.objects = []; window.__pdfnotes.renderObjects(p); }); await K('t'); await page.mouse.click(box.x + 80, box.y + 500); await page.waitForSelector('.rich-editor'); await page.keyboard.down('Alt'); await K('NumpadAdd'); await page.keyboard.up('Alt'); await page.waitForFunction(() => document.activeElement.tagName === 'MATH-FIELD'); };
  const fin = async () => { await K('Escape'); await page.waitForFunction(() => { const o = window.__pdfnotes.S.pages[0].objects.at(-1); return !window.__pdfnotes.editState() && o && o.math.every((m) => m.outline); }, null, { timeout: 4000 }).catch(() => {}); return page.evaluate(() => { const o = window.__pdfnotes.S.pages[0].objects.at(-1); return { text: o.text, latex: o.math[0]?.latex, drawn: o.math.every((m) => m.outline) }; }); };
  const items = await page.evaluate(async () => { const { GALLERIES } = await import('./palette.js'); return GALLERIES.flatMap((g) => g.sections.flatMap((s) => s.items.filter(([l]) => l.includes('#?') || /^\\(int|sum|prod|bigcup|bigcap)_/.test(l)).map(([l]) => [g.id, l]))); });
  for (const [gal, latex] of items) {
    await open(); await page.click(`#eqbar [data-gal="${gal}"]`);
    await page.evaluate((l) => [...document.querySelectorAll('#eqGallery .gi')].find((b) => b.dataset.latex === l).click(), latex);
    let filled = 0, steps = 0, s = await st(), lastTyped = -1;
    while (s.inside && steps < 60) { if (s.ph) { if (filled && steps - lastTyped !== 1 && !/partial|dots|aligned|mathrm/.test(latex)) check(`${gal} ${latex}: next slot with one →`, false, `${steps - lastTyped} ${s.v}`); await page.keyboard.type('x'); filled++; lastTyped = steps; s = await st(); if (s.ph) break; } if (s.root && s.end && !/\\placeholder/.test(s.v)) break; await K('ArrowRight'); steps++; s = await st(); }
    const preset = !latex.includes('#?'), fixed = preset && /dx|mathrm/.test(latex); const want = preset ? (fixed ? 0 : 1) : latex.split('#?').length - 1; const loose = latex === '\\mathrm{d}#?';
    check(`${gal} ${latex}: all slots reachable`, filled === want, `${filled}/${want} ${s.v}`);
    check(`${gal} ${latex}: a step out of the expression first`, s.inside && s.root && (loose || steps > lastTyped), JSON.stringify(s));
    await page.keyboard.type('q'); await K('ArrowRight'); check(`${gal} ${latex}: then leaves`, !(await st()).inside);
    await page.keyboard.type('T'); const r = await fin();
    check(`${gal} ${latex}: result`, r.text === '\uFFFCT' && /q$/.test(r.latex) && r.drawn, JSON.stringify(r));
  }
  const palette = n; console.log(`palette: ${items.length} entries, ${palette} checks`);
  const names = await page.evaluate(async () => (await import('./linear.js')).FUNCTIONS);
  const typed = [...names.map((f) => [`${f} x`, 1]), ...names.map((f) => [`${f}(x)`, 0]), ...['sin', 'cos', 'tan', 'log', 'ln', 'arcsin', 'sinh', 'exp', 'tg', 'gcd', 'dim', 'max', 'sum', 'int', 'prod', 'lim', 'bigcup', 'oiint', 'coprod', 'liminf', 'limsup', 'arsinh', 'ctg', 'cosec', 'argmax', 'det'].map((f) => [`\\${f} x`, 1]),
    ['sin^2 x', 1], ['log_2 8', 1], ['\\log_2 8', 1], ['sin^-1 x', 1], ['sin x/2 ', 1], ['sin cos x', 2], ['\\int_0^1 sin x', 2], ['\\operatorname x', null]];
  for (const [t, depth] of typed) { if (depth === null) continue;
    await open(); await page.keyboard.type(t); let k = 0; while (k < 9 && !((s2) => s2.root && s2.end)(await st())) { await K('ArrowRight'); k++; }
    // sin(x) typed without a space: converting it is the one step
    check(`typed ${t}`, k === depth && (await st()).inside, `${k} ${(await st()).v}`); await K('ArrowRight'); if (depth === 0 && (await st()).inside) await K('ArrowRight');
    check(`typed ${t}: leaves`, !(await st()).inside); await page.keyboard.type('T'); const r = await fin(); check(`typed ${t}: result`, r.text === '\uFFFCT' && r.drawn, JSON.stringify(r)); }
  console.log(`typed: ${typed.length - 1} inputs, ${n - palette} checks`);
  const e = errors.filter((x) => !x.includes('404')); check('no console errors', !e.length, e.slice(0, 3).join('|'));
  console.log(bad ? `${bad} FAILED` : 'all passed'); await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

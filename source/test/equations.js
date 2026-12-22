// Math zones inside text boxes, end to end with real keystrokes:
// Alt and + at the caret, OneNote typing rules, spaces, leaving with →, multi-line text and equations,
// every palette item, save into the PDF and reopen editable, upgrade of old equation objects.
const fs = require('fs');
const { execSync } = require('child_process');
const { launch, openPdf, savedBytes } = require('./harness');

const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); };
const OBJ = '\uFFFC';
// LaTeX that means the same: x^{2} = x^2 (MathLive drops braces around one character)
const unbox = (s) => { for (let i; (i = s.indexOf('\\class{eqbody}{')) >= 0;) { let d = 1, j = i + 15; while (d && j < s.length) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; } s = s.slice(0, i) + s.slice(i + 15, j - 1) + s.slice(j); } return s; };
const norm = (s) => unbox(s || '').replace(/\s+/g, '').replace(/\{(\\[a-zA-Z]+|[a-zA-Z0-9])\}/g, '$1');

(async () => {
  const { browser, page, errors } = await launch({ width: 1300, height: 950 });
  await openPdf(page, __dirname + '/sample.pdf');
  const box = await page.locator('.page').first().boundingBox();
  const altPlus = async () => { await page.keyboard.down('Alt'); await page.keyboard.press('NumpadAdd'); await page.keyboard.up('Alt'); await page.waitForTimeout(250); };
  const waitIdle = async () => {
    await page.waitForFunction(() => !window.__pdfnotes.editState(), null, { timeout: 15000 });
    await page.waitForFunction(() => window.__pdfnotes.S.pages[0].objects.every((o) => o.type !== 'text' || (o.math || []).every((m) => m.outline)), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(250);
  };
  const lastText = () => page.evaluate(() => { const o = window.__pdfnotes.S.pages[0].objects.filter((x) => x.type === 'text').pop(); return o && { text: o.text, math: o.math.map((m) => ({ latex: m.latex, drawn: !!m.outline })), w: o.w, h: o.h }; });
  const newBox = async (x, y) => { await page.keyboard.press('Escape'); await page.keyboard.press('t'); await page.mouse.click(box.x + x, box.y + y); await page.waitForSelector('.rich-editor'); await page.waitForTimeout(120); };

  // 1. the main flow: text, Alt and +, an equation, → out, more text, same box
  await newBox(60, 60);
  await page.keyboard.type('Area: ', { delay: 30 });
  await altPlus();
  check('Alt and + opens a math zone at the caret', await page.evaluate(() => document.activeElement && document.activeElement.tagName === 'MATH-FIELD'));
  await page.keyboard.type('x/y ', { delay: 40 });
  await page.screenshot({ path: '/tmp/pn-zone-typing.png', clip: { x: box.x + 40, y: box.y + 35, width: 320, height: 70 } });
  check('equation bar shows while in the zone', await page.evaluate(() => !document.getElementById('eqbar').closest('[hidden]') && !document.getElementById('props').classList.contains('empty')));
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);
  check('→ at the end of the zone returns to the text', await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('rich-editor')));
  await page.keyboard.type(' is the ratio', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line ', { delay: 30 });
  await altPlus();
  await page.keyboard.type('a=b', { delay: 40 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('c=d', { delay: 40 });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' done', { delay: 30 });
  await page.screenshot({ path: '/tmp/pn-zone-editing.png', clip: { x: box.x + 40, y: box.y + 35, width: 420, height: 140 } });
  await page.keyboard.press('Escape');
  await waitIdle();
  let t = await lastText();
  check('text and equations in one box', t && t.text === `Area: ${OBJ} is the ratio\nSecond line ${OBJ} done`, JSON.stringify(t && t.text));
  check('first equation is a fraction', t && norm(t.math[0].latex) === norm('\\frac{x}{y}') && t.math[0].drawn, t && t.math[0].latex);
  check('Enter in a zone gives a second equation line', t && /(\\begin\{array\}\{l\}a=b\\\\c=d\\end\{array\}|\\displaylines\{a=b\\\\c=d\})/.test(t.math[1].latex.replace(/\s/g, '')) && t.math[1].drawn, t && t.math[1].latex);
  await page.screenshot({ path: '/tmp/pn-zone-done.png', clip: { x: box.x + 40, y: box.y + 35, width: 420, height: 140 } });

  // 2. editing again: double-click, ← into a zone from the text, Backspace removes an empty zone
  const s = await page.evaluate(() => window.__pdfnotes.S.scale);
  const o0 = await page.evaluate(() => { const o = window.__pdfnotes.S.pages[0].objects.filter((x) => x.type === 'text').pop(); return { x: o.x, y: o.y, w: o.w, h: o.h }; });
  await page.mouse.dblclick(box.x + (o0.x + o0.w - 2) * s, box.y + (o0.y + o0.h - 6) * s);
  await page.waitForSelector('.rich-editor');
  await page.waitForTimeout(250);
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft'); // "done" + space -> right after the zone
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(100);
  check('← from the text steps into the zone', await page.evaluate(() => document.activeElement && document.activeElement.tagName === 'MATH-FIELD'));
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(80);
  await page.keyboard.press('End');
  await altPlus();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);
  check('Backspace in an empty zone removes it', await page.evaluate(() => document.querySelectorAll('.rich-editor math-field').length === 2 && document.activeElement.classList.contains('rich-editor')));
  await page.keyboard.press('Escape');
  await waitIdle();
  t = await lastText();
  check('content survives editing again', t && t.math.length === 2 && t.text.endsWith(`${OBJ} done`), JSON.stringify(t && t.text));

  // 3. Alt and + outside any text box: a new box with a zone in it
  await page.keyboard.press('Escape');
  await page.mouse.move(box.x + 420, box.y + 300);
  await altPlus();
  await page.waitForSelector('.rich-editor math-field');
  await page.keyboard.type('E=mc^2', { delay: 40 });
  await page.keyboard.press('Escape');
  await waitIdle();
  t = await lastText();
  check('Alt and + on the page starts a text box with an equation', t && t.text === OBJ && norm(t.math[0].latex) === norm('E=mc^{2}'), JSON.stringify(t));

  // 4. typing rules inside zones
  const cases = [
    ['x/y ', '\\frac{x}{y}'], ['x^2 ', 'x^{2}'], ['a_i ', 'a_{i}'], ['a*b ', 'a\\ast b'], ['\\alpha ', '\\alpha'],
    ['(a+b)/c ', '\\frac{a+b}{c}'], ['\\int_0^1 x^2 dx', '\\int_0^1x^2dx'], ['x/=y', 'x\\ne y'], ['a<=b', 'a\\le b'],
    ['sin x', '\\sin x'], ['\\cbrt 8', '\\sqrt[3]{8}'], ['e^-x+1', 'e^{-x}+1'], ['x^2/3 ', '\\frac{x^{2}}{3}'],
    ['\\sum_(i=1)^n i', '\\sum_{i=1}^{n}i'], ['x/\\in A', 'x\\notin A'], ['x_ij^2 ', 'x_{ij}^{2}'], ['1/2+1/3 ', '\\frac{1}{2}+\\frac{1}{3}'],
    ['\\int_0^\\infty e^-x^2 dx=\\sqrt(\\pi)/2', '\\int_0^{\\infty}e^{-x^{2}}dx=\\frac{\\sqrt{\\pi}}{2}'], ['\\sqrt x+1', '\\sqrt{x}+1'],
    ['\\abs x', '\\left|x\\right|'], ['a b', 'a\\ b'], ['x + y', 'x\\ +\\ y'], ['f(x) = 2x', 'f(x)\\ =\\ 2x'], ['a    b', 'a\\ \\ \\ \\ b'], ['say "hi"', 'say\\ \\char"22hi\\char"22'],
  ];
  let y = 120;
  for (const [keys, expected] of cases) {
    await newBox(330, y);
    await altPlus();
    await page.keyboard.type(keys, { delay: 40 });
    await page.keyboard.press('Escape');
    await waitIdle();
    t = await lastText();
    const got = t && t.math[0] ? t.math[0].latex : '(none)';
    check(`typing ${JSON.stringify(keys)}`, t && t.math[0] && norm(got) === norm(expected) && t.math[0].drawn, `-> ${got}`);
    y += 26; if (y > 700) y = 120;
  }

  // 5. every palette item: shown without errors, and drawable after finishing
  const pal = await page.evaluate(async () => {
    const eq = await import('./equation.js');
    const mj = await import('./math.js');
    await eq.loadMathLive();
    const host = document.createElement('div'); host.style.cssText = 'position:absolute;left:-3000px'; document.body.append(host);
    const bad = []; let n = 0;
    for (const g of eq.GALLERIES) for (const sec of g.sections) for (const [latex] of sec.items) {
      n++;
      const markup = eq.previewMarkup(latex);
      if (!markup || /ML__error/.test(markup)) bad.push(`preview: ${latex}`);
      const mf = eq.createMathField('', {}); host.append(mf);
      await new Promise((r) => requestAnimationFrame(r));
      eq.insertTemplate(mf, latex.replace(/#\?/g, 'x'));
      const res = eq.fieldResult(mf); mf.remove();
      if (!res) { bad.push(`empty: ${latex}`); continue; }
      try { const out = await mj.latexToOutline(res.typeset); if (!out.paths.length) bad.push(`no paths: ${latex}`); } catch (e) { bad.push(`mathjax: ${latex} :: ${e.message}`); }
    }
    host.remove();
    return { n, bad };
  });
  check(`all ${pal.n} palette items show and draw`, pal.bad.length === 0, pal.bad.slice(0, 20).join('\n      '));

  // 6. save, check the PDF, reopen: equations still editable
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__pdfnotes.cmdSave(false));
  await savedBytes(page, '/tmp/pn-eq.pdf');
  let qpdf = true; try { execSync('qpdf --check /tmp/pn-eq.pdf', { stdio: 'pipe' }); } catch { qpdf = false; }
  check('saved file passes qpdf', qpdf);
  execSync('rm -rf /tmp/pn-eqr && mkdir /tmp/pn-eqr && pdftoppm -r 90 -f 1 -l 1 -png /tmp/pn-eq.pdf /tmp/pn-eqr/p');
  const before = await page.evaluate(() => window.__pdfnotes.S.pages[0].objects.filter((o) => o.type === 'text').map((o) => [o.text, o.math.map((m) => m.latex)]));
  const b64 = fs.readFileSync('/tmp/pn-eq.pdf').toString('base64');
  const reopen = async () => page.evaluate(async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await window.__pdfnotes.loadDocument(u, '/tmp/pn-eq.pdf'); }, b64);
  await reopen();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => window.__pdfnotes.S.pages[0].objects.filter((o) => o.type === 'text').map((o) => [o.text, o.math.map((m) => m.latex)]));
  check('text with equations comes back after reopening', JSON.stringify(before) === JSON.stringify(after), `${after.length} text boxes`);

  // 7. equation objects saved by the previous version become text boxes with one zone
  const up = await page.evaluate(async () => {
    const { S } = window.__pdfnotes;
    const mj = await import('./math.js');
    const outline = await mj.latexToOutline('\\frac{1}{2}');
    S.pages[1].objects.push({ id: 'old1', type: 'math', x: 100, y: 100, w: 20, h: 30, rot: 0, latex: '\\frac{1}{2}', outline, size: 16, color: '#cc0000', opacity: 1 });
    window.__pdfnotes.commit();
    return true;
  });
  await page.evaluate(() => window.__pdfnotes.cmdSave(false));
  await savedBytes(page, '/tmp/pn-eq-old.pdf');
  const b64o = fs.readFileSync('/tmp/pn-eq-old.pdf').toString('base64');
  await page.evaluate(async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await window.__pdfnotes.loadDocument(u, '/tmp/pn-eq-old.pdf'); }, b64o);
  await page.waitForTimeout(400);
  const conv = await page.evaluate(() => { const o = window.__pdfnotes.S.pages[1].objects.find((x) => x.id === 'old1'); return o && { type: o.type, text: o.text, latex: o.math && o.math[0] && o.math[0].latex, color: o.color }; });
  check('old separate equations open as text boxes with an equation', up && conv && conv.type === 'text' && conv.text === OBJ && conv.latex === '\\frac{1}{2}' && conv.color === '#cc0000', JSON.stringify(conv));

  // 8. the options bar is empty when nothing is selected (the bug from the start)
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__pdfnotes.select && document.activeElement.blur());
  await page.mouse.click(box.x + 5, box.y + box.height - 5);
  const bar = await page.evaluate(() => [...document.getElementById('props').children].filter((c) => getComputedStyle(c).display !== 'none').length);
  check('options bar is empty with nothing selected', bar === 0, `${bar} visible items`);

  const real = errors.filter((e) => !e.includes('404'));
  check('no console errors', real.length === 0, real.slice(0, 5).join(' | '));
  await browser.close();
  console.log(results.every(Boolean) ? '\nall passed' : '\nSOME FAILED');
})().catch((e) => { console.error(e); process.exit(1); });

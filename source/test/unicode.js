// Every printable character of the common blocks: typed into a math zone, does it get drawn?
const { launch } = require('./harness');
(async () => {
  const { browser, page } = await launch();
  const r = await page.evaluate(async () => {
    const eq = await import('./equation.js'), mj = await import('./math.js'); await eq.loadMathLive();
    const mf = eq.createMathField('', {}); document.body.append(mf); await new Promise((r) => setTimeout(r, 300));
    const bad = {}; let n = 0, changed = [];
    for (const [a, b] of [[0x21, 0x7e], [0xa1, 0x24f], [0x391, 0x3ff], [0x400, 0x45f], [0x2010, 0x2027], [0x2030, 0x205e], [0x2070, 0x209c], [0x20a0, 0x20bf], [0x2100, 0x214f], [0x2190, 0x21ff], [0x2200, 0x22ff], [0x2460, 0x2473], [0x25a0, 0x25ff], [0x2600, 0x266f], [0x3041, 0x3050], [0x4e00, 0x4e10], [0x1f600, 0x1f610]])
      for (let c = a; c <= b; c++) {
        const ch = String.fromCodePoint(c); if (/\p{C}|\p{M}|\p{Z}/u.test(ch) || '\\{}[]$%#&~^_"'.includes(ch)) continue;
        n++; mf.setValue(''); mf.insert('a', { format: 'latex' }); mf.insert(ch, { format: 'latex' });
        const res = eq.fieldResult(mf);
        const only = res.typeset;
        try { const o = await mj.latexToOutline(only); if (o.paths.length < 2) (bad['nothing drawn'] ||= []).push(ch + ' ' + only); if (o.w > 2600) (bad.wide ||= []).push(ch + ' ' + only); } catch (e) { (bad[String(e.message).slice(0, 60)] ||= []).push(ch); }
      }
    return { n, bad };
  });
  console.log('characters:', r.n); for (const [k, v] of Object.entries(r.bad)) console.log(k, v.length, v.slice(0, 40).join(' | '));
  if (!Object.keys(r.bad).length) console.log('all drawn');
  await browser.close();
})();

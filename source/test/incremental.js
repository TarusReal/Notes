// Incremental saving: table-style and stream-style originals, junk after %%EOF,
// exact image round trips (PNG with transparency, JPEG), and files from the old (v1) format.
const fs = require('fs');
const { execSync } = require('child_process');
const { launch, savedBytes } = require('./harness');

const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); };

async function open(page, file) {
  const b64 = fs.readFileSync(file).toString('base64');
  await page.evaluate(async (b64) => {
    const bin = atob(b64); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await window.__pdfnotes.loadDocument(u, '/tmp/x.pdf');
  }, b64);
  await page.waitForTimeout(500);
}

// A PNG with a transparency gradient and a JPEG, made in the page, inserted as images on page 1.
async function addTestImages(page) {
  return page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    const g = c.getContext('2d');
    for (let x = 0; x < 64; x++) { g.fillStyle = `rgba(${x * 4}, ${255 - x * 4}, 120, ${(x + 1) / 64})`; g.fillRect(x, 0, 1, 48); }
    const png = await new Promise((r) => c.toBlob(r, 'image/png'));
    g.fillStyle = '#3366aa'; g.fillRect(0, 0, 64, 48); g.fillStyle = '#ffcc00'; g.fillRect(10, 10, 30, 20);
    const jpg = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const { S } = window.__pdfnotes;
    await window.__pdfnotes.insertImageBlob(png, { page: 0, x: 80, y: 80 });
    await window.__pdfnotes.insertImageBlob(jpg, { page: 0, x: 300, y: 80 });
    const enc = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    return [...S.images.entries()].map(([id, r]) => ({ id, mime: r.mime, b64: enc(r.bytes) }));
  });
}
async function currentImages(page) {
  return page.evaluate(() => {
    const enc = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    return [...window.__pdfnotes.S.images.entries()].map(([id, r]) => ({ id, mime: r.mime, b64: enc(r.bytes) }));
  });
}
function samePixels(b64a, b64b) {
  fs.writeFileSync('/tmp/pn-a.png', Buffer.from(b64a, 'base64'));
  fs.writeFileSync('/tmp/pn-b.png', Buffer.from(b64b, 'base64'));
  return execSync(`python3 -c "
from PIL import Image
a=Image.open('/tmp/pn-a.png').convert('RGBA'); b=Image.open('/tmp/pn-b.png').convert('RGBA')
print('same' if a.size==b.size and a.tobytes()==b.tobytes() else 'diff')"`).toString().trim() === 'same';
}
const qpdfOk = (f) => { try { execSync(`qpdf --check "${f}"`, { stdio: 'pipe' }); return true; } catch (e) { console.log(String(e.stdout)); return false; } };
const pagesRender = (f, n) => { execSync(`rm -rf /tmp/pn-r && mkdir /tmp/pn-r && pdftoppm -r 20 -png "${f}" /tmp/pn-r/p`); return fs.readdirSync('/tmp/pn-r').length === n; };

(async () => {
  // Originals: stream-style index (pdf-lib default), table-style index (qpdf), table + junk after %%EOF.
  execSync('qpdf --object-streams=disable test/sample.pdf /tmp/pn-table.pdf', { cwd: __dirname + '/..' });
  const tbl = fs.readFileSync('/tmp/pn-table.pdf');
  fs.writeFileSync('/tmp/pn-junk.pdf', Buffer.concat([tbl, Buffer.from('\r\n\0\0  \n')]));
  const originals = { stream: __dirname + '/sample.pdf', table: '/tmp/pn-table.pdf', junk: '/tmp/pn-junk.pdf' };

  const { browser, page, errors } = await launch({ width: 1200, height: 900 });
  for (const [kind, file] of Object.entries(originals)) {
    const orig = fs.readFileSync(file);
    await open(page, file);
    const inserted = await addTestImages(page);
    await page.evaluate(() => {
      const { S, M } = window.__pdfnotes; const p = S.pages[1];
      const t = M.makeText(60, 60, { text: 'Σ x² on page 2', size: 18 }); M.refitText(t); p.objects.push(t);
      p.objects.push(M.makeAxes(100, 150, 200, 150, { stroke: '#000000' }));
      window.__pdfnotes.renderObjects(p); window.__pdfnotes.commit();
    });
    await page.evaluate(() => window.__pdfnotes.cmdSave(false));
    const out = `/tmp/pn-inc-${kind}.pdf`;
    await savedBytes(page, out);
    const saved = fs.readFileSync(out);
    const xrefKind = execSync(`qpdf --show-xref "${out}" | head -1`).toString();
    check(`[${kind}] original bytes untouched at start of file`, saved.subarray(0, orig.length).equals(orig));
    check(`[${kind}] qpdf --check clean`, qpdfOk(out));
    check(`[${kind}] all 3 pages render in poppler`, pagesRender(out, 3));
    const tail = saved.subarray(orig.length).toString('latin1');
    check(`[${kind}] update uses same index style as original`, kind === 'stream' ? /\/Type \/XRef/.test(tail) : /\nxref\n/.test(tail), xrefKind.trim());

    // reopen and compare
    await open(page, out);
    const st = await page.evaluate(() => { const { S } = window.__pdfnotes; return { hasNotes: S.hasNotes, counts: S.pages.map((p) => p.objects.length), orig: S.origBytes.length }; });
    check(`[${kind}] reopens editable`, st.hasNotes && st.counts.join() === '2,2,0' && st.orig === orig.length, JSON.stringify(st));
    const back = await currentImages(page);
    const pngIn = inserted.find((i) => i.mime === 'png'), jpgIn = inserted.find((i) => i.mime === 'jpeg');
    const pngOut = back.find((i) => i.id === pngIn.id), jpgOut = back.find((i) => i.id === jpgIn.id);
    check(`[${kind}] PNG with transparency comes back pixel-identical`, pngOut && samePixels(pngIn.b64, pngOut.b64));
    check(`[${kind}] JPEG comes back byte-identical`, jpgOut && jpgIn.b64 === jpgOut.b64);

    // save again in place: size must not creep
    await page.evaluate(() => { const { S } = window.__pdfnotes; S.pages[0].objects[0].x += 5; window.__pdfnotes.renderObjects(S.pages[0]); window.__pdfnotes.commit(); });
    await page.evaluate(() => window.__pdfnotes.cmdSave(false));
    await savedBytes(page, out + '.2');
    const s2 = fs.statSync(out + '.2').size;
    check(`[${kind}] re-save does not grow`, Math.abs(s2 - saved.length) < 64, `${saved.length} -> ${s2} (original ${orig.length})`);
    check(`[${kind}] re-saved file qpdf clean`, qpdfOk(out + '.2'));
  }

  // Old (v1) files still open, and re-saving converts them to the new, smaller format.
  fs.copyFileSync(__dirname + '/old-exporter.js', __dirname + '/../renderer/old-exporter.js');
  try {
    await open(page, originals.stream);
    await addTestImages(page);
    const v1 = await page.evaluate(async () => {
      const { exportPdf } = await import('./old-exporter.js');
      const { S } = window.__pdfnotes;
      const bytes = await exportPdf({
        origBytes: S.origBytes, images: S.images,
        pages: S.pages.map((p) => ({ vt: p.vt, objects: p.objects })),
        fetchFont: (f) => fetch('vendor/fonts/' + f).then((r) => r.arrayBuffer()),
      });
      let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    });
    fs.writeFileSync('/tmp/pn-v1.pdf', Buffer.from(v1, 'base64'));
    await open(page, '/tmp/pn-v1.pdf');
    const st = await page.evaluate(() => { const { S } = window.__pdfnotes; return { hasNotes: S.hasNotes, counts: S.pages.map((p) => p.objects.length), images: S.images.size, orig: S.origBytes.length }; });
    check('[v1] old-format file opens editable', st.hasNotes && st.counts.join() === '2,0,0' && st.images === 2, JSON.stringify(st));
    await page.evaluate(() => window.__pdfnotes.cmdSave(false));
    await savedBytes(page, '/tmp/pn-v1-resaved.pdf');
    const a = fs.statSync('/tmp/pn-v1.pdf').size, b = fs.statSync('/tmp/pn-v1-resaved.pdf').size;
    check('[v1] re-saving converts it to the smaller format', b < a && qpdfOk('/tmp/pn-v1-resaved.pdf'), `${a} -> ${b}`);
  } finally {
    fs.unlinkSync(__dirname + '/../renderer/old-exporter.js');
  }

  const errorsBeforeEncrypted = errors.slice();
  // Encrypted PDFs give a clear message instead of a broken file.
  execSync(`qpdf --encrypt "" owner 256 -- test/sample.pdf /tmp/pn-enc.pdf`, { cwd: __dirname + '/..' });
  await open(page, '/tmp/pn-enc.pdf');
  await page.evaluate(() => { const { S, M } = window.__pdfnotes; S.pages[0].objects.push(M.makeShape('rect', 50, 50, 80, 40, {})); window.__pdfnotes.renderObjects(S.pages[0]); window.__pdfnotes.commit(); });
  const encSaved = await page.evaluate(() => window.__pdfnotes.cmdSave(false));
  const toast = await page.textContent('#toast');
  check('encrypted PDF: save refused with a clear message', encSaved === false && /encrypted/i.test(toast), toast);

  const real = errorsBeforeEncrypted.filter((e) => !e.includes('404'));
  check('no console errors (before the deliberate encrypted-file step)', real.length === 0, real.join(' | '));
  await browser.close();
  console.log(results.every(Boolean) ? '\nall passed' : '\nSOME FAILED');
})().catch((e) => { console.error(e); process.exit(1); });

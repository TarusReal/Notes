// Reopen a file that this app saved: objects must come back editable; saving again must not bloat the file.
const { launch, savedBytes } = require('./harness');
const fs = require('fs');
(async () => {
  const { browser, page, errors } = await launch({ width: 1200, height: 1500 });
  const b64 = fs.readFileSync('/tmp/pn-saved.pdf').toString('base64');
  const info = await page.evaluate(async (b64) => {
    const bin = atob(b64); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await window.__pdfnotes.loadDocument(u, '/tmp/pn-saved.pdf');
    const { S } = window.__pdfnotes;
    return { hasNotes: S.hasNotes, counts: S.pages.map((p) => p.objects.length), images: S.images.size, origBytes: S.origBytes.length, pagesRendered: S.pages.length };
  }, b64);
  console.log('reopened:', JSON.stringify(info));
  await page.waitForTimeout(600);

  // a restored object is editable: nudge the first rect and save in place (no dialog expected)
  await page.evaluate(() => {
    const { S } = window.__pdfnotes;
    const o = S.pages[0].objects[0];
    S.select ? null : null;
    window.__pdfnotes.select(0, o.id);
  });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const r1 = await page.evaluate(() => window.__pdfnotes.cmdSave(false));
  console.log('save in place:', r1, 'dialogs:', await page.evaluate(() => window.__dialogs.length), 'path:', await page.evaluate(() => window.__saved.p));
  await savedBytes(page, '/tmp/pn-saved2.pdf');
  // save again
  await page.evaluate(() => window.__pdfnotes.cmdSave(false));
  await savedBytes(page, '/tmp/pn-saved3.pdf');
  console.log('sizes: first save', fs.statSync('/tmp/pn-saved.pdf').size, 'second', fs.statSync('/tmp/pn-saved2.pdf').size, 'third', fs.statSync('/tmp/pn-saved3.pdf').size);
  await page.screenshot({ path: '/tmp/pn-reopen.png' });
  console.log('errors:', errors.filter((e) => !e.includes('404')).length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

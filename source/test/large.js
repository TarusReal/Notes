// 400-page document: opening should be quick, only nearby pages rendered, saving should still work.
const { PDFDocument, StandardFonts } = require('../node_modules/pdf-lib');
const fs = require('fs');
const { launch, openPdf, savedBytes } = require('./harness');

(async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 400; i++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Page ${i}`, { x: 50, y: 730, size: 28, font });
    for (let l = 0; l < 30; l++) p.drawText(`Page ${i} line ${l} lorem ipsum dolor sit amet consectetur`, { x: 50, y: 690 - l * 20, size: 11, font });
  }
  fs.writeFileSync('/tmp/pn-large.pdf', await doc.save());
  console.log('large pdf bytes', fs.statSync('/tmp/pn-large.pdf').size);

  const { browser, page, errors } = await launch({ width: 1200, height: 900 });
  const t0 = Date.now();
  await openPdf(page, '/tmp/pn-large.pdf');
  console.log('open + first paint ms:', Date.now() - t0);
  console.log('rendered pages:', await page.evaluate(() => window.__pdfnotes.S.pages.filter((p) => p.rendered).length), 'of', await page.evaluate(() => window.__pdfnotes.S.pages.length));
  await page.evaluate(() => window.__pdfnotes.goToPage(400));
  await page.waitForTimeout(1200);
  console.log('after jump to end -> rendered:', await page.evaluate(() => window.__pdfnotes.S.pages.map((p, i) => p.rendered ? i + 1 : 0).filter(Boolean).join(',')));
  console.log('page indicator:', await page.inputValue('#pageNum'));
  await page.evaluate(() => {
    const { S, M } = window.__pdfnotes; const p = S.pages[399];
    const t = M.makeText(100, 100, { text: 'note on the last page', size: 20, fill: '#fff59d' }); M.refitText(t); p.objects.push(t);
    window.__pdfnotes.renderObjects(p); window.__pdfnotes.commit();
  });
  const t1 = Date.now();
  console.log('save ok:', await page.evaluate(() => window.__pdfnotes.cmdSave(false)), 'ms', Date.now() - t1);
  await savedBytes(page, '/tmp/pn-large-out.pdf');
  console.log('out bytes', fs.statSync('/tmp/pn-large-out.pdf').size);
  console.log('errors:', errors.filter((e) => !e.includes('404')).length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

// Places marker shapes at the four corners of every page in viewer coordinates, saves,
// and renders with poppler (cropbox on) to verify the page rotation / crop mapping.
const { launch, openPdf, savedBytes } = require('./harness');
(async () => {
  const { browser, page, errors } = await launch({ width: 1200, height: 900 });
  await openPdf(page, __dirname + '/sample.pdf');
  const counts = await page.evaluate(() => {
    const { S, M } = window.__pdfnotes;
    S.pages.forEach((p) => {
      p.objects.push(M.makeShape('rect', 0, 0, 40, 30, { fill: '#ff00ff', stroke: '#000000' }));                 // top-left
      p.objects.push(M.makeShape('ellipse', p.w - 40, p.h - 30, 40, 30, { fill: '#00ccff', stroke: '#000000' })); // bottom-right
      const t = M.makeText(60, 8, { text: 'TOP-LEFT label', size: 18 }); M.refitText(t); p.objects.push(t);
      p.objects.push(M.makeLine(0, 0, p.w, p.h, true, { stroke: '#ff0000', sw: 1 }));
      window.__pdfnotes.renderObjects(p);
    });
    window.__pdfnotes.commit();
    return S.pages.map((p) => p.objects.length);
  });
  console.log('objects per page', counts);
  console.log('save', await page.evaluate(() => window.__pdfnotes.cmdSave(false)));
  await savedBytes(page, '/tmp/pn-rot.pdf');
  console.log('errors:', errors.filter((e) => !e.includes('404')).length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });

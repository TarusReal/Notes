// Builds a small multi-page test PDF: normal page, rotated page, cropped page.
const { PDFDocument, StandardFonts, rgb, degrees } = require('../node_modules/pdf-lib');
const fs = require('fs');

(async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  function fill(page, title) {
    const { width, height } = page.getSize();
    page.drawText(title, { x: 50, y: height - 70, size: 26, font: bold, color: rgb(0.1, 0.1, 0.3) });
    for (let i = 0; i < 18; i++) {
      page.drawText(`Line ${i + 1}: The quick brown fox jumps over the lazy dog, page text for testing.`, { x: 50, y: height - 110 - i * 22, size: 12, font });
    }
    page.drawRectangle({ x: 20, y: 20, width: 40, height: 40, color: rgb(0.9, 0.2, 0.2) }); // bottom-left red marker
    page.drawRectangle({ x: width - 60, y: height - 60, width: 40, height: 40, color: rgb(0.2, 0.7, 0.2) }); // top-right green marker
  }

  const p1 = doc.addPage([612, 792]); fill(p1, 'Page 1 (Letter)');
  const p2 = doc.addPage([612, 792]); fill(p2, 'Page 2 (rotated 90)'); p2.setRotation(degrees(90));
  const p3 = doc.addPage([595, 842]); fill(p3, 'Page 3 (A4, cropped)'); p3.setCropBox(30, 40, 500, 700);
  fs.writeFileSync(__dirname + '/sample.pdf', await doc.save());
  console.log('sample.pdf written');
})();

// Runs the real Electron app (under xvfb): argv file open, IPC, custom protocol, CSP, save to disk.
const { _electron } = require('./playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const root = path.join(__dirname, '..');
  try { fs.unlinkSync('/tmp/pn-electron-out.pdf'); } catch {}
  const app = await _electron.launch({
    executablePath: process.env.PN_EXE || path.join(root, 'node_modules/electron/dist/electron'),
    args: process.env.PN_EXE
      ? ['--no-sandbox', '--disable-gpu', path.join(__dirname, 'sample.pdf')]
      : ['--no-sandbox', '--disable-gpu', root, path.join(__dirname, 'sample.pdf')],
  });
  const logs = [];
  const win = await app.firstWindow();
  win.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
  win.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  await win.waitForFunction(() => window.__pdfnotes && window.__pdfnotes.S.pages.length > 0, null, { timeout: 30000 });
  console.log('url:', win.url());
  console.log('opened from argv, pages:', await win.evaluate(() => window.__pdfnotes.S.pages.length), 'path:', await win.evaluate(() => window.__pdfnotes.S.path));
  console.log('title:', await win.title());
  await win.waitForTimeout(800);

  // stub the native save dialog in the main process
  await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: '/tmp/pn-electron-out.pdf' }); });

  const pb = await win.locator('.page').nth(0).boundingBox();
  await win.click('[data-tool="ellipse"]');
  await win.mouse.move(pb.x + pb.width * 0.2, pb.y + pb.height * 0.5);
  await win.mouse.down();
  await win.mouse.move(pb.x + pb.width * 0.5, pb.y + pb.height * 0.6, { steps: 5 });
  await win.mouse.up();
  await win.keyboard.press('t');
  await win.mouse.click(pb.x + pb.width * 0.2, pb.y + pb.height * 0.4);
  await win.keyboard.type('Electron works Σ');
  await win.keyboard.press('Escape');
  console.log('objects:', await win.evaluate(() => window.__pdfnotes.S.pages[0].objects.map((o) => o.type)));
  console.log('title after edits:', await win.title());

  await win.keyboard.press('Control+s');
  await win.waitForFunction(() => !window.__pdfnotes.S.dirty, null, { timeout: 20000 });
  const st = fs.statSync('/tmp/pn-electron-out.pdf');
  console.log('saved file size:', st.size);
  console.log('title after save:', await win.title());
  await win.screenshot({ path: '/tmp/pn-electron.png' });
  console.log('console problems:', logs.length ? logs : 'none');
  await app.close();
})().catch((e) => { console.error('E2E FAILED', e); process.exit(1); });

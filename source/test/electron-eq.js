// Equations inside the real Electron app (custom app:// protocol + Content-Security-Policy).
const { _electron } = require('./playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const root = path.join(__dirname, '..');
  const out = '/tmp/pn-electron-eq.pdf';
  try { fs.unlinkSync(out); } catch {}
  const app = await _electron.launch({
    executablePath: process.env.PN_EXE || path.join(root, 'node_modules/electron/dist/electron'),
    args: [...(process.env.PN_EXE ? [] : [root]), '--no-sandbox', '--disable-gpu', path.join(__dirname, 'sample.pdf')],
    env: { ...process.env, XDG_CONFIG_HOME: '/tmp/pn-eq-cfg' },
  });
  const win = await app.firstWindow();
  const logs = [];
  win.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
  win.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  await win.waitForFunction(() => window.__pdfnotes && window.__pdfnotes.S.pages.length > 0, null, { timeout: 30000 });
  await win.waitForTimeout(600);
  await app.evaluate(({ dialog }, out) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: out }); }, out);
  const pb = await win.locator('.page').nth(0).boundingBox();
  await win.keyboard.press('t');
  await win.mouse.click(pb.x + 200, pb.y + 300);
  await win.waitForSelector('.rich-editor');
  await win.keyboard.type('Gauss: ', { delay: 30 });
  const t0 = Date.now();
  await win.keyboard.down('Alt'); await win.keyboard.press('NumpadAdd'); await win.keyboard.up('Alt');
  await win.waitForSelector('.rich-editor math-field', { timeout: 20000 });
  console.log('equation zone opened in ms:', Date.now() - t0);
  await win.waitForTimeout(200);
  await win.keyboard.type(' a   b: \\int_0^\\infty e^-x^2 dx=\\sqrt(\\pi)/2', { delay: 40 });
  await win.keyboard.press('ArrowRight'); await win.keyboard.type('+C', { delay: 30 }); await win.keyboard.press('ArrowRight');
  await win.keyboard.type(' (nice)', { delay: 30 });
  await win.keyboard.press('Escape');
  await win.waitForFunction(() => !window.__pdfnotes.editState(), null, { timeout: 20000 });
  await win.waitForFunction(() => window.__pdfnotes.S.pages[0].objects.every((o) => o.type !== 'text' || o.math.every((m) => m.outline)), null, { timeout: 20000 });
  await win.waitForTimeout(500);
  const o = await win.evaluate(() => { const m = window.__pdfnotes.S.pages[0].objects.find((x) => x.type === 'text'); return m && { text: m.text, latex: m.math.map((z) => z.latex), drawn: m.math.every((z) => z.outline) }; });
  console.log('text box:', JSON.stringify(o));
  await win.screenshot({ path: '/tmp/pn-electron-eq.png', clip: { x: pb.x + 180, y: pb.y + 260, width: 420, height: 90 } });
  await win.keyboard.press('Control+s');
  await win.waitForTimeout(1500);
  console.log('saved:', fs.existsSync(out), fs.existsSync(out) ? fs.statSync(out).size : 0);
  console.log('console problems:', logs.length ? logs.join('\n') : 'none');
  await app.process().kill('SIGKILL');
  await new Promise((r) => setTimeout(r, 1200));
  fs.rmSync('/tmp/pn-eq-cfg', { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
})().catch((e) => { console.error(e); process.exit(1); });

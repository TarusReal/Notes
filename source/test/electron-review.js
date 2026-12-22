// Review findings that only show in the real app: closing while typing, failed writes, relative paths.
const { _electron } = require('./playwright');
const fs = require('fs'), path = require('path'); const root = path.join(__dirname, '..'); let bad = 0;
const report = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, x); };
const EXE = process.env.PN_EXE || path.join(root, 'node_modules/electron/dist/electron');
async function start(file) {
  const app = await _electron.launch({ executablePath: EXE, args: ['--no-sandbox', '--disable-gpu', ...(process.env.PN_EXE ? [] : [root]), file], env: { ...process.env, XDG_CONFIG_HOME: '/tmp/pn-review-cfg' } });
  const win = await app.firstWindow(); await win.waitForFunction(() => window.__pdfnotes && window.__pdfnotes.S.pages.length > 0); await win.waitForTimeout(400); return { app, win };
}
(async () => {
  { const { app, win } = await start(path.join(__dirname, 'sample.pdf'));
    await app.evaluate(({ dialog }) => { global.asked = 0; dialog.showMessageBox = async () => { global.asked++; return { response: 2 }; }; });
    const b = await win.locator('.page').first().boundingBox(); await win.keyboard.press('t'); await win.mouse.click(b.x + 100, b.y + 100); await win.waitForSelector('.rich-editor'); await win.keyboard.type('important'); await win.waitForTimeout(100);
    const gone = new Promise((r) => app.process().once('exit', () => r(true))); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {});
    const exited = await Promise.race([gone, new Promise((r) => setTimeout(() => r(false), 2500))]); report('closing the window while typing asks to save', !exited, exited ? 'closed without asking, text lost' : 'asked'); if (!exited) app.process().kill('SIGKILL'); }
  { fs.rmSync('/tmp/pn-w', { recursive: true, force: true }); fs.mkdirSync('/tmp/pn-w/target.pdf/x', { recursive: true });
    const { app, win } = await start(path.join(__dirname, 'sample.pdf')); await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: '/tmp/pn-w/target.pdf' }); });
    await win.evaluate(async () => { const { S, M } = window.__pdfnotes; S.pages[0].objects.push(M.makeShape('rect', 5, 5, 50, 50, {})); window.__pdfnotes.commit(); await window.__pdfnotes.cmdSave(false); });
    const left = fs.readdirSync('/tmp/pn-w'); const msg = await win.textContent('#toast'); report('a failed save leaves no temporary file behind', left.length === 1, left.join(' ')); report('a failed save gives a readable message', !/remote method/.test(msg), msg);
    fs.mkdirSync('/tmp/pn-w/dir', { recursive: true }); fs.copyFileSync(path.join(__dirname, 'sample.pdf'), '/tmp/pn-w/dir/rel.pdf');
    const cp = require('child_process').spawn(EXE, ['--no-sandbox', '--disable-gpu', ...(process.env.PN_EXE ? [] : [root]), 'rel.pdf'], { cwd: '/tmp/pn-w/dir', env: { ...process.env, XDG_CONFIG_HOME: '/tmp/pn-review-cfg' }, stdio: 'ignore' }); await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); }); await new Promise((r) => cp.once('exit', r)); await win.waitForTimeout(800);
    const p = await win.evaluate(() => window.__pdfnotes.S.path); report('second start with a relative path opens that file', /rel\.pdf$/.test(p || ''), p); app.process().kill('SIGKILL'); }
  await new Promise((r) => setTimeout(r, 1000)); fs.rmSync('/tmp/pn-review-cfg', { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  console.log(bad ? `${bad} FAILED` : 'all passed');
})().catch((e) => { console.error(e); process.exit(1); });

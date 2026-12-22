// Closing with unsaved changes: Cancel keeps the window, "Save" saves then quits, "Don't save" quits.
const { _electron } = require('./playwright');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

async function run(response) {
  try { fs.unlinkSync('/tmp/pn-close-out.pdf'); } catch {}
  const app = await _electron.launch({
    executablePath: process.env.PN_EXE || path.join(root, 'node_modules/electron/dist/electron'),
    args: ['--no-sandbox', '--disable-gpu', ...(process.env.PN_EXE ? [] : [root]), path.join(__dirname, 'sample.pdf')],
  });
  const win = await app.firstWindow();
  await win.waitForFunction(() => window.__pdfnotes && window.__pdfnotes.S.pages.length > 0);
  await win.waitForTimeout(500);
  await app.evaluate(({ dialog }, response) => {
    dialog.showMessageBox = async () => ({ response });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: '/tmp/pn-close-out.pdf' });
  }, response);
  const pb = await win.locator('.page').nth(0).boundingBox();
  await win.click('[data-tool="rect"]');
  await win.mouse.move(pb.x + 100, pb.y + 200); await win.mouse.down(); await win.mouse.move(pb.x + 260, pb.y + 300, { steps: 4 }); await win.mouse.up();
  const exited = new Promise((res) => app.process().once('exit', () => res(true)));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  const result = await Promise.race([exited, new Promise((res) => setTimeout(() => res(false), 6000))]);
  const wrote = fs.existsSync('/tmp/pn-close-out.pdf');
  if (!result) app.process().kill('SIGKILL');
  return { exited: result, wrote };
}

(async () => {
  console.log('Cancel      ->', JSON.stringify(await run(2)), '(expect exited:false)');
  console.log("Don't save  ->", JSON.stringify(await run(1)), '(expect exited:true, wrote:false)');
  console.log('Save        ->', JSON.stringify(await run(0)), '(expect exited:true, wrote:true)');
})().catch((e) => { console.error('FAILED', e); process.exit(1); });

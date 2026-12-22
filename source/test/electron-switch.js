// Opening another PDF with unsaved changes: the same three-button window as when closing; also the suggested file name.
const { _electron } = require('./playwright');
const fs = require('fs'), path = require('path'); const root = path.join(__dirname, '..'); let bad = 0;
const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, x); };
(async () => {
  const dir = '/tmp/pn-switch'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  const [a, b, out] = ['a', 'b', 'out'].map((n) => path.join(dir, n + '.pdf')); for (const p of [a, b]) fs.copyFileSync(path.join(__dirname, 'sample.pdf'), p);
  const app = await _electron.launch({ executablePath: process.env.PN_EXE || path.join(root, 'node_modules/electron/dist/electron'), args: ['--no-sandbox', '--disable-gpu', ...(process.env.PN_EXE ? [] : [root]), a], env: { ...process.env, XDG_CONFIG_HOME: dir + '/cfg' } });
  const win = await app.firstWindow(); await win.waitForFunction(() => window.__pdfnotes && window.__pdfnotes.S.pages.length > 0);
  const native = []; win.on('dialog', (d) => { native.push(d.message()); d.dismiss(); });
  const answer = (response, saveTo) => app.evaluate(({ dialog }, [response, saveTo, b]) => {
    global.box = []; global.def = null;
    dialog.showMessageBox = async (_w, o) => { global.box.push(o); return { response }; };
    dialog.showSaveDialog = async (_w, o) => { global.def = o.defaultPath; return saveTo ? { canceled: false, filePath: saveTo } : { canceled: true }; };
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [b] });
  }, [response, saveTo, b]);
  const seen = () => app.evaluate(() => ({ box: global.box, def: global.def }));
  const draw = () => win.evaluate(() => { const P = window.__pdfnotes; P.S.pages[0].objects.push(P.M.makeShape('rect', 50, 50, 80, 40, {})); P.commit(); });
  const openB = async () => { await win.click('#btnOpen'); await win.waitForTimeout(1500); return win.evaluate(() => ({ path: window.__pdfnotes.S.path, n: window.__pdfnotes.S.pages[0].objects.length })); };
  await draw(); await answer(2); let r = await openB(), s = await seen();
  check('Cancel stays in the document', r.path === a && r.n === 1); check('three plain buttons, one window', s.box.length === 1 && s.box[0].buttons.join() === "Save,Don't save,Cancel" && s.box[0].noLink, s.box[0].message);
  await answer(0, null); r = await openB(); s = await seen(); check('Save, then cancelling the file name, stays too', r.path === a && r.n === 1); check("the file's own name is suggested", s.def === a, s.def);
  await answer(0, out); r = await openB(); check('Save saves, then opens the other PDF', r.path === b && r.n === 0 && fs.existsSync(out));
  await draw(); await answer(1); await win.evaluate((p) => window.__pdfnotes.openRecent(p), a); await win.waitForTimeout(800); r = await win.evaluate(() => window.__pdfnotes.S.path); check("Don't save opens the other PDF (Recent)", r === a);
  await answer(2); await draw(); await win.evaluate(() => window.__pdfnotes.undo()); await openB(); check('nothing to ask after undoing everything', (await seen()).box.length === 0);
  check('no second kind of window', native.length === 0); console.log('title:', await win.title()); await app.close(); console.log(bad ? bad + ' FAILED' : 'all passed');
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
